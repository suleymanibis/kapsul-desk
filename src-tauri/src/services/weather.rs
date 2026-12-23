use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use kapsul_core::{
    AppLanguage, DesktopWeatherConfig, DesktopWeatherMode, WeatherCityMatch, WeatherData,
    WeatherForecastDay, now_iso,
};
use serde::Deserialize;

const WEATHER_TTL: Duration = Duration::from_secs(15 * 60);
const IP_GEO_TTL: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Clone)]
struct CachedWeather {
    data: WeatherData,
    expires_at: Instant,
}

#[derive(Clone)]
struct CachedIpGeo {
    city: String,
    country: String,
    latitude: f64,
    longitude: f64,
    expires_at: Instant,
}

pub struct WeatherService {
    client: reqwest::Client,
    weather_cache: Mutex<HashMap<String, CachedWeather>>,
    ip_geo_cache: Mutex<Option<CachedIpGeo>>,
}

impl Default for WeatherService {
    fn default() -> Self {
        Self::new()
    }
}

impl WeatherService {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .user_agent("Kapsul-Desktop")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            weather_cache: Mutex::new(HashMap::new()),
            ip_geo_cache: Mutex::new(None),
        }
    }

    pub fn clear_caches(&self) {
        if let Ok(mut w) = self.weather_cache.lock() {
            w.clear();
        }
        if let Ok(mut g) = self.ip_geo_cache.lock() {
            *g = None;
        }
    }

    pub async fn search_cities(&self, query: &str, lang: AppLanguage) -> Vec<WeatherCityMatch> {
        let clean = query.trim();
        if clean.chars().count() < 2 {
            return Vec::new();
        }
        let Ok(mut url) = url::Url::parse("https://geocoding-api.open-meteo.com/v1/search") else {
            return Vec::new();
        };
        url.query_pairs_mut()
            .append_pair("name", clean)
            .append_pair("count", "6")
            .append_pair("language", lang.as_code())
            .append_pair("format", "json");

        #[derive(Deserialize)]
        struct GeoResp {
            results: Option<Vec<GeoItem>>,
        }
        #[derive(Deserialize)]
        struct GeoItem {
            name: Option<String>,
            country: Option<String>,
            admin1: Option<String>,
            latitude: Option<f64>,
            longitude: Option<f64>,
        }

        let Ok(resp) = self.client.get(url).send().await else {
            return Vec::new();
        };
        if !resp.status().is_success() {
            return Vec::new();
        }
        let Ok(parsed) = resp.json::<GeoResp>().await else {
            return Vec::new();
        };
        parsed
            .results
            .unwrap_or_default()
            .into_iter()
            .filter_map(|r| {
                Some(WeatherCityMatch {
                    name: r.name?,
                    country: r.country.unwrap_or_default(),
                    admin1: r.admin1.filter(|s| !s.is_empty()),
                    latitude: r.latitude?,
                    longitude: r.longitude?,
                })
            })
            .collect()
    }

    async fn detect_location_by_ip(&self) -> Option<(String, String, f64, f64)> {
        if let Ok(guard) = self.ip_geo_cache.lock() {
            if let Some(c) = guard.as_ref() {
                if c.expires_at > Instant::now() {
                    return Some((c.city.clone(), c.country.clone(), c.latitude, c.longitude));
                }
            }
        }

        #[derive(Deserialize)]
        struct IpWho {
            success: Option<bool>,
            city: Option<String>,
            country: Option<String>,
            latitude: Option<f64>,
            longitude: Option<f64>,
        }

        if let Ok(resp) = self
            .client
            .get("https://ipwho.is/")
            .timeout(Duration::from_secs(7))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(d) = resp.json::<IpWho>().await {
                    if d.success != Some(false) {
                        if let (Some(lat), Some(lon)) = (d.latitude, d.longitude) {
                            let city = d
                                .city
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Local")
                                .to_string();
                            let country = d
                                .country
                                .as_deref()
                                .map(str::trim)
                                .unwrap_or("")
                                .to_string();
                            if let Ok(mut guard) = self.ip_geo_cache.lock() {
                                *guard = Some(CachedIpGeo {
                                    city: city.clone(),
                                    country: country.clone(),
                                    latitude: lat,
                                    longitude: lon,
                                    expires_at: Instant::now() + IP_GEO_TTL,
                                });
                            }
                            return Some((city, country, lat, lon));
                        }
                    }
                }
            }
        }

        #[derive(Deserialize)]
        struct GeoJs {
            city: Option<String>,
            country: Option<String>,
            latitude: Option<String>,
            longitude: Option<String>,
        }

        if let Ok(resp) = self
            .client
            .get("https://get.geojs.io/v1/ip/geo.json")
            .timeout(Duration::from_secs(7))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(d) = resp.json::<GeoJs>().await {
                    if let (Some(lat), Some(lon)) = (
                        d.latitude.as_deref().and_then(|s| s.parse::<f64>().ok()),
                        d.longitude.as_deref().and_then(|s| s.parse::<f64>().ok()),
                    ) {
                        if lat.is_finite() && lon.is_finite() {
                            let city = d
                                .city
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Local")
                                .to_string();
                            let country = d
                                .country
                                .as_deref()
                                .map(str::trim)
                                .unwrap_or("")
                                .to_string();
                            if let Ok(mut guard) = self.ip_geo_cache.lock() {
                                *guard = Some(CachedIpGeo {
                                    city: city.clone(),
                                    country: country.clone(),
                                    latitude: lat,
                                    longitude: lon,
                                    expires_at: Instant::now() + IP_GEO_TTL,
                                });
                            }
                            return Some((city, country, lat, lon));
                        }
                    }
                }
            }
        }

        None
    }

    pub async fn fetch_weather(
        &self,
        config: &DesktopWeatherConfig,
        force_refresh: bool,
        lang: AppLanguage,
    ) -> Result<WeatherData, String> {
        let mut city = config.city.trim().to_string();
        let mut country = config.country.as_deref().unwrap_or("").trim().to_string();
        let mut lat = config.latitude;
        let mut lon = config.longitude;

        if config.mode == DesktopWeatherMode::Auto {
            if config.auto_location_consent != Some(true) {
                return Err(consent_error(lang).to_string());
            }
            if let Some((c, co, la, lo)) = self.detect_location_by_ip().await {
                city = c;
                country = co;
                lat = Some(la);
                lon = Some(lo);
            }
        } else if (lat.is_none() || lon.is_none()) && !city.is_empty() {
            let matches = self.search_cities(&city, lang).await;
            if let Some(first) = matches.first() {
                city = first.name.clone();
                country = first.country.clone();
                lat = Some(first.latitude);
                lon = Some(first.longitude);
            }
        }

        let (Some(lat), Some(lon)) = (
            lat.filter(|v| v.is_finite()),
            lon.filter(|v| v.is_finite()),
        ) else {
            return Err(location_error(config.mode, lang).to_string());
        };

        let cache_key = format!("{lat:.2},{lon:.2}");
        if !force_refresh {
            if let Ok(guard) = self.weather_cache.lock() {
                if let Some(cached) = guard.get(&cache_key) {
                    if cached.expires_at > Instant::now() {
                        let mut data = cached.data.clone();
                        if !city.is_empty() {
                            data.city = city;
                        }
                        if !country.is_empty() {
                            data.country = country;
                        }
                        return Ok(data);
                    }
                }
            }
        }

        let url = format!(
            "https://api.open-meteo.com/v1/forecast?latitude={lat:.4}&longitude={lon:.4}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4"
        );

        #[derive(Deserialize)]
        struct ForecastResp {
            current: Option<CurrentWeather>,
            daily: Option<DailyWeather>,
        }
        #[derive(Deserialize)]
        struct CurrentWeather {
            temperature_2m: Option<f64>,
            relative_humidity_2m: Option<f64>,
            apparent_temperature: Option<f64>,
            is_day: Option<i32>,
            weather_code: Option<i32>,
            wind_speed_10m: Option<f64>,
        }
        #[derive(Deserialize)]
        struct DailyWeather {
            time: Option<Vec<String>>,
            weather_code: Option<Vec<i32>>,
            temperature_2m_max: Option<Vec<f64>>,
            temperature_2m_min: Option<Vec<f64>>,
        }

        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("HTTP error: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status().as_u16()));
        }
        let parsed: ForecastResp = resp
            .json()
            .await
            .map_err(|_| unavailable_error(lang).to_string())?;
        let Some(cur) = parsed.current else {
            return Err(unavailable_error(lang).to_string());
        };
        let Some(temp_c) = cur.temperature_2m else {
            return Err(unavailable_error(lang).to_string());
        };

        let daily_raw = parsed.daily;
        let times = daily_raw
            .as_ref()
            .and_then(|d| d.time.as_ref())
            .cloned()
            .unwrap_or_default();
        let codes = daily_raw
            .as_ref()
            .and_then(|d| d.weather_code.as_ref())
            .cloned()
            .unwrap_or_default();
        let maxs = daily_raw
            .as_ref()
            .and_then(|d| d.temperature_2m_max.as_ref())
            .cloned()
            .unwrap_or_default();
        let mins = daily_raw
            .as_ref()
            .and_then(|d| d.temperature_2m_min.as_ref())
            .cloned()
            .unwrap_or_default();

        let daily: Vec<WeatherForecastDay> = times
            .into_iter()
            .take(4)
            .enumerate()
            .map(|(i, date)| WeatherForecastDay {
                date,
                weather_code: codes.get(i).copied().unwrap_or(0),
                temp_max_c: maxs.get(i).copied().unwrap_or(temp_c).round() as i32,
                temp_min_c: mins.get(i).copied().unwrap_or(temp_c).round() as i32,
            })
            .collect();

        let data = WeatherData {
            city: if city.is_empty() {
                format!("{lat:.1}, {lon:.1}")
            } else {
                city
            },
            country,
            latitude: lat,
            longitude: lon,
            temperature_c: temp_c.round() as i32,
            feels_like_c: cur.apparent_temperature.unwrap_or(temp_c).round() as i32,
            humidity: cur.relative_humidity_2m.unwrap_or(0.0).round() as i32,
            wind_kmh: cur.wind_speed_10m.unwrap_or(0.0).round() as i32,
            weather_code: cur.weather_code.unwrap_or(0),
            is_day: cur.is_day.unwrap_or(1) != 0,
            daily,
            fetched_at: now_iso(),
        };

        if let Ok(mut guard) = self.weather_cache.lock() {
            guard.insert(
                cache_key,
                CachedWeather {
                    data: data.clone(),
                    expires_at: Instant::now() + WEATHER_TTL,
                },
            );
        }

        Ok(data)
    }
}

fn consent_error(lang: AppLanguage) -> &'static str {
    match lang {
        AppLanguage::Tr => {
            "Otomatik IP konumu açık onay gerektirir. Şehir seçebilir veya ayarlardan IP konumunu onaylayabilirsin."
        }
        AppLanguage::De => {
            "Die automatische IP-Standorterkennung erfordert eine ausdrückliche Zustimmung. Wähle eine Stadt manuell oder bestätige den IP-Standort in den Widget-Einstellungen."
        }
        AppLanguage::Es => {
            "La ubicación automática por IP requiere consentimiento explícito. Elige una ciudad manualmente o aprueba la ubicación por IP en los ajustes del widget."
        }
        AppLanguage::Fr => {
            "La localisation automatique par IP nécessite un consentement explicite. Choisissez une ville manuellement ou autorisez la localisation IP dans les réglages du widget."
        }
        AppLanguage::Pt => {
            "A localização automática por IP exige consentimento explícito. Escolha uma cidade manualmente ou aprove a localização por IP nas configurações do widget."
        }
        AppLanguage::En => {
            "Automatic IP location requires explicit consent. Choose a city manually or approve IP location in widget settings."
        }
    }
}

fn location_error(mode: DesktopWeatherMode, lang: AppLanguage) -> &'static str {
    match (mode, lang) {
        (DesktopWeatherMode::Manual, AppLanguage::Tr) => "Hava durumunu görmek için bir şehir seç.",
        (DesktopWeatherMode::Manual, AppLanguage::De) => {
            "Wähle eine Stadt aus, um das Wetter anzuzeigen."
        }
        (DesktopWeatherMode::Manual, AppLanguage::Es) => {
            "Selecciona una ciudad para ver el clima."
        }
        (DesktopWeatherMode::Manual, AppLanguage::Fr) => {
            "Sélectionnez une ville pour afficher la météo."
        }
        (DesktopWeatherMode::Manual, AppLanguage::Pt) => {
            "Selecione uma cidade para ver o clima."
        }
        (DesktopWeatherMode::Manual, AppLanguage::En) => "Select a city to view the weather.",
        (DesktopWeatherMode::Auto, AppLanguage::Tr) => {
            "Konum algılanamadı. Şehir adını manuel olarak seçebilirsin."
        }
        (DesktopWeatherMode::Auto, AppLanguage::De) => {
            "Standort konnte nicht ermittelt werden. Wähle eine Stadt manuell aus."
        }
        (DesktopWeatherMode::Auto, AppLanguage::Es) => {
            "No se pudo determinar la ubicación. Selecciona una ciudad manualmente."
        }
        (DesktopWeatherMode::Auto, AppLanguage::Fr) => {
            "Impossible de déterminer la position. Sélectionnez une ville manuellement."
        }
        (DesktopWeatherMode::Auto, AppLanguage::Pt) => {
            "Não foi possível determinar a localização. Selecione uma cidade manualmente."
        }
        (DesktopWeatherMode::Auto, AppLanguage::En) => {
            "Could not determine location. Choose a city manually."
        }
    }
}

fn unavailable_error(lang: AppLanguage) -> &'static str {
    match lang {
        AppLanguage::Tr => "Hava durumu verisi alınamadı.",
        AppLanguage::De => "Wetterdaten nicht verfügbar.",
        AppLanguage::Es => "Datos meteorológicos no disponibles.",
        AppLanguage::Fr => "Données météo indisponibles.",
        AppLanguage::Pt => "Dados meteorológicos indisponíveis.",
        AppLanguage::En => "Weather data unavailable.",
    }
}
