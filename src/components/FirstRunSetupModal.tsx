import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Globe, ShieldCheck, Sparkles } from 'lucide-react';
import {
  LANGUAGE_META,
  type AppLanguage,
  type UpdateInstallMode,
} from '@shared/types';

interface FirstRunSetupModalProps {
  open: boolean;
  language: AppLanguage;
  installMode: UpdateInstallMode;
  onSelectLanguage: (lang: AppLanguage) => void;
  onComplete: (opts: { language: AppLanguage; autoCheckUpdates: boolean; startTour: boolean }) => void;
}

const WIZARD_LANGUAGES: readonly AppLanguage[] = ['en', 'tr', 'de', 'es', 'fr', 'pt'] as const;

interface WizardCopy {
  stepOf: (step: number, total: number) => string;
  langTitle: string;
  langSubtitle: string;
  privacyTitle: string;
  privacySubtitle: string;
  zeroTelemetryNote: string;
  optManualTitle: string;
  optManualDesc: string;
  optAutoTitle: string;
  optAutoDescStandard: string;
  optAutoDescStore: string;
  back: string;
  next: string;
  startTour: string;
  finishSkipTour: string;
  defaultTag: string;
}

const COPY: Record<AppLanguage, WizardCopy> = {
  en: {
    stepOf: (s, t) => `Setup ${s} / ${t}`,
    langTitle: 'Choose your language',
    langSubtitle: 'Select the interface language for Kapsül. You can change this anytime in Settings.',
    privacyTitle: 'Zero telemetry & update checks',
    privacySubtitle: 'Kapsül runs offline with zero analytics or tracking. Choose how you want to check for updates.',
    zeroTelemetryNote: 'No account, no usage telemetry, and no silent installs.',
    optManualTitle: 'Keep offline (Check manually)',
    optManualDesc: 'No network requests at startup. You can still check for updates anytime from Settings.',
    optAutoTitle: 'Check for updates on startup',
    optAutoDescStandard: 'Checks GitHub Releases on startup and only notifies you. Downloads and installs always require your approval.',
    optAutoDescStore: 'Checks Microsoft Store catalog on startup to notify when a new Store version is live. Updates install only through Microsoft Store.',
    back: 'Back',
    next: 'Continue',
    startTour: 'Finish & Start Tour',
    finishSkipTour: 'Finish without Tour',
    defaultTag: 'Default',
  },
  tr: {
    stepOf: (s, t) => `Kurulum ${s} / ${t}`,
    langTitle: 'Dilini seç',
    langSubtitle: 'Kapsül arayüz dilini belirle. Bunu istediğin zaman Ayarlar üzerinden değiştirebilirsin.',
    privacyTitle: 'Sıfır telemetri ve güncelleme kontrolü',
    privacySubtitle: 'Kapsül sıfır analitik ve sıfır izleme ile yerel çalışır. Güncelleme kontrol tercihini belirle.',
    zeroTelemetryNote: 'Hesap yok, kullanım telemetrisi yok, sessiz kurulum yok.',
    optManualTitle: 'Çevrimdışı kal (Manuel kontrol)',
    optManualDesc: 'Başlangıçta hiçbir ağ isteği yapılmaz. İstediğin zaman Ayarlar sekmesinden manuel kontrol edebilirsin.',
    optAutoTitle: 'Başlangıçta güncellemeleri kontrol et',
    optAutoDescStandard: 'Başlangıçta GitHub Releases üzerinden yeni sürümü kontrol edip yalnızca bildirim gösterir. İndirme ve kurulum her zaman senin onayına bağlıdır.',
    optAutoDescStore: 'Başlangıçta Microsoft Store kataloğunu kontrol edip yeni Store sürümü hazır olduğunda bildirir. Güncellemeler yalnızca Microsoft Store üzerinden kurulur.',
    back: 'Geri',
    next: 'Devam Et',
    startTour: 'Bitir ve Rehberi Başlat',
    finishSkipTour: 'Rehberi Atlayıp Başla',
    defaultTag: 'Varsayılan',
  },
  de: {
    stepOf: (s, t) => `Einrichtung ${s} / ${t}`,
    langTitle: 'Sprache wählen',
    langSubtitle: 'Wähle die Oberfläche von Kapsül. Du kannst dies jederzeit in den Einstellungen ändern.',
    privacyTitle: 'Keine Telemetrie & Update-Prüfung',
    privacySubtitle: 'Kapsül arbeitet lokal ohne Analyse oder Tracking. Wähle, wie nach Updates gesucht werden soll.',
    zeroTelemetryNote: 'Kein Konto, keine Nutzungstelemetrie, keine stille Installation.',
    optManualTitle: 'Offline bleiben (Manuell prüfen)',
    optManualDesc: 'Keine Netzwerkanfragen beim Start. Updates lassen sich jederzeit manuell in den Einstellungen prüfen.',
    optAutoTitle: 'Beim Start nach Updates suchen',
    optAutoDescStandard: 'Prüft beim Start GitHub Releases und zeigt nur eine Benachrichtigung. Download und Installation erfordern immer deine Zustimmung.',
    optAutoDescStore: 'Prüft beim Start den Microsoft Store-Katalog und benachrichtigt bei neuer Store-Version. Updates werden nur über den Microsoft Store installiert.',
    back: 'Zurück',
    next: 'Weiter',
    startTour: 'Abschließen & Tour starten',
    finishSkipTour: 'Ohne Tour starten',
    defaultTag: 'Standard',
  },
  es: {
    stepOf: (s, t) => `Configuración ${s} / ${t}`,
    langTitle: 'Elige tu idioma',
    langSubtitle: 'Selecciona el idioma de la interfaz de Kapsül. Puedes cambiarlo en cualquier momento en Ajustes.',
    privacyTitle: 'Cero telemetría y actualizaciones',
    privacySubtitle: 'Kapsül funciona sin conexión, sin analíticas ni rastreo. Elige cómo comprobar actualizaciones.',
    zeroTelemetryNote: 'Sin cuenta, sin telemetría de uso y sin instalaciones silenciosas.',
    optManualTitle: 'Mantener sin conexión (Manual)',
    optManualDesc: 'Cero solicitudes de red al iniciar. Puedes buscar actualizaciones manualmente en Ajustes cuando quieras.',
    optAutoTitle: 'Buscar actualizaciones al iniciar',
    optAutoDescStandard: 'Comprueba GitHub Releases al iniciar y solo te avisa. Las descargas e instalaciones siempre requieren tu confirmación.',
    optAutoDescStore: 'Comprueba el catálogo de Microsoft Store al iniciar para avisarte cuando haya una nueva versión. Las actualizaciones solo se instalan desde Microsoft Store.',
    back: 'Atrás',
    next: 'Continuar',
    startTour: 'Finalizar e iniciar guía',
    finishSkipTour: 'Finalizar sin guía',
    defaultTag: 'Predeterminado',
  },
  fr: {
    stepOf: (s, t) => `Configuration ${s} / ${t}`,
    langTitle: 'Choisissez votre langue',
    langSubtitle: 'Sélectionnez la langue de l’interface Kapsül. Modifiable à tout moment dans les Paramètres.',
    privacyTitle: 'Zéro télémétrie et mises à jour',
    privacySubtitle: 'Kapsül fonctionne hors ligne sans suivi ni analytique. Choisissez votre mode de vérification des mises à jour.',
    zeroTelemetryNote: 'Aucun compte, aucune télémétrie et aucune installation silencieuse.',
    optManualTitle: 'Rester hors ligne (Vérification manuelle)',
    optManualDesc: 'Aucune requête réseau au démarrage. Vous pouvez vérifier les mises à jour manuellement dans les Paramètres.',
    optAutoTitle: 'Vérifier les mises à jour au démarrage',
    optAutoDescStandard: 'Vérifie GitHub Releases au démarrage et affiche uniquement une notification. Le téléchargement et l’installation exigent toujours votre accord.',
    optAutoDescStore: 'Vérifie le catalogue Microsoft Store au démarrage pour vous avertir d’une nouvelle version. Les mises à jour s’installent uniquement via le Microsoft Store.',
    back: 'Retour',
    next: 'Continuer',
    startTour: 'Terminer et lancer la visite',
    finishSkipTour: 'Terminer sans visite',
    defaultTag: 'Par défaut',
  },
  pt: {
    stepOf: (s, t) => `Configuração ${s} / ${t}`,
    langTitle: 'Escolha seu idioma',
    langSubtitle: 'Selecione o idioma da interface do Kapsül. Você pode alterar isso quando quiser em Configurações.',
    privacyTitle: 'Zero telemetria e atualizações',
    privacySubtitle: 'O Kapsül funciona offline sem rastreamento ou analytics. Escolha como verificar atualizações.',
    zeroTelemetryNote: 'Sem conta, sem telemetria de uso e sem instalações silenciosas.',
    optManualTitle: 'Manter offline (Verificação manual)',
    optManualDesc: 'Nenhuma requisição de rede ao iniciar. Você pode verificar atualizações manualmente em Configurações.',
    optAutoTitle: 'Verificar atualizações ao iniciar',
    optAutoDescStandard: 'Consulta GitHub Releases ao iniciar e apenas notifica. Downloads e instalações sempre dependem da sua aprovação.',
    optAutoDescStore: 'Consulta o catálogo da Microsoft Store ao iniciar para avisar quando houver nova versão. Atualizações são instaladas apenas pela Microsoft Store.',
    back: 'Voltar',
    next: 'Continuar',
    startTour: 'Concluir e iniciar tour',
    finishSkipTour: 'Concluir sem tour',
    defaultTag: 'Padrão',
  },
};

export function FirstRunSetupModal({
  open,
  language,
  installMode,
  onSelectLanguage,
  onComplete,
}: FirstRunSetupModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language || 'en');
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(1);
      setSelectedLang(language || 'en');
    }
  }, [open, language]);

  if (!open) return null;

  const ui = COPY[selectedLang] ?? COPY.en;
  const isStore = installMode === 'store';

  const handleChooseLanguage = (code: AppLanguage) => {
    setSelectedLang(code);
    onSelectLanguage(code);
  };

  return createPortal(
    <div className="modal-backdrop">
      <div
        className="modal-box"
        role="dialog"
        aria-modal="true"
        aria-label={step === 1 ? ui.langTitle : ui.privacyTitle}
        style={{ maxWidth: 520, padding: '22px 24px' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <span className="tour-step-pill">
            {step === 1 ? <Globe size={11} /> : <ShieldCheck size={11} />}
            <span>{ui.stepOf(step, 2)}</span>
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Kapsül
          </span>
        </div>

        {step === 1 ? (
          <>
            <h3 style={{ margin: '0 0 6px', fontSize: 18, color: 'var(--ink-primary)' }}>
              {ui.langTitle}
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              {ui.langSubtitle}
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
                marginBottom: 18,
              }}
            >
              {WIZARD_LANGUAGES.map((code) => {
                const meta = LANGUAGE_META[code];
                const active = selectedLang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleChooseLanguage(code)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '11px 12px',
                      borderRadius: 10,
                      border: active
                        ? '1px solid var(--ink-primary)'
                        : '1px solid var(--border-subtle)',
                      background: active ? 'var(--bg-hover)' : 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 13, fontWeight: active ? 600 : 500 }}>
                        {meta.nativeName}
                      </span>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                        {meta.code}
                        {code === 'en' ? ` · ${ui.defaultTag}` : ''}
                      </span>
                    </div>
                    {active && <Check size={14} />}
                  </button>
                );
              })}
            </div>

            <div className="modal-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep(2)}
              >
                <span>{ui.next}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 style={{ margin: '0 0 6px', fontSize: 18, color: 'var(--ink-primary)' }}>
              {ui.privacyTitle}
            </h3>
            <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              {ui.privacySubtitle}
            </p>
            <div
              className="mono"
              style={{
                fontSize: 11,
                color: 'var(--ink-muted)',
                padding: '7px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                marginBottom: 14,
              }}
            >
              {ui.zeroTelemetryNote}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
              <button
                type="button"
                onClick={() => setAutoCheckUpdates(false)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '12px 13px',
                  borderRadius: 10,
                  border: !autoCheckUpdates
                    ? '1px solid var(--ink-primary)'
                    : '1px solid var(--border-subtle)',
                  background: !autoCheckUpdates ? 'var(--bg-hover)' : 'var(--bg-surface)',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 3 }}>
                    {ui.optManualTitle}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                    {ui.optManualDesc}
                  </div>
                </div>
                {!autoCheckUpdates && <Check size={15} style={{ flexShrink: 0, marginTop: 2 }} />}
              </button>

              <button
                type="button"
                onClick={() => setAutoCheckUpdates(true)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '12px 13px',
                  borderRadius: 10,
                  border: autoCheckUpdates
                    ? '1px solid var(--ink-primary)'
                    : '1px solid var(--border-subtle)',
                  background: autoCheckUpdates ? 'var(--bg-hover)' : 'var(--bg-surface)',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 3 }}>
                    {ui.optAutoTitle}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                    {isStore ? ui.optAutoDescStore : ui.optAutoDescStandard}
                  </div>
                </div>
                {autoCheckUpdates && <Check size={15} style={{ flexShrink: 0, marginTop: 2 }} />}
              </button>
            </div>

            <div
              className="modal-actions"
              style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
            >
              <button type="button" className="btn btn-sm" onClick={() => setStep(1)}>
                <ArrowLeft size={13} />
                {ui.back}
              </button>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onComplete({
                      language: selectedLang,
                      autoCheckUpdates,
                      startTour: false,
                    })
                  }
                >
                  {ui.finishSkipTour}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onComplete({
                      language: selectedLang,
                      autoCheckUpdates,
                      startTour: true,
                    })
                  }
                >
                  <Sparkles size={13} />
                  {ui.startTour}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
