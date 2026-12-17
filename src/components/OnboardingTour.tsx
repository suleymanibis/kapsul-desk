import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Sparkles, X } from 'lucide-react';
import type { AppLanguage } from '@shared/types';
import { pickLang, useI18n } from '../i18n';
import type { ActiveTab } from './TitleBar';

interface OnboardingTourProps {
  open: boolean;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onFinish: () => void;
}

interface TourStep {
  id: string;
  targetTab: ActiveTab;
  selector: string;
  copy: Record<AppLanguage, { title: string; body: string }>;
  preferredPlacement?: 'bottom' | 'top' | 'left' | 'right';
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    targetTab: 'home',
    selector: '[data-tour="home-grid"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: "Kapsül'e Hoş Geldin",
        body: 'Tüm araçlarına buradan tek tıkla ulaşabilirsin. Kısa bir turla masaüstü grupları, klasör otomasyonu, temizleyici ve sistem araçlarını tanıyalım.',
      },
      en: {
        title: 'Welcome to Kapsül',
        body: 'Access every workspace from this deck. Take a quick tour of desktop groups, folder automation, cleaner, and system tools.',
      },
      de: {
        title: 'Willkommen bei Kapsül',
        body: 'Greife hier mit einem Klick auf alle Werkzeuge zu. Entdecke kurz Desktop-Gruppen, Ordner-Automatisierung, Bereinigung und System-Tools.',
      },
      es: {
        title: 'Bienvenido a Kapsül',
        body: 'Accede a cada herramienta con un clic. Hagamos un recorrido rápido por grupos de escritorio, carpetas, limpiador y sistema.',
      },
      fr: {
        title: 'Bienvenue dans Kapsül',
        body: 'Accédez à tous vos outils en un clic. Faisons un tour rapide des groupes de bureau, dossiers, nettoyage et outils système.',
      },
      pt: {
        title: 'Bem-vindo ao Kapsül',
        body: 'Acesse todas as ferramentas em um clique. Faça um tour rápido por grupos da área de trabalho, pastas, limpeza e sistema.',
      },
    },
  },
  {
    id: 'disks',
    targetTab: 'home',
    selector: '[data-tour="disk-rail"]',
    preferredPlacement: 'right',
    copy: {
      tr: {
        title: 'Canlı Disk Durum Paneli',
        body: 'Bilgisayarındaki tüm sürücülerin doluluk ve boş alan durumunu her sekmede sol panelden takip et. Herhangi bir diske tıklayıp Gezginde açabilir veya paneli daraltabilirsin.',
      },
      en: {
        title: 'Live Drives Panel',
        body: 'Monitor capacity and free space for every drive right from the left panel on any tab. Click a drive to open it in Explorer, or collapse the panel anytime.',
      },
      de: {
        title: 'Live-Laufwerksleiste',
        body: 'Behalte Belegung und freien Speicher aller Laufwerke in jedem Tab links im Blick. Klicke auf ein Laufwerk für den Explorer oder klappe die Leiste bei Bedarf ein.',
      },
      es: {
        title: 'Panel en vivo de discos',
        body: 'Consulta el espacio libre y usado de todas tus unidades en el panel izquierdo desde cualquier pestaña. Haz clic para abrir en el Explorador o contráelo cuando quieras.',
      },
      fr: {
        title: 'Panneau des disques en direct',
        body: 'Suivez l’espace libre et occupé de tous vos lecteurs dans le panneau gauche sur chaque onglet. Cliquez sur un disque pour l’ouvrir dans l’Explorateur ou réduisez le panneau.',
      },
      pt: {
        title: 'Painel ao vivo de discos',
        body: 'Acompanhe o espaço livre e usado de todas as unidades no painel esquerdo em qualquer aba. Clique em um disco para abrir no Explorador ou recolha o painel quando quiser.',
      },
    },
  },
  {
    id: 'palette',
    targetTab: 'home',
    selector: '[data-tour="palette-trigger"]',
    preferredPlacement: 'bottom',
    copy: {
      tr: {
        title: 'Komut Paleti (Ctrl+K)',
        body: 'Uygulama aç, masaüstü profili değiştir veya hızlı temizlik başlat. Ayarlar üzerinden Alt+Space ile Windows genelinden çağırabilirsin.',
      },
      en: {
        title: 'Command Palette (Ctrl+K)',
        body: 'Launch any app, switch desktop profiles, or trigger quick actions. Enable Alt+Space in Settings to summon it anywhere on Windows.',
      },
      de: {
        title: 'Befehlspalette (Strg+K)',
        body: 'Starte Apps, wechsle Desktop-Profile oder führe Schnellaktionen aus. Aktiviere Alt+Leertaste in den Einstellungen für globalen Zugriff.',
      },
      es: {
        title: 'Paleta de comandos (Ctrl+K)',
        body: 'Abre apps, cambia perfiles de escritorio o ejecuta acciones rápidas. Activa Alt+Espacio en Ajustes para abrirla desde cualquier lugar.',
      },
      fr: {
        title: 'Palette de commandes (Ctrl+K)',
        body: 'Lancez des applications, changez de profil ou exécutez des actions rapides. Activez Alt+Espace dans les Paramètres pour un accès global.',
      },
      pt: {
        title: 'Paleta de comandos (Ctrl+K)',
        body: 'Abra apps, troque perfis ou execute ações rápidas. Ative Alt+Espaço em Configurações para chamá-la em qualquer lugar do Windows.',
      },
    },
  },
  {
    id: 'desktop',
    targetTab: 'desktop',
    selector: '[data-tour="desktop-modes"]',
    preferredPlacement: 'bottom',
    copy: {
      tr: {
        title: 'Masaüstü Grupları, Bölgeler & Klasörle',
        body: 'Üst şeritten cam grup pencereleri ve Yapılacaklar/Hava Durumu widgetları ekle; sağdaki Grup, Düzenler ve Ayarlar sekmelerinden şablon, özel profil ve görünümü sade biçimde yönet.',
      },
      en: {
        title: 'Desktop Groups, Zones & Folders',
        body: 'Add frosted group windows and To-Do/Weather widgets from the top bar, and manage templates, custom profiles, and options cleanly inside the right inspector tabs.',
      },
      de: {
        title: 'Desktop-Gruppen, Zonen & Ordner',
        body: 'Erstelle Gruppenfenster sowie Aufgaben-/Wetter-Widgets oben und verwalte Vorlagen, eigene Profile und Optionen übersichtlich in den rechten Inspektor-Tabs.',
      },
      es: {
        title: 'Grupos, zonas y carpetas del escritorio',
        body: 'Añade ventanas de grupo y widgets de tareas o clima desde la barra superior, y gestiona plantillas, perfiles y opciones en las pestañas del panel derecho.',
      },
      fr: {
        title: 'Groupes, zones et dossiers du bureau',
        body: 'Ajoutez des groupes floutés et widgets Tâches/Météo depuis la barre supérieure, et gérez modèles, profils et options dans les onglets du panneau droit.',
      },
      pt: {
        title: 'Grupos, zonas e pastas na Área de Trabalho',
        body: 'Adicione janelas de grupo e widgets de Tarefas/Clima pela barra superior e gerencie modelos, perfis e opções nas abas organizadas do inspetor à direita.',
      },
    },
  },
  {
    id: 'folder',
    targetTab: 'folder',
    selector: '[data-tour="dock-folder"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: 'Klasör Düzenleyici & Oto-Gözcü',
        body: 'Hedef klasörü seçip Dosyaları Düzenle, Alt Klasörler, Oto-Gözcü ve Geçmiş sekmeleriyle çalış. Tıklanabilir önizleme kartları ve tek tıkla geri alma her zaman hazır.',
      },
      en: {
        title: 'Folder Organizer & Auto-Watch',
        body: 'Pick a target folder and switch cleanly across Organize Files, Subfolders, Auto-Watch, and History tabs — with clickable bucket filters and one-click undo.',
      },
      de: {
        title: 'Ordner-Organizer & Auto-Überwachung',
        body: 'Wähle einen Zielordner und arbeite übersichtlich in den Tabs Dateien sortieren, Unterordner, Auto-Überwachung und Verlauf — inklusive 1-Klick-Rückgängig.',
      },
      es: {
        title: 'Organizador de carpetas y observador',
        body: 'Elige una carpeta y trabaja en las pestañas Organizar archivos, Subcarpetas, Vigilancia automática e Historial, con filtros interactivos y deshacer en un clic.',
      },
      fr: {
        title: 'Organiseur de dossiers et surveillance',
        body: 'Choisissez un dossier cible et utilisez les onglets Trier, Sous-dossiers, Surveillance auto et Historique — avec filtres interactifs et annulation en un clic.',
      },
      pt: {
        title: 'Organizador de pastas e monitor',
        body: 'Escolha uma pasta e navegue pelas abas Organizar arquivos, Subpastas, Monitoramento e Histórico — com filtros interativos e desfazer em um clique.',
      },
    },
  },
  {
    id: 'apps',
    targetTab: 'apps',
    selector: '[data-tour="dock-apps"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: 'Uygulamalar, WinGet & Artık Tarayıcı',
        body: 'Sık kullandığın uygulamaları sabitle, WinGet güncellemelerini tara ve bir programı kaldırdıktan sonra kalan artık klasörleri güvenle temizle.',
      },
      en: {
        title: 'Apps, WinGet & Leftover Scanner',
        body: 'Pin favorite apps, scan for WinGet updates, and safely review leftover folders after uninstalling an application.',
      },
      de: {
        title: 'Apps, WinGet & Restdaten-Scanner',
        body: 'Hefte Favoriten an, prüfe WinGet-Updates und überprüfe verbleibende Ordner nach einer Deinstallation sicher.',
      },
      es: {
        title: 'Apps, WinGet y escáner de restos',
        body: 'Fija tus apps favoritas, busca actualizaciones con WinGet y revisa carpetas residuales tras desinstalar programas.',
      },
      fr: {
        title: 'Apps, WinGet et analyse des résidus',
        body: 'Épinglez vos apps favorites, recherchez les mises à jour WinGet et vérifiez les dossiers résiduels après désinstallation.',
      },
      pt: {
        title: 'Apps, WinGet e scanner de sobras',
        body: 'Fixe seus apps favoritos, busque atualizações via WinGet e revise pastas residuais com segurança após desinstalar.',
      },
    },
  },
  {
    id: 'cleaner',
    targetTab: 'cleaner',
    selector: '[data-tour="dock-cleaner"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: 'Temizlik & Çift Dosya Analizi',
        body: 'Geçici dosyaları Geri Dönüşüm Kutusu güvencesiyle temizle, dosyaları tek tek seç, kopya ve büyük dosyaları tespit et.',
      },
      en: {
        title: 'Cleaner & Duplicate Analyzer',
        body: 'Clean temporary files safely via Recycle Bin, inspect and select individual files, and find duplicate or large files.',
      },
      de: {
        title: 'Bereinigung & Duplikat-Analyse',
        body: 'Bereinige temporäre Dateien sicher über den Papierkorb, wähle Dateien einzeln aus und finde Duplikate oder große Dateien.',
      },
      es: {
        title: 'Limpiador y análisis de duplicados',
        body: 'Limpia archivos temporales con la Papelera, revisa y selecciona archivos individuales y detecta duplicados o archivos grandes.',
      },
      fr: {
        title: 'Nettoyage et détection de doublons',
        body: 'Nettoyez les fichiers temporaires via la Corbeille, sélectionnez les fichiers un par un et repérez les doublons ou gros fichiers.',
      },
      pt: {
        title: 'Limpeza e análise de duplicados',
        body: 'Limpe temporários com segurança pela Lixeira, selecione arquivos individualmente e encontre cópias ou arquivos grandes.',
      },
    },
  },
  {
    id: 'startup',
    targetTab: 'startup',
    selector: '[data-tour="dock-startup"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: 'Başlangıç Yöneticisi',
        body: 'Windows açılışında çalışan uygulamaları anahtarla kapatıp aç, etki düzeylerini ve tam dosya yollarını detay penceresinden incele.',
      },
      en: {
        title: 'Startup Manager',
        body: 'Toggle apps that run at Windows startup, check their impact, and inspect full paths and arguments in the details view.',
      },
      de: {
        title: 'Autostart-Manager',
        body: 'Aktiviere oder deaktiviere Autostart-Apps per Schalter, prüfe deren Auswirkung und sieh dir Pfade und Argumente im Detail an.',
      },
      es: {
        title: 'Gestor de inicio',
        body: 'Activa o desactiva apps que se inician con Windows, consulta su impacto e inspecciona rutas y argumentos en detalle.',
      },
      fr: {
        title: 'Gestionnaire de démarrage',
        body: 'Activez ou désactivez les apps au démarrage de Windows, vérifiez leur impact et consultez leurs chemins complets.',
      },
      pt: {
        title: 'Gerenciador de inicialização',
        body: 'Ative ou desative apps na inicialização do Windows, veja o impacto e inspecione caminhos completos e argumentos.',
      },
    },
  },
  {
    id: 'usage',
    targetTab: 'usage',
    selector: '[data-tour="dock-usage"]',
    preferredPlacement: 'top',
    copy: {
      tr: {
        title: 'Sistem Sağlığı & Kullanım',
        body: 'Canlı RAM, CPU, GPU değerlerini, gün içi aktif uygulama sürelerini ve disk alanı önerilerini tek ekrandan takip et.',
      },
      en: {
        title: 'System Health & Usage',
        body: 'Track live RAM, CPU, and GPU usage, hourly app activity, and practical suggestions to reclaim disk space.',
      },
      de: {
        title: 'Systemzustand & Nutzung',
        body: 'Verfolge Live-RAM-, CPU- und GPU-Werte, stündliche App-Aktivität und Vorschläge zum Freigeben von Speicherplatz.',
      },
      es: {
        title: 'Salud del sistema y uso',
        body: 'Supervisa RAM, CPU y GPU en vivo, actividad horaria de apps y sugerencias prácticas para liberar espacio en disco.',
      },
      fr: {
        title: 'Santé système et utilisation',
        body: 'Suivez RAM, CPU et GPU en direct, activité horaire des apps et suggestions pratiques pour libérer de l’espace disque.',
      },
      pt: {
        title: 'Saúde do sistema e uso',
        body: 'Acompanhe RAM, CPU e GPU em tempo real, atividade por hora dos apps e sugestões práticas para liberar espaço.',
      },
    },
  },
  {
    id: 'undo-settings',
    targetTab: 'settings',
    selector: '[data-tour="undo-controls"]',
    preferredPlacement: 'bottom',
    copy: {
      tr: {
        title: 'Geri Al (Ctrl+Z) & Kategorili Ayarlar',
        body: 'Ctrl+Z / Ctrl+Y ile son işlemlerini geri al veya yinele. Ayarlar sekmesindeki 5 kategori ve anlık arama ile otomasyon, hatırlatma ve yedekleri hızla bul.',
      },
      en: {
        title: 'Undo (Ctrl+Z) & Categorized Settings',
        body: 'Press Ctrl+Z / Ctrl+Y to undo or redo actions. Use the 5 clean Settings categories and instant search to configure automation, uptime alerts, and JSON backups.',
      },
      de: {
        title: 'Rückgängig (Strg+Z) & Kategorisierte Einstellungen',
        body: 'Nutze Strg+Z / Strg+Y für Aktionen. Finde Automatisierung, Laufzeit-Hinweise und JSON-Backups blitzschnell über die 5 Kategorien und Sofortsuche.',
      },
      es: {
        title: 'Deshacer (Ctrl+Z) y Ajustes por categoría',
        body: 'Usa Ctrl+Z / Ctrl+Y para deshacer o rehacer. Encuentra automatización, avisos de uso y copias JSON con las 5 categorías y la búsqueda instantánea.',
      },
      fr: {
        title: 'Annuler (Ctrl+Z) et Paramètres classés',
        body: 'Utilisez Ctrl+Z / Ctrl+Y pour annuler ou rétablir. Retrouvez automatisation, rappels et sauvegardes JSON via les 5 catégories et la recherche instantanée.',
      },
      pt: {
        title: 'Desfazer (Ctrl+Z) e Configurações organizadas',
        body: 'Use Ctrl+Z / Ctrl+Y para desfazer ou refazer. Encontre automação, alertas de uso e backups JSON com as 5 categorias e a busca instantânea.',
      },
    },
  },
];

interface BubblePos {
  top: number;
  left: number;
  arrowSide: 'top' | 'bottom' | 'left';
  arrowLeft: number;
  arrowTop: number;
  rect: { top: number; left: number; width: number; height: number } | null;
}

export function OnboardingTour({
  open,
  activeTab,
  onSelectTab,
  onFinish,
}: OnboardingTourProps) {
  const { lang } = useI18n();
  const tourUi = pickLang(lang, {
    tr: { label: 'Rehber Turu', close: 'Turu kapat', skip: 'Atla', back: 'Geri', next: 'İleri', finish: 'Bitir' },
    en: { label: 'Guided Tour', close: 'Skip tour', skip: 'Skip', back: 'Back', next: 'Next', finish: 'Finish' },
    de: { label: 'Geführte Tour', close: 'Tour schließen', skip: 'Überspringen', back: 'Zurück', next: 'Weiter', finish: 'Fertig' },
    es: { label: 'Guía rápida', close: 'Cerrar guía', skip: 'Omitir', back: 'Atrás', next: 'Siguiente', finish: 'Finalizar' },
    fr: { label: 'Visite guidée', close: 'Fermer la visite', skip: 'Passer', back: 'Retour', next: 'Suivant', finish: 'Terminer' },
    pt: { label: 'Tour guiado', close: 'Fechar tour', skip: 'Pular', back: 'Voltar', next: 'Próximo', finish: 'Concluir' },
  });
  const [stepIndex, setStepIndex] = useState(0);
  const [pos, setPos] = useState<BubblePos>({
    top: 120,
    left: 120,
    arrowSide: 'top',
    arrowLeft: 170,
    arrowTop: 48,
    rect: null,
  });

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];

  // Navigate to the target tab for the current tour step
  useEffect(() => {
    if (!open || !step) return;
    if (activeTab !== step.targetTab) {
      onSelectTab(step.targetTab);
    }
  }, [open, step, activeTab, onSelectTab]);

  // Measure target anchor element and position the speech bubble cleanly inside viewport
  useLayoutEffect(() => {
    if (!open || !step) return;

    const measure = () => {
      const bubbleW = 340;
      const bubbleH = 196;
      const margin = 16;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const el = document.querySelector(step.selector) as HTMLElement | null;
      if (!el) {
        setPos({
          top: Math.max(margin, Math.round((vh - bubbleH) / 2)),
          left: Math.max(margin, Math.round((vw - bubbleW) / 2)),
          arrowSide: 'top',
          arrowLeft: Math.round(bubbleW / 2),
          arrowTop: 48,
          rect: null,
        });
        return;
      }

      const r = el.getBoundingClientRect();

      if (step.preferredPlacement === 'right' && vw - r.right >= bubbleW + margin + 18) {
        const left = Math.round(r.right + 14);
        const targetAnchorY = Math.min(r.top + 110, r.top + r.height / 2);
        const top = Math.max(margin + 46, Math.min(vh - bubbleH - margin, Math.round(targetAnchorY - 48)));
        const arrowTop = Math.max(24, Math.min(bubbleH - 24, Math.round(targetAnchorY - top)));
        setPos({
          top,
          left,
          arrowSide: 'left',
          arrowLeft: 0,
          arrowTop,
          rect: {
            top: Math.max(0, Math.round(r.top - 2)),
            left: Math.max(0, Math.round(r.left - 2)),
            width: Math.round(r.width + 4),
            height: Math.round(r.height + 4),
          },
        });
        return;
      }

      const targetCenterX = r.left + r.width / 2;
      const left = Math.max(margin, Math.min(vw - bubbleW - margin, Math.round(targetCenterX - bubbleW / 2)));
      const arrowLeft = Math.max(24, Math.min(bubbleW - 24, Math.round(targetCenterX - left)));

      const preferTop = step.preferredPlacement === 'top';
      const spaceBelow = vh - r.bottom;
      const spaceAbove = r.top;

      let placeAbove = preferTop ? spaceAbove >= bubbleH + 22 : spaceBelow < bubbleH + 22 && spaceAbove > spaceBelow;
      if (r.top < 80) placeAbove = false;

      const top = placeAbove
        ? Math.max(margin, Math.round(r.top - bubbleH - 14))
        : Math.min(vh - bubbleH - margin, Math.round(r.bottom + 14));

      setPos({
        top,
        left,
        arrowSide: placeAbove ? 'bottom' : 'top',
        arrowLeft,
        arrowTop: 48,
        rect: {
          top: Math.max(0, Math.round(r.top - 4)),
          left: Math.max(0, Math.round(r.left - 4)),
          width: Math.round(r.width + 8),
          height: Math.round(r.height + 8),
        },
      });
    };

    measure();
    const raf = window.requestAnimationFrame(measure);
    const t = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
    };
  }, [open, step, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onFinish();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (stepIndex >= TOUR_STEPS.length - 1) onFinish();
        else setStepIndex((i) => i + 1);
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, onFinish]);

  if (!open) return null;

  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return createPortal(
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-label={tourUi.label}>
      <div className={`tour-scrim ${pos.rect ? 'has-spotlight' : ''}`} onClick={onFinish} />

      {pos.rect && (
        <div
          className="tour-spotlight"
          style={{
            top: pos.rect.top,
            left: pos.rect.left,
            width: pos.rect.width,
            height: pos.rect.height,
          }}
        />
      )}

      <div
        className={`tour-bubble arrow-${pos.arrowSide}`}
        style={{
          top: pos.top,
          left: pos.left,
          ['--tour-arrow-left' as string]: `${pos.arrowLeft}px`,
          ['--tour-arrow-top' as string]: `${pos.arrowTop}px`,
        }}
      >
        <div className="tour-bubble-head">
          <span className="tour-step-pill">
            <Sparkles size={11} />
            <span>
              {stepIndex + 1} / {TOUR_STEPS.length}
            </span>
          </span>
          <button
            type="button"
            className="tour-close-btn"
            onClick={onFinish}
            title={tourUi.close}
          >
            <X size={14} />
          </button>
        </div>

        <h4 className="tour-bubble-title">{(step.copy[lang] ?? step.copy.en).title}</h4>
        <p className="tour-bubble-body">{(step.copy[lang] ?? step.copy.en).body}</p>

        <div className="tour-bubble-foot">
          <button type="button" className="tour-skip-link" onClick={onFinish}>
            {tourUi.skip}
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            {stepIndex > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft size={12} />
                {tourUi.back}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                if (isLast) onFinish();
                else setStepIndex((i) => i + 1);
              }}
            >
              <span>{isLast ? tourUi.finish : tourUi.next}</span>
              {!isLast && <ArrowRight size={12} />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
