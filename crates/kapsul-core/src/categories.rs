use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::types::{AppCategoryId, AppSource};

#[derive(Debug, Clone, Default)]
pub struct CategorizeInput {
    pub name: String,
    pub publisher: Option<String>,
    pub install_location: Option<String>,
    pub launch_target: Option<String>,
    pub sources: Vec<AppSource>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CategorizeResult {
    pub category: AppCategoryId,
    pub is_game: bool,
}

struct CompiledRuleSet {
    category: AppCategoryId,
    name_patterns: Vec<Regex>,
    publisher_patterns: Vec<Regex>,
    path_patterns: Vec<Regex>,
}

fn compile_ci(patterns: &[&str]) -> Vec<Regex> {
    patterns
        .iter()
        .map(|p| Regex::new(&format!("(?i){p}")).expect("static category regex"))
        .collect()
}

fn steam_utility_patterns() -> &'static [Regex] {
    static PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        compile_ci(&[
            "wallpaper engine",
            "lossless scaling",
            "steamworks common redistributables",
            "soundpad",
            "blender",
            "aseprite",
            "rpg maker",
            "3dmark",
            "fps monitor",
            "obs studio",
            "sharex",
            "crosshair x",
            "borderless gaming",
            "vrchat sdk",
            "proton ",
        ])
    })
}

fn category_rules() -> &'static [CompiledRuleSet] {
    static RULES: OnceLock<Vec<CompiledRuleSet>> = OnceLock::new();
    RULES.get_or_init(|| {
        vec![
            CompiledRuleSet {
                category: AppCategoryId::Browsers,
                name_patterns: compile_ci(&[
                    r"\bgoogle chrome\b",
                    r"\bchrome\b",
                    r"\bmozilla firefox\b",
                    r"\bfirefox\b",
                    r"\bmicrosoft edge\b",
                    r"\bbrave\b",
                    r"\bopera\b",
                    r"\bopera gx\b",
                    r"\bvivaldi\b",
                    r"\barc browser\b",
                    r"\bzen browser\b",
                    r"\btor browser\b",
                    r"\bwaterfox\b",
                    r"\bchromium\b",
                    r"\byandex browser\b",
                    r"\bduckduckgo\b",
                    r"\bfloorp\b",
                    r"\blibrewolf\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "^mozilla$",
                    "^brave software",
                    "^opera software",
                    "^vivaldi technologies",
                ]),
                path_patterns: Vec::new(),
            },
            CompiledRuleSet {
                category: AppCategoryId::Dev,
                name_patterns: compile_ci(&[
                    r"\bvisual studio code\b",
                    r"\bvs\s?code\b",
                    r"\bvisual studio\b",
                    r"\bintellij\b",
                    r"\bpycharm\b",
                    r"\bwebstorm\b",
                    r"\bclion\b",
                    r"\bdatagrip\b",
                    r"\bgoland\b",
                    r"\bphpstorm\b",
                    r"\brider\b",
                    r"\brubymine\b",
                    r"\brustrover\b",
                    r"\bjetbrains\b",
                    r"\bandroid studio\b",
                    r"\bcursor\b",
                    r"\bwindsurf\b",
                    r"\bantigravity\b",
                    r"\bzed\b",
                    r"\bsublime text\b",
                    r"\bnotepad\+\+",
                    r"\beclipse\b",
                    r"\bnetbeans\b",
                    r"\bcode::blocks\b",
                    r"\bdev-c\+\+",
                    r"\bgit\b",
                    r"\bgithub desktop\b",
                    r"\bgitkraken\b",
                    r"\bsourcetree\b",
                    r"\bdocker\b",
                    r"\bpodman\b",
                    r"\bpostman\b",
                    r"\binsomnia\b",
                    r"\bbruno\b",
                    r"\bdbeaver\b",
                    r"\bpgadmin\b",
                    r"\bmysql workbench\b",
                    r"\bmongodb compass\b",
                    r"\btableplus\b",
                    r"\bheidisql\b",
                    r"\bsql server management\b",
                    r"\bnode\.?js\b",
                    r"\bpython\b",
                    r"\banaconda\b",
                    r"\bminiconda\b",
                    r"\brustup\b",
                    r"\bgo programming\b",
                    r"\bjava\b.*\b(jdk|development kit|se)\b",
                    r"\bopenjdk\b",
                    r"\btemurin\b",
                    r"\.net sdk\b",
                    r"\bcmake\b",
                    r"\bmingw\b",
                    r"\bmsys2\b",
                    r"\bcygwin\b",
                    r"\bwindows terminal\b",
                    r"^terminal$",
                    r"\bcommand prompt\b",
                    r"\bpowershell\b",
                    r"\bwezterm\b",
                    r"\balacritty\b",
                    r"\bwarp\b",
                    r"\borbiterm\b",
                    r"\bputty\b",
                    r"\bwinscp\b",
                    r"\bfilezilla\b",
                    r"\bmobaxterm\b",
                    r"\btermius\b",
                    r"\bwireshark\b",
                    r"\bfiddler\b",
                    r"\bcharles proxy\b",
                    r"\bunity\b",
                    r"\bunreal engine\b",
                    r"\bgodot\b",
                    r"\bjgrasp\b",
                    r"\biis\b.*\bexpress\b",
                    r"\bsql server\b",
                    r"\bsql shell\b",
                    r"\bmysql\b",
                    r"\bjava \d",
                    r"\bweb deploy\b",
                    r"\bapplication stack builder\b",
                    r"\bvirtualbox\b",
                    r"\bvmware\b",
                    r"\bqemu\b",
                    r"\bwsl\b",
                    r"\bubuntu\b",
                    r"\bdebian\b",
                    r"\bkali linux\b",
                    r"\bngrok\b",
                    r"\bollama\b",
                    r"\blm studio\b",
                    r"\bclaude\b",
                    r"\bxcode\b",
                    r"\bflutter\b",
                    r"\bgradle\b",
                    r"\bmaven\b",
                    r"\bxampp\b",
                    r"\blaragon\b",
                    r"\bwampserver\b",
                    r"\bnginx\b",
                    r"\bredis\b",
                    r"\bpostgresql\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "jetbrains",
                    "github",
                    "docker inc",
                    "postman",
                    "python software foundation",
                    r"node\.js",
                    "eclipse foundation",
                    "hashicorp",
                    "unity technologies",
                ]),
                path_patterns: compile_ci(&[
                    r"\\jetbrains\\",
                    r"\\microsoft vs code\\",
                    r"\\android studio\\",
                    r"\\docker\\",
                    r"\\git\\",
                    r"\\nodejs\\",
                    r"\\python\d*",
                ]),
            },
            CompiledRuleSet {
                category: AppCategoryId::Games,
                name_patterns: compile_ci(&[
                    r"\bsteam\b",
                    r"\bepic games\b",
                    r"\briot client\b",
                    r"\bvalorant\b",
                    r"\bleague of legends\b",
                    r"\bteamfight tactics\b",
                    r"\bea app\b",
                    r"\borigin\b",
                    r"\bubisoft connect\b",
                    r"\bbattle\.net\b",
                    r"\bblizzard\b",
                    r"\bgog galaxy\b",
                    r"\bxbox\b",
                    r"\bplaynite\b",
                    r"\bitch\.io\b",
                    r"\bcurseforge\b",
                    r"\bprism launcher\b",
                    r"\bmodrinth\b",
                    r"\bminecraft\b",
                    r"\broblox\b",
                    r"\bfortnite\b",
                    r"\bcounter-strike\b",
                    r"\bcs2\b",
                    r"\bdota 2\b",
                    r"\bapex legends\b",
                    r"\bgenshin impact\b",
                    r"\bhonkai\b",
                    r"\bwuthering waves\b",
                    r"\bgrand theft auto\b",
                    r"\bgta\b",
                    r"\bred dead redemption\b",
                    r"\bcyberpunk 2077\b",
                    r"\bthe witcher\b",
                    r"\belden ring\b",
                    r"\bbaldur's gate\b",
                    r"\bcall of duty\b",
                    r"\boverwatch\b",
                    r"\bworld of warcraft\b",
                    r"\bhearthstone\b",
                    r"\bdiablo\b",
                    r"\bpubg\b",
                    r"\bfifa\b",
                    r"\bea sports fc\b",
                    r"\brocket league\b",
                    r"\bterraria\b",
                    r"\bstardew valley\b",
                    r"\bhades\b",
                    r"\bhollow knight\b",
                    r"\bceleste\b",
                    r"\bpalworld\b",
                    r"\blethal company\b",
                    r"\bamong us\b",
                    r"\bchess\b",
                    r"\bsolitaire\b",
                    r"\brockstar games\b",
                    r"\bfaceit\b",
                    r"\bwemod\b",
                    r"\bvortex mod\b",
                    r"\bgaming services\b",
                    r"\bgame bar\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "valve",
                    "epic games",
                    "riot games",
                    "electronic arts",
                    "ubisoft",
                    "blizzard",
                    "activision",
                    "rockstar games",
                    "cd projekt",
                    "fromsoftware",
                    "bethesda",
                    "mojang",
                    "roblox",
                    "hoyoverse",
                    "mihoyo",
                    "capcom",
                    "bandai namco",
                    "square enix",
                    "sega",
                ]),
                path_patterns: compile_ci(&[
                    r"\\steamapps\\common\\",
                    r"\\epic games\\",
                    r"\\riot games\\",
                    r"\\xboxgames\\",
                ]),
            },
            CompiledRuleSet {
                category: AppCategoryId::Creative,
                name_patterns: compile_ci(&[
                    r"\badobe\b",
                    r"\bphotoshop\b",
                    r"\bpremiere\b",
                    r"\bafter effects\b",
                    r"\billustrator\b",
                    r"\blightroom\b",
                    r"\bindesign\b",
                    r"\bfigma\b",
                    r"\bcanva\b",
                    r"\bblender\b",
                    r"\bdavinci resolve\b",
                    r"\bgimp\b",
                    r"\binkscape\b",
                    r"\bkrita\b",
                    r"\bpaint\.net\b",
                    r"\baseprite\b",
                    r"\baffinity\b",
                    r"\bcoreldraw\b",
                    r"\bautocad\b",
                    r"\bsolidworks\b",
                    r"\bfusion 360\b",
                    r"\bsketchfab\b",
                    r"\bobs studio\b",
                    r"\bstreamlabs\b",
                    r"\baudacity\b",
                    r"\bfl studio\b",
                    r"\bableton\b",
                    r"\breaper\b",
                    r"\bcubase\b",
                    r"\bvlc\b",
                    r"\bmpv\b",
                    r"\bpotplayer\b",
                    r"\bkmp\b",
                    r"\bmedia player\b",
                    r"\bspotify\b",
                    r"\bapple music\b",
                    r"\bitunes\b",
                    r"\bdeezer\b",
                    r"\btidal\b",
                    r"\bfoobar2000\b",
                    r"\bhandbrake\b",
                    r"\bcapcut\b",
                    r"\bfilmora\b",
                    r"\bkdenlive\b",
                    r"\bshotcut\b",
                    r"\bclipchamp\b",
                    r"\bphotos\b",
                    "fotoğraflar",
                    r"\bpaint\b",
                    r"\bcinema 4d\b",
                    r"\bmaya\b",
                    r"\bzbrush\b",
                    r"\blmms\b",
                    r"\baescripts\b",
                    "medya oynat",
                    "filmler ve tv",
                    "^kamera$",
                    r"\byoutube\b",
                    r"\bdts audio\b",
                    "video [iİ]ndirme",
                    r"\bmixed reality\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "adobe",
                    "blender foundation",
                    "blackmagic design",
                    "figma",
                    "spotify",
                    "videolan",
                    "autodesk",
                    "image-line",
                    "serif",
                ]),
                path_patterns: Vec::new(),
            },
            CompiledRuleSet {
                category: AppCategoryId::Communication,
                name_patterns: compile_ci(&[
                    r"\bdiscord\b",
                    r"\bslack\b",
                    r"\bmicrosoft teams\b",
                    r"\bteams\b",
                    r"\bzoom\b",
                    r"\btelegram\b",
                    r"\bwhatsapp\b",
                    r"\bsignal\b",
                    r"\bskype\b",
                    r"\bthunderbird\b",
                    r"\boutlook\b",
                    r"\bmail\b",
                    r"\bposta\b",
                    r"\belement\b",
                    r"\bviber\b",
                    r"\bteamspeak\b",
                    r"\bventrilo\b",
                    r"\bguilded\b",
                    r"\bmessenger\b",
                    r"\bwebex\b",
                    r"\bgoogle meet\b",
                    r"\bphone link\b",
                    "telefon bağlantısı",
                    r"\binstagram\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "discord",
                    "slack technologies",
                    "zoom video",
                    "telegram",
                    "whatsapp",
                ]),
                path_patterns: Vec::new(),
            },
            CompiledRuleSet {
                category: AppCategoryId::Productivity,
                name_patterns: compile_ci(&[
                    r"\bmicrosoft word\b",
                    r"\bmicrosoft excel\b",
                    r"\bmicrosoft powerpoint\b",
                    r"\bmicrosoft onenote\b",
                    r"\bmicrosoft 365\b",
                    r"\bmicrosoft office\b",
                    r"\boffice\b",
                    r"\bword\b",
                    r"\bexcel\b",
                    r"\bpowerpoint\b",
                    r"\bonenote\b",
                    r"\blibreoffice\b",
                    r"\bopenoffice\b",
                    r"\bwps office\b",
                    r"\bonlyoffice\b",
                    r"\bnotion\b",
                    r"\bobsidian\b",
                    r"\blogseq\b",
                    r"\banytype\b",
                    r"\bevernote\b",
                    r"\btodoist\b",
                    r"\bticktick\b",
                    r"\btrello\b",
                    r"\bmiro\b",
                    r"\blinear\b",
                    r"\bonedrive\b",
                    r"\bgoogle drive\b",
                    r"\bdropbox\b",
                    r"\bicloud\b",
                    r"\bnextcloud\b",
                    r"\bfoxit\b",
                    r"\bsumatrapdf\b",
                    r"\bpdf24\b",
                    r"\bdraw\.io\b",
                    r"\bdiagrams\.net\b",
                    r"\bcalibre\b",
                    r"\banki\b",
                    r"\bgrammarly\b",
                    r"\bdeepl\b",
                    r"\bsticky notes\b",
                    r"\byapışkan notlar\b",
                    r"\bto do\b",
                    r"\bcalendar\b",
                    r"\btakvim\b",
                    r"\bcalculator\b",
                    r"\bhesap makinesi\b",
                    r"\bnotepad\b",
                    "not defteri",
                    r"\bpublisher\b",
                    r"\bpower automate\b",
                    r"\bchatgpt\b",
                    r"\bgemini\b",
                    "^saat$",
                    "şirket portal",
                ]),
                publisher_patterns: compile_ci(&[
                    "notion labs",
                    "obsidian",
                    "the document foundation",
                    "dropbox",
                ]),
                path_patterns: Vec::new(),
            },
            CompiledRuleSet {
                category: AppCategoryId::Security,
                name_patterns: compile_ci(&[
                    r"\b1password\b",
                    r"\bbitwarden\b",
                    r"\bkeepass\b",
                    r"\blastpass\b",
                    r"\bdashlane\b",
                    r"\bproton ?vpn\b",
                    r"\bmullvad\b",
                    r"\bnordvpn\b",
                    r"\bexpressvpn\b",
                    r"\bsurfshark\b",
                    r"\bcyberghost\b",
                    r"\bwindscribe\b",
                    r"\btailscale\b",
                    r"\bzerotier\b",
                    r"\bcloudflare warp\b",
                    r"\bopenvpn\b",
                    r"\bwireguard\b",
                    r"\bhamachi\b",
                    r"\bmalwarebytes\b",
                    r"\bkaspersky\b",
                    r"\bbitdefender\b",
                    r"\beset\b",
                    r"\bavast\b",
                    r"\bavg\b",
                    r"\bnorton\b",
                    r"\bmcafee\b",
                    r"\bveracrypt\b",
                    r"\bwindows security\b",
                    "windows güvenliği",
                    r"\bwindows defender\b",
                    r"\bsecurew2\b",
                    r"\bsecurity configuration\b",
                    r"\bdenuvo\b",
                    r"\bpunkbuster\b",
                    r"\bgoodbyedpi\b",
                    r"\bauthelia\b",
                    r"\bauthy\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "malwarebytes",
                    "kaspersky",
                    "bitdefender",
                    "proton",
                    "tailscale",
                    "nord",
                ]),
                path_patterns: Vec::new(),
            },
            CompiledRuleSet {
                category: AppCategoryId::Utilities,
                name_patterns: compile_ci(&[
                    r"\b7-zip\b",
                    r"\bwinrar\b",
                    r"\bpeazip\b",
                    r"\bnanazip\b",
                    r"\beverything\b",
                    r"\bpowertoys\b",
                    r"\bsharex\b",
                    r"\bgreenshot\b",
                    r"\blightshot\b",
                    r"\bsnipping tool\b",
                    "ekran alıntısı",
                    r"\btotal commander\b",
                    r"\bmsi center\b",
                    r"\bredragon\b",
                    r"\bspacedesk\b",
                    r"\bhp laserjet\b",
                    r"\bintel.*grafik",
                    r"\bdisk cleanup\b",
                    r"\bdfrgui\b",
                    r"\brecoverydrive\b",
                    r"\btask scheduler\b",
                    r"\bregistry editor\b",
                    r"\bresource monitor\b",
                    r"\bperformance monitor\b",
                    r"\bevent viewer\b",
                    r"\bcomputer management\b",
                    r"\bsystem information\b",
                    r"\bsystem configuration\b",
                    r"\badministrative tools\b",
                    r"\bcomponent services\b",
                    r"\bcharacter map\b",
                    r"\bon-screen keyboard\b",
                    r"\bmagnify\b",
                    r"\bnarrator\b",
                    r"\bsteps recorder\b",
                    r"\blivecaptions\b",
                    r"\bvoiceaccess\b",
                    r"\bprint management\b",
                    r"\bmemory diagnostics\b",
                    r"\bodbc data sources\b",
                    r"\biscsi initiator\b",
                    "^services$",
                    "windows yedekleme",
                    r"\bwindows fax\b",
                    r"\bwindows performance\b",
                    r"\bgpuview\b",
                    r"\bqbittorrent\b",
                    r"\butorrent\b",
                    r"\btransmission\b",
                    r"\binternet download manager\b",
                    r"\bjdownloader\b",
                    r"\bccleaner\b",
                    r"\bbleachbit\b",
                    r"\bcpu-z\b",
                    r"\bgpu-z\b",
                    r"\bhwinfo\b",
                    r"\bmsi afterburner\b",
                    r"\bcrystaldisk",
                    r"\brufus\b",
                    r"\bbalenaetcher\b",
                    r"\bventoy\b",
                    r"\btreesize\b",
                    r"\bwiztree\b",
                    r"\bwindirstat\b",
                    r"\brevo uninstaller\b",
                    r"\bbcuninstaller\b",
                    r"\bautohotkey\b",
                    r"\bnvidia\b",
                    r"\bgeforce\b",
                    r"\bamd software\b",
                    r"\badrenalin\b",
                    r"\blogitech\b",
                    r"\bg hub\b",
                    r"\brazer\b",
                    r"\bcorsair\b",
                    r"\bsteelseries\b",
                    r"\brealtek\b",
                    r"\bintel\b.*(graphics|driver|support)",
                    r"\banydesk\b",
                    r"\bteamviewer\b",
                    r"\bparsec\b",
                    r"\brustdesk\b",
                    r"\bwallpaper engine\b",
                    r"\brocketdock\b",
                    r"\btranslucenttb\b",
                    r"\bwindhawk\b",
                    r"\bflow launcher\b",
                    r"\bditto\b",
                    r"\bobs\b",
                    r"\bdisplayfusion\b",
                    r"\bf\.lux\b",
                    r"\bsettings\b",
                    r"\bayarlar\b",
                    r"\btask manager\b",
                    r"\bgörev yöneticisi\b",
                    r"\bcontrol panel\b",
                    r"\bdenetim masası\b",
                    r"\bfile explorer\b",
                    r"\bdosya gezgini\b",
                    r"\bmicrosoft store\b",
                    r"\bkaps[uü]l\b",
                ]),
                publisher_patterns: compile_ci(&[
                    "nvidia",
                    "amd",
                    "logitech",
                    "razer",
                    "corsair",
                    "realtek",
                    "voidtools",
                ]),
                path_patterns: Vec::new(),
            },
        ]
    })
}

/// Classifies an application using the exact rule order from `electron/services/categorizer.ts`.
pub fn categorize_app(input: &CategorizeInput) -> CategorizeResult {
    let name = input.name.trim();
    let publisher = input.publisher.as_deref().unwrap_or("").trim();
    let install_location = input.install_location.as_deref().unwrap_or("").trim();
    let launch_target = input.launch_target.as_deref().unwrap_or("").trim();
    let combined_path = format!("{install_location} {launch_target}");

    let is_steam_utility = steam_utility_patterns().iter().any(|rx| rx.is_match(name));
    let is_game_store = input
        .sources
        .iter()
        .any(|s| matches!(s, AppSource::Steam | AppSource::Epic | AppSource::Riot));
    if is_game_store && !is_steam_utility {
        return CategorizeResult {
            category: AppCategoryId::Games,
            is_game: true,
        };
    }

    let rules = category_rules();
    for rule in rules {
        if rule.name_patterns.iter().any(|rx| rx.is_match(name)) {
            return CategorizeResult {
                category: rule.category,
                is_game: rule.category == AppCategoryId::Games,
            };
        }
    }
    for rule in rules {
        if rule
            .path_patterns
            .iter()
            .any(|rx| rx.is_match(&combined_path))
        {
            return CategorizeResult {
                category: rule.category,
                is_game: rule.category == AppCategoryId::Games,
            };
        }
    }
    for rule in rules {
        if rule
            .publisher_patterns
            .iter()
            .any(|rx| rx.is_match(publisher))
        {
            return CategorizeResult {
                category: rule.category,
                is_game: rule.category == AppCategoryId::Games,
            };
        }
    }

    CategorizeResult {
        category: AppCategoryId::Other,
        is_game: false,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum FileDomainCategory {
    Belgeler,
    Gorseller,
    Videolar,
    Ses,
    #[serde(rename = "Kod_ve_Veri")]
    KodVeVeri,
    Arsivler,
    Kurulumlar,
    #[serde(rename = "Tasarim_ve_3D")]
    TasarimVe3D,
    #[serde(rename = "E_Kitaplar")]
    EKitaplar,
    Kisayollar,
    Diger,
}

impl FileDomainCategory {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Belgeler => "Belgeler",
            Self::Gorseller => "Gorseller",
            Self::Videolar => "Videolar",
            Self::Ses => "Ses",
            Self::KodVeVeri => "Kod_ve_Veri",
            Self::Arsivler => "Arsivler",
            Self::Kurulumlar => "Kurulumlar",
            Self::TasarimVe3D => "Tasarim_ve_3D",
            Self::EKitaplar => "E_Kitaplar",
            Self::Kisayollar => "Kisayollar",
            Self::Diger => "Diger",
        }
    }

    pub fn order(self) -> u32 {
        match self {
            Self::Belgeler => 1,
            Self::Gorseller => 2,
            Self::TasarimVe3D => 3,
            Self::Videolar => 4,
            Self::Ses => 5,
            Self::KodVeVeri => 6,
            Self::Arsivler => 7,
            Self::Kurulumlar => 8,
            Self::EKitaplar => 9,
            Self::Kisayollar => 10,
            Self::Diger => 11,
        }
    }

    pub fn color(self) -> &'static str {
        match self {
            Self::Belgeler => "#facc15",
            Self::Gorseller => "#e879f9",
            Self::Videolar => "#f43f5e",
            Self::Ses => "#34d399",
            Self::KodVeVeri => "#38bdf8",
            Self::Arsivler => "#fb923c",
            Self::Kurulumlar => "#f59e0b",
            Self::TasarimVe3D => "#c084fc",
            Self::EKitaplar => "#2dd4bf",
            Self::Kisayollar => "#60a5fa",
            Self::Diger => "#717684",
        }
    }
}

pub fn categorize_file_extension(ext_with_or_without_dot: &str) -> FileDomainCategory {
    let clean = ext_with_or_without_dot
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();
    if clean.is_empty() {
        return FileDomainCategory::Diger;
    }

    match clean.as_str() {
        "lnk" | "url" | "desktop" | "appref-ms" => FileDomainCategory::Kisayollar,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf" | "odt"
        | "ods" | "odp" | "pages" | "csv" => FileDomainCategory::Belgeler,
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "tiff" | "tif" | "heic"
        | "avif" | "raw" | "cr2" | "nef" => FileDomainCategory::Gorseller,
        "psd" | "ai" | "fig" | "xd" | "sketch" | "svg" | "eps" | "blend" | "fbx" | "obj"
        | "stl" | "3ds" | "c4d" | "indd" => FileDomainCategory::TasarimVe3D,
        "mp4" | "mkv" | "mov" | "avi" | "wmv" | "webm" | "flv" | "m4v" | "mpeg" | "mpg"
        | "m2ts" => FileDomainCategory::Videolar,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "midi" | "mid" => {
            FileDomainCategory::Ses
        }
        "js" | "jsx" | "ts" | "tsx" | "py" | "java" | "kt" | "cs" | "cpp" | "c" | "h" | "hpp"
        | "go" | "rs" | "rb" | "php" | "swift" | "dart" | "html" | "css" | "scss" | "less"
        | "json" | "yaml" | "yml" | "toml" | "xml" | "sql" | "sqlite" | "db" | "sh" | "ps1"
        | "bat" | "cmd" | "env" | "ipynb" => FileDomainCategory::KodVeVeri,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" | "tgz" => {
            FileDomainCategory::Arsivler
        }
        "exe" | "msi" | "msix" | "appx" | "dmg" | "pkg" | "deb" | "apk" => {
            FileDomainCategory::Kurulumlar
        }
        "epub" | "mobi" | "azw3" | "djvu" | "cbz" | "cbr" => FileDomainCategory::EKitaplar,
        _ => FileDomainCategory::Diger,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn categorizes_apps_with_steam_utility_override() {
        assert_eq!(
            categorize_app(&CategorizeInput {
                name: "RocketDock".into(),
                ..Default::default()
            })
            .category,
            AppCategoryId::Utilities
        );
        assert_eq!(
            categorize_app(&CategorizeInput {
                name: "Wallpaper Engine".into(),
                sources: vec![AppSource::Steam],
                ..Default::default()
            }),
            CategorizeResult {
                category: AppCategoryId::Utilities,
                is_game: false
            }
        );
        assert_eq!(
            categorize_app(&CategorizeInput {
                name: "Cyberpunk 2077".into(),
                sources: vec![AppSource::Steam],
                ..Default::default()
            }),
            CategorizeResult {
                category: AppCategoryId::Games,
                is_game: true
            }
        );
        assert_eq!(
            categorize_app(&CategorizeInput {
                name: "Visual Studio Code".into(),
                ..Default::default()
            })
            .category,
            AppCategoryId::Dev
        );
        assert_eq!(
            categorize_app(&CategorizeInput {
                name: "Google Chrome".into(),
                ..Default::default()
            })
            .category,
            AppCategoryId::Browsers
        );
    }

    #[test]
    fn categorizes_file_extensions_to_domains() {
        assert_eq!(categorize_file_extension(".PDF"), FileDomainCategory::Belgeler);
        assert_eq!(categorize_file_extension("png"), FileDomainCategory::Gorseller);
        assert_eq!(categorize_file_extension(".rs"), FileDomainCategory::KodVeVeri);
        assert_eq!(categorize_file_extension(".lnk"), FileDomainCategory::Kisayollar);
        assert_eq!(categorize_file_extension("psd"), FileDomainCategory::TasarimVe3D);
        assert_eq!(categorize_file_extension("epub"), FileDomainCategory::EKitaplar);
        assert_eq!(categorize_file_extension(""), FileDomainCategory::Diger);
        assert_eq!(categorize_file_extension("unknownext"), FileDomainCategory::Diger);
    }
}
