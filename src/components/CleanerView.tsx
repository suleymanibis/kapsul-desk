import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Info,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DiskAnalysisResult,
  AppLanguage,
  JunkCategoryId,
  JunkCleanMode,
  JunkCleanProgress,
  JunkCleanResult,
  JunkScanResult,
  StaleNodeModulesScanResult,
  SystemTelemetry,
} from '@shared/types';
import { getLocaleTag, JUNK_CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface CleanerUI {
  scanFailed: string;
  cleanupFailed: string;
  includeRecentTempLabel: string;
  includeRecentTempHint: string;
  tempTrashNotice: string;
  switchToPermanentBtn: string;
  selectFolderToast: string;
  diskAnalysisFailed: string;
  movedToTrashToast: (count: number, size: string) => string;
  pickProjectFolderToast: string;
  nmScanFailed: string;
  nmCleanedToast: (count: number, size: string) => string;
  hideFiles: string;
  showFiles: string;
  accessNote: (raw: string) => string;
  showingSamples: (shown: number, total: string) => string;
  recycleBinWholeNote: string;
  selectAll: string;
  clearSelection: string;
  colName: string;
  colLocation: string;
  colModified: string;
  colSize: string;
  cleanupStopped: string;
  cleanupCompleted: string;
  reclaimedWord: string;
  deletedWord: string;
  skippedWord: string;
  unableToDeleteWord: string;
  dismissResultAria: string;
  foundAndSelected: string;
  foundWord: string;
  selectedItemsSummary: (selected: string, total: string) => string;
  lastCleanStats: (deleted: number, skipped: number, failed: number) => string;
  selectedCategoriesLabel: string;
  modeShredBtn: string;
  modalShredTitle: string;
  modalShredConfirm: string;
  shredSsdWarning: string;
  advancedSectionTitle: string;
  advancedSectionDesc: string;
  advancedSectionBadge: string;
  runningAppsWarn: (apps: string[]) => string;
  shreddedWord: string;
  vacuumedWord: string;
  truncatedWord: string;
  registryWord: string;
  confirmCleanDesc: (count: string, size: string, mode: JunkCleanMode) => ReactNode;
  confirmNmDesc: (count: number, size: string, permanent: boolean) => ReactNode;
}

const UI: Record<AppLanguage, CleanerUI> = {
  tr: {
    scanFailed: 'Temizlik taraması başarısız.',
    cleanupFailed: 'Temizlik sırasında hata oluştu.',
    includeRecentTempLabel: 'Son 1 saatteki geçici dosyaları da dahil et (< 1 saat)',
    includeRecentTempHint:
      'Aktif kurulumlar veya güncellemeler son 1 saatte oluşturulan geçici dosyaları kullanıyor olabilir.',
    tempTrashNotice:
      'Geçici dosyaları Geri Dönüşüm Kutusuna taşımak, yalnızca Geri Dönüşüm Kutusu boşaltıldığında disk alanı açar.',
    switchToPermanentBtn: 'Kalıcı Sil Moduna Geç',
    selectFolderToast: 'Taramak için en az bir klasör seç.',
    diskAnalysisFailed: 'Disk analizi başarısız.',
    movedToTrashToast: (count, size) =>
      `${count} dosya (${size}) Geri Dönüşüm Kutusuna taşındı.`,
    pickProjectFolderToast: 'Önce bir proje klasörü seç.',
    nmScanFailed: 'node_modules taraması başarısız.',
    nmCleanedToast: (count, size) =>
      `${count} eski node_modules klasörü temizlendi (${size} alan açıldı).`,
    hideFiles: 'Dosyaları gizle',
    showFiles: 'Dosyaları göster',
    accessNote: (raw) => raw,
    showingSamples: (shown, total) => `${total} öğeden ${shown} tanesi gösteriliyor`,
    recycleBinWholeNote: ' · Geri Dönüşüm Kutusu toplu olarak boşaltılır',
    selectAll: 'Tümünü seç',
    clearSelection: 'Seçimi temizle',
    colName: 'Dosya adı',
    colLocation: 'Konum',
    colModified: 'Değiştirilme',
    colSize: 'Boyut',
    cleanupStopped: 'Temizlik durduruldu',
    cleanupCompleted: 'Temizlik tamamlandı',
    reclaimedWord: 'alan açıldı',
    deletedWord: 'silindi',
    skippedWord: 'atlandı',
    unableToDeleteWord: 'silinemedi',
    dismissResultAria: 'Sonucu kapat',
    foundAndSelected: 'Bulunan ve Seçili',
    foundWord: 'bulundu',
    selectedItemsSummary: (selected, total) => `seçili (${selected} / ${total} öğe)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} silindi · ${skipped} atlandı · ${failed} silinemedi`,
    selectedCategoriesLabel: 'Seçili kategoriler:',
    modeShredBtn: 'Parçala (Shred)',
    modalShredTitle: 'Güvenli Parçalama (Shred)',
    modalShredConfirm: 'Güvenli Parçala',
    shredSsdWarning:
      'SSD / NVMe uyarısı: Üzerine yazma yöntemi, aşınma dengeleme (wear-leveling) ve TRIM nedeniyle SSD/NVMe disklerde fiziksel silinmeyi garanti etmez. Hassas veriler için BitLocker tam disk şifrelemesi önerilir.',
    advancedSectionTitle: 'Gelişmiş (Veritabanı İşlemleri)',
    advancedSectionDesc:
      'Uygulama veritabanlarına dokunan işlemler varsayılan olarak kapalıdır. Çalıştırmadan önce ilgili uygulamaları kapatın.',
    advancedSectionBadge: 'Varsayılan kapalı',
    runningAppsWarn: (apps) => `Açık uygulama: ${apps.join(', ')} (kilitli dosyalar atlanabilir)`,
    shreddedWord: 'parçalandı',
    vacuumedWord: 'SQLite sıkıştırıldı',
    truncatedWord: 'sıfırlandı',
    registryWord: 'kayıt defteri',
    confirmCleanDesc: (count, size, mode) => (
      <>
        Toplam <strong>{count}</strong> öğe (<strong>{size}</strong>){' '}
        {mode === 'shred'
          ? 'üzerine rastgele veri yazılarak güvenli biçimde parçalanacak. Bu işlem geri alınamaz.'
          : mode === 'permanent'
            ? 'kalıcı olarak silinecek. Bu işlem geri alınamaz.'
            : 'Windows Geri Dönüşüm Kutusuna taşınacak (SQLite/Kayıt Defteri kuralları yerinde uygulanır).'}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        Seçili <strong>{count}</strong> eski <code>node_modules</code> klasörü (
        <strong>{size}</strong>){' '}
        {permanent
          ? 'kalıcı olarak silinecek. Bu işlem geri alınamaz.'
          : 'Geri Dönüşüm Kutusuna taşınacak.'}
      </>
    ),
  },
  en: {
    scanFailed: 'Junk scan failed.',
    cleanupFailed: 'Cleanup failed.',
    includeRecentTempLabel: 'Include recent temp files (< 1 hour)',
    includeRecentTempHint:
      'Active installers or updates may rely on very recent temporary files.',
    tempTrashNotice:
      'Moving temporary files to the Recycle Bin only frees disk space once the Recycle Bin is emptied.',
    switchToPermanentBtn: 'Switch to Permanent Delete',
    selectFolderToast: 'Select at least one folder to scan.',
    diskAnalysisFailed: 'Disk analysis failed.',
    movedToTrashToast: (count, size) => `Moved ${count} file(s) (${size}) to Recycle Bin.`,
    pickProjectFolderToast: 'Pick a projects folder first.',
    nmScanFailed: 'node_modules scan failed.',
    nmCleanedToast: (count, size) => `Cleaned ${count} node_modules folder(s) (${size} freed).`,
    hideFiles: 'Hide files',
    showFiles: 'Show files',
    accessNote: () => 'Some system files may require administrator privileges.',
    showingSamples: (shown, total) => `Showing ${shown} of ${total} item(s)`,
    recycleBinWholeNote: ' · Recycle Bin is emptied as a whole',
    selectAll: 'Select all',
    clearSelection: 'Clear selection',
    colName: 'Name',
    colLocation: 'Location',
    colModified: 'Modified',
    colSize: 'Size',
    cleanupStopped: 'Cleanup stopped',
    cleanupCompleted: 'Cleanup completed',
    reclaimedWord: 'reclaimed',
    deletedWord: 'deleted',
    skippedWord: 'skipped',
    unableToDeleteWord: 'unable to delete',
    dismissResultAria: 'Dismiss result',
    foundAndSelected: 'Found & Selected',
    foundWord: 'found',
    selectedItemsSummary: (selected, total) => `selected (${selected} of ${total} items)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} deleted · ${skipped} skipped · ${failed} unable to delete`,
    selectedCategoriesLabel: 'Selected categories:',
    modeShredBtn: 'Shred',
    modalShredTitle: 'Secure Shred Confirmation',
    modalShredConfirm: 'Shred Permanently',
    shredSsdWarning:
      'SSD / NVMe notice: Overwriting does not guarantee physical erasure on SSDs or NVMe drives due to wear-leveling and TRIM. Use full-disk encryption (BitLocker) for sensitive data.',
    advancedSectionTitle: 'Advanced (Database Operations)',
    advancedSectionDesc:
      'Operations that modify application databases are off by default. Close related apps before running.',
    advancedSectionBadge: 'Off by default',
    runningAppsWarn: (apps) => `Running: ${apps.join(', ')} (locked files may be skipped)`,
    shreddedWord: 'shredded',
    vacuumedWord: 'SQLite vacuumed',
    truncatedWord: 'truncated',
    registryWord: 'registry',
    confirmCleanDesc: (count, size, mode) => (
      <>
        <strong>{count}</strong> items totaling <strong>{size}</strong> will be{' '}
        {mode === 'shred'
          ? 'overwritten with random bytes and permanently shredded. This cannot be undone.'
          : mode === 'permanent'
            ? 'permanently deleted. This cannot be undone.'
            : 'moved to the Windows Recycle Bin (SQLite/Registry rules apply in place).'}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        <strong>{count}</strong> stale <code>node_modules</code> folder(s) (<strong>{size}</strong>
        ) will be{' '}
        {permanent
          ? 'permanently deleted. This cannot be undone.'
          : 'moved to the Windows Recycle Bin.'}
      </>
    ),
  },
  de: {
    scanFailed: 'Bereinigungsscan fehlgeschlagen.',
    cleanupFailed: 'Bereinigung fehlgeschlagen.',
    includeRecentTempLabel: 'Aktuelle temporäre Dateien einbeziehen (< 1 Stunde)',
    includeRecentTempHint:
      'Aktive Installationsprogramme oder Updates nutzen möglicherweise sehr neue temporäre Dateien.',
    tempTrashNotice:
      'Das Verschieben temporärer Dateien in den Papierkorb gibt erst Speicherplatz frei, wenn der Papierkorb geleert wird.',
    switchToPermanentBtn: 'Zu Dauerhaft löschen wechseln',
    selectFolderToast: 'Wählen Sie mindestens einen Ordner zum Scannen aus.',
    diskAnalysisFailed: 'Festplattenanalyse fehlgeschlagen.',
    movedToTrashToast: (count, size) =>
      `${count} Datei(en) (${size}) in den Papierkorb verschoben.`,
    pickProjectFolderToast: 'Wählen Sie zuerst einen Projektordner aus.',
    nmScanFailed: 'node_modules-Scan fehlgeschlagen.',
    nmCleanedToast: (count, size) =>
      `${count} node_modules-Ordner bereinigt (${size} freigegeben).`,
    hideFiles: 'Dateien ausblenden',
    showFiles: 'Dateien anzeigen',
    accessNote: () =>
      'Für einige Systemdateien sind möglicherweise Administratorrechte erforderlich.',
    showingSamples: (shown, total) => `${shown} von ${total} Einträgen angezeigt`,
    recycleBinWholeNote: ' · Der Papierkorb wird vollständig geleert',
    selectAll: 'Alle auswählen',
    clearSelection: 'Auswahl aufheben',
    colName: 'Dateiname',
    colLocation: 'Speicherort',
    colModified: 'Geändert',
    colSize: 'Größe',
    cleanupStopped: 'Bereinigung gestoppt',
    cleanupCompleted: 'Bereinigung abgeschlossen',
    reclaimedWord: 'freigegeben',
    deletedWord: 'gelöscht',
    skippedWord: 'übersprungen',
    unableToDeleteWord: 'nicht löschbar',
    dismissResultAria: 'Ergebnis ausblenden',
    foundAndSelected: 'Gefunden & Ausgewählt',
    foundWord: 'gefunden',
    selectedItemsSummary: (selected, total) => `ausgewählt (${selected} von ${total} Einträgen)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} gelöscht · ${skipped} übersprungen · ${failed} nicht löschbar`,
    selectedCategoriesLabel: 'Ausgewählte Kategorien:',
    modeShredBtn: 'Schreddern',
    modalShredTitle: 'Sicher schreddern bestätigen',
    modalShredConfirm: 'Dauerhaft schreddern',
    shredSsdWarning:
      'SSD-/NVMe-Hinweis: Überschreiben garantiert auf SSDs/NVMe wegen Wear-Leveling und TRIM keine physische Löschung. Für sensible Daten wird Vollverschlüsselung (BitLocker) empfohlen.',
    advancedSectionTitle: 'Erweitert (Datenbank-Aktionen)',
    advancedSectionDesc:
      'Vorgänge, die Anwendungsdatenbanken bearbeiten, sind standardmäßig deaktiviert. Schließen Sie betroffene Apps vorher.',
    advancedSectionBadge: 'Standardmäßig aus',
    runningAppsWarn: (apps) => `Aktiv: ${apps.join(', ')} (gesperrte Dateien werden ggf. übersprungen)`,
    shreddedWord: 'geschreddert',
    vacuumedWord: 'SQLite komprimiert',
    truncatedWord: 'geleert',
    registryWord: 'Registry',
    confirmCleanDesc: (count, size, mode) => (
      <>
        <strong>{count}</strong> Einträge mit insgesamt <strong>{size}</strong> werden{' '}
        {mode === 'shred'
          ? 'mit Zufallsdaten überschrieben und unwiderruflich geschreddert.'
          : mode === 'permanent'
            ? 'dauerhaft gelöscht. Dies kann nicht rückgängig gemacht werden.'
            : 'in den Windows-Papierkorb verschoben (SQLite/Registry direkt ausgeführt).'}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        <strong>{count}</strong> veraltete <code>node_modules</code>-Ordner (
        <strong>{size}</strong>) werden{' '}
        {permanent
          ? 'dauerhaft gelöscht. Dies kann nicht rückgängig gemacht werden.'
          : 'in den Windows-Papierkorb verschoben.'}
      </>
    ),
  },
  es: {
    scanFailed: 'Error en el análisis de limpieza.',
    cleanupFailed: 'Error durante la limpieza.',
    includeRecentTempLabel: 'Incluir archivos temporales recientes (< 1 hora)',
    includeRecentTempHint:
      'Los instaladores o actualizaciones activos pueden depender de archivos temporales creados recientemente.',
    tempTrashNotice:
      'Mover archivos temporales a la Papelera de reciclaje solo libera espacio en disco cuando se vacía la Papelera.',
    switchToPermanentBtn: 'Cambiar a Eliminación permanente',
    selectFolderToast: 'Selecciona al menos una carpeta para escanear.',
    diskAnalysisFailed: 'Error en el análisis de disco.',
    movedToTrashToast: (count, size) =>
      `Se movieron ${count} archivo(s) (${size}) a la Papelera de reciclaje.`,
    pickProjectFolderToast: 'Primero selecciona una carpeta de proyectos.',
    nmScanFailed: 'Error al escanear node_modules.',
    nmCleanedToast: (count, size) =>
      `Se limpiaron ${count} carpeta(s) node_modules (${size} liberados).`,
    hideFiles: 'Ocultar archivos',
    showFiles: 'Mostrar archivos',
    accessNote: () => 'Algunos archivos del sistema pueden requerir permisos de administrador.',
    showingSamples: (shown, total) => `Mostrando ${shown} de ${total} elemento(s)`,
    recycleBinWholeNote: ' · La Papelera de reciclaje se vacía por completo',
    selectAll: 'Seleccionar todo',
    clearSelection: 'Limpiar selección',
    colName: 'Nombre',
    colLocation: 'Ubicación',
    colModified: 'Modificado',
    colSize: 'Tamaño',
    cleanupStopped: 'Limpieza detenida',
    cleanupCompleted: 'Limpieza completada',
    reclaimedWord: 'liberados',
    deletedWord: 'eliminados',
    skippedWord: 'omitidos',
    unableToDeleteWord: 'no se pudieron eliminar',
    dismissResultAria: 'Cerrar resultado',
    foundAndSelected: 'Encontrado y seleccionado',
    foundWord: 'encontrados',
    selectedItemsSummary: (selected, total) =>
      `seleccionados (${selected} de ${total} elementos)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} eliminados · ${skipped} omitidos · ${failed} no eliminados`,
    selectedCategoriesLabel: 'Categorías seleccionadas:',
    modeShredBtn: 'Triturar',
    modalShredTitle: 'Confirmar triturado seguro',
    modalShredConfirm: 'Triturar permanentemente',
    shredSsdWarning:
      'Aviso SSD / NVMe: Sobrescribir no garantiza el borrado físico en discos SSD/NVMe por el wear-leveling y TRIM. Usa cifrado de disco completo (BitLocker) para datos sensibles.',
    advancedSectionTitle: 'Avanzado (Bases de datos)',
    advancedSectionDesc:
      'Las operaciones que modifican bases de datos de aplicaciones están desactivadas por defecto. Cierra las apps antes de ejecutarlas.',
    advancedSectionBadge: 'Desactivado por defecto',
    runningAppsWarn: (apps) => `En ejecución: ${apps.join(', ')} (archivos bloqueados se omitirán)`,
    shreddedWord: 'triturados',
    vacuumedWord: 'SQLite compactadas',
    truncatedWord: 'truncados',
    registryWord: 'registro',
    confirmCleanDesc: (count, size, mode) => (
      <>
        Se{' '}
        {mode === 'shred'
          ? 'sobrescribirán con datos aleatorios y triturarán permanentemente'
          : mode === 'permanent'
            ? 'eliminarán permanentemente'
            : 'moverán a la Papelera de reciclaje de Windows'}{' '}
        <strong>{count}</strong> elementos (<strong>{size}</strong>).
        {mode !== 'trash' ? ' Esta acción no se puede deshacer.' : ''}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        Se{' '}
        {permanent
          ? 'eliminarán permanentemente'
          : 'moverán a la Papelera de reciclaje de Windows'}{' '}
        <strong>{count}</strong> carpeta(s) <code>node_modules</code> inactiva(s) (
        <strong>{size}</strong>).
        {permanent ? ' Esta acción no se puede deshacer.' : ''}
      </>
    ),
  },
  fr: {
    scanFailed: 'Échec de l’analyse de nettoyage.',
    cleanupFailed: 'Échec du nettoyage.',
    includeRecentTempLabel: 'Inclure les fichiers temporaires récents (< 1 heure)',
    includeRecentTempHint:
      'Les programmes d’installation ou mises à jour actifs peuvent utiliser des fichiers temporaires très récents.',
    tempTrashNotice:
      'Déplacer les fichiers temporaires vers la Corbeille ne libère l’espace disque qu’une fois la Corbeille vidée.',
    switchToPermanentBtn: 'Passer à Suppression définitive',
    selectFolderToast: 'Sélectionnez au moins un dossier à analyser.',
    diskAnalysisFailed: 'Échec de l’analyse du disque.',
    movedToTrashToast: (count, size) =>
      `${count} fichier(s) (${size}) déplacé(s) vers la Corbeille.`,
    pickProjectFolderToast: 'Sélectionnez d’abord un dossier de projets.',
    nmScanFailed: 'Échec de l’analyse de node_modules.',
    nmCleanedToast: (count, size) =>
      `${count} dossier(s) node_modules nettoyé(s) (${size} libérés).`,
    hideFiles: 'Masquer les fichiers',
    showFiles: 'Afficher les fichiers',
    accessNote: () =>
      'Certains fichiers système peuvent nécessiter des droits d’administrateur.',
    showingSamples: (shown, total) => `Affichage de ${shown} sur ${total} élément(s)`,
    recycleBinWholeNote: ' · La Corbeille est vidée intégralement',
    selectAll: 'Tout sélectionner',
    clearSelection: 'Effacer la sélection',
    colName: 'Nom',
    colLocation: 'Emplacement',
    colModified: 'Modifié',
    colSize: 'Taille',
    cleanupStopped: 'Nettoyage arrêté',
    cleanupCompleted: 'Nettoyage terminé',
    reclaimedWord: 'libérés',
    deletedWord: 'supprimés',
    skippedWord: 'ignorés',
    unableToDeleteWord: 'impossible à supprimer',
    dismissResultAria: 'Fermer le résultat',
    foundAndSelected: 'Trouvé et sélectionné',
    foundWord: 'trouvés',
    selectedItemsSummary: (selected, total) =>
      `sélectionnés (${selected} sur ${total} éléments)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} supprimés · ${skipped} ignorés · ${failed} non supprimés`,
    selectedCategoriesLabel: 'Catégories sélectionnées :',
    modeShredBtn: 'Broyer',
    modalShredTitle: 'Confirmer le broyage sécurisé',
    modalShredConfirm: 'Broyer définitivement',
    shredSsdWarning:
      'Avertissement SSD / NVMe : L’écrasement ne garantit pas l’effacement physique sur SSD/NVMe en raison du wear-leveling et de TRIM. Utilisez le chiffrement intégral (BitLocker) pour les données sensibles.',
    advancedSectionTitle: 'Avancé (Bases de données)',
    advancedSectionDesc:
      'Les opérations modifiant les bases de données d’applications sont désactivées par défaut. Fermez les applications concernées avant exécution.',
    advancedSectionBadge: 'Désactivé par défaut',
    runningAppsWarn: (apps) => `En cours : ${apps.join(', ')} (fichiers verrouillés ignorés)`,
    shreddedWord: 'broyés',
    vacuumedWord: 'SQLite compactées',
    truncatedWord: 'tronqués',
    registryWord: 'registre',
    confirmCleanDesc: (count, size, mode) => (
      <>
        <strong>{count}</strong> éléments totalisant <strong>{size}</strong> seront{' '}
        {mode === 'shred'
          ? 'écrasés par des données aléatoires puis broyés définitivement. Action irréversible.'
          : mode === 'permanent'
            ? 'supprimés définitivement. Cette action est irréversible.'
            : 'déplacés vers la Corbeille Windows.'}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        <strong>{count}</strong> dossier(s) <code>node_modules</code> inactif(s) (
        <strong>{size}</strong>) seront{' '}
        {permanent
          ? 'supprimés définitivement. Cette action est irréversible.'
          : 'déplacés vers la Corbeille Windows.'}
      </>
    ),
  },
  pt: {
    scanFailed: 'Falha na verificação de limpeza.',
    cleanupFailed: 'Falha durante a limpeza.',
    includeRecentTempLabel: 'Incluir arquivos temporários recentes (< 1 hora)',
    includeRecentTempHint:
      'Instaladores ou atualizações em andamento podem depender de arquivos temporários muito recentes.',
    tempTrashNotice:
      'Mover arquivos temporários para a Lixeira só libera espaço em disco depois que a Lixeira for esvaziada.',
    switchToPermanentBtn: 'Mudar para Exclusão permanente',
    selectFolderToast: 'Selecione pelo menos uma pasta para analisar.',
    diskAnalysisFailed: 'Falha na análise de disco.',
    movedToTrashToast: (count, size) =>
      `${count} arquivo(s) (${size}) movido(s) para a Lixeira.`,
    pickProjectFolderToast: 'Escolha uma pasta de projetos primeiro.',
    nmScanFailed: 'Falha na análise de node_modules.',
    nmCleanedToast: (count, size) =>
      `${count} pasta(s) node_modules limpa(s) (${size} liberados).`,
    hideFiles: 'Ocultar arquivos',
    showFiles: 'Mostrar arquivos',
    accessNote: () =>
      'Alguns arquivos do sistema podem exigir privilégios de administrador.',
    showingSamples: (shown, total) => `Mostrando ${shown} de ${total} item(ns)`,
    recycleBinWholeNote: ' · A Lixeira é esvaziada por completo',
    selectAll: 'Selecionar tudo',
    clearSelection: 'Limpar seleção',
    colName: 'Nome',
    colLocation: 'Local',
    colModified: 'Modificado',
    colSize: 'Tamanho',
    cleanupStopped: 'Limpeza interrompida',
    cleanupCompleted: 'Limpeza concluída',
    reclaimedWord: 'liberados',
    deletedWord: 'excluídos',
    skippedWord: 'ignorados',
    unableToDeleteWord: 'não excluídos',
    dismissResultAria: 'Fechar resultado',
    foundAndSelected: 'Encontrado e selecionado',
    foundWord: 'encontrados',
    selectedItemsSummary: (selected, total) => `selecionados (${selected} de ${total} itens)`,
    lastCleanStats: (deleted, skipped, failed) =>
      `${deleted} excluídos · ${skipped} ignorados · ${failed} não excluídos`,
    selectedCategoriesLabel: 'Categorias selecionadas:',
    modeShredBtn: 'Triturar',
    modalShredTitle: 'Confirmar trituração segura',
    modalShredConfirm: 'Triturar permanentemente',
    shredSsdWarning:
      'Aviso SSD / NVMe: A sobrescrita não garante apagamento físico em SSDs/NVMe devido ao wear-leveling e TRIM. Use criptografia de disco completo (BitLocker) para dados sensíveis.',
    advancedSectionTitle: 'Avançado (Bancos de dados)',
    advancedSectionDesc:
      'Operações que modificam bancos de dados de aplicativos ficam desativadas por padrão. Feche os aplicativos antes de executar.',
    advancedSectionBadge: 'Desativado por padrão',
    runningAppsWarn: (apps) => `Em execução: ${apps.join(', ')} (arquivos em uso serão ignorados)`,
    shreddedWord: 'triturados',
    vacuumedWord: 'SQLite compactados',
    truncatedWord: 'truncados',
    registryWord: 'registro',
    confirmCleanDesc: (count, size, mode) => (
      <>
        <strong>{count}</strong> itens totalizando <strong>{size}</strong> serão{' '}
        {mode === 'shred'
          ? 'sobrescritos com bytes aleatórios e triturados permanentemente. Esta ação não pode ser desfeita.'
          : mode === 'permanent'
            ? 'excluídos permanentemente. Esta ação não pode ser desfeita.'
            : 'movidos para a Lixeira do Windows.'}
      </>
    ),
    confirmNmDesc: (count, size, permanent) => (
      <>
        <strong>{count}</strong> pasta(s) <code>node_modules</code> inativa(s) (
        <strong>{size}</strong>) serão{' '}
        {permanent
          ? 'excluídas permanentemente. Esta ação não pode ser desfeita.'
          : 'movidas para a Lixeira do Windows.'}
      </>
    ),
  },
};

interface CleanerViewProps {
  scanResult: JunkScanResult | null;
  defaultMode: 'trash' | 'permanent';
  loading: boolean;
  telemetry: SystemTelemetry | null;
  onScan: () => Promise<void>;
  onCleaned: (res: JunkCleanResult) => void;
  onError: (msg: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type CleanerTab = 'system' | 'disk' | 'dev-gamer';

function getParentDir(fullPath: string): string {
  const idx = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'));
  if (idx <= 0) return fullPath;
  return fullPath.slice(0, idx);
}

function formatShortDate(iso: string, lang: AppLanguage): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString(getLocaleTag(lang), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function CleanerView({
  scanResult,
  defaultMode,
  loading,
  telemetry,
  onScan,
  onCleaned,
  onError,
  onToast,
}: CleanerViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const locale = getLocaleTag(lang);
  const catText = JUNK_CATEGORY_I18N[lang];

  const [activeSubTab, setActiveSubTab] = useState<CleanerTab>('system');
  const [includeRecentTemp, setIncludeRecentTemp] = useState(false);
  const [localScanResult, setLocalScanResult] = useState<JunkScanResult | null>(null);
  const [localScanning, setLocalScanning] = useState(false);
  const scanReqIdRef = useRef(0);
  const [selectedIds, setSelectedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [excludedPaths, setExcludedPaths] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Respect safe defaultMode preference (never pre-select shred)
  const [mode, setMode] = useState<JunkCleanMode>(defaultMode === 'permanent' ? 'permanent' : 'trash');
  const [cleaning, setCleaning] = useState(false);

  const activeScanResult = localScanResult ?? scanResult;
  const isScanning = loading || localScanning;

  useEffect(() => {
    setLocalScanResult(null);
  }, [scanResult]);

  useEffect(() => {
    setMode(defaultMode === 'permanent' ? 'permanent' : 'trash');
  }, [defaultMode]);

  const runScanWithOptions = async (recentTemp: boolean) => {
    const reqId = ++scanReqIdRef.current;
    setLocalScanning(true);
    try {
      const res = await window.kapsul.junk.scan({ includeRecentTemp: recentTemp });
      if (reqId !== scanReqIdRef.current) return;
      setLocalScanResult(res);
    } catch (err) {
      if (reqId !== scanReqIdRef.current) return;
      onError(err instanceof Error ? err.message : ui.scanFailed);
    } finally {
      if (reqId === scanReqIdRef.current) {
        setLocalScanning(false);
      }
    }
  };

  const handleToggleIncludeRecentTemp = (checked: boolean) => {
    setIncludeRecentTemp(checked);
    void runScanWithOptions(checked);
  };

  const handleRescan = async () => {
    if (includeRecentTemp) {
      await runScanWithOptions(true);
    } else {
      await onScan();
    }
  };
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<JunkCleanProgress | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<JunkCleanResult | null>(null);
  const [showResultBanner, setShowResultBanner] = useState(false);

  // Duplicate & Large File Analyzer State
  const [diskRoots, setDiskRoots] = useState<string[]>([]);
  const [minDupMb, setMinDupMb] = useState<number>(1);
  const [minLargeMb, setMinLargeMb] = useState<number>(50);
  const [diskLoading, setDiskLoading] = useState(false);
  const [diskResult, setDiskResult] = useState<DiskAnalysisResult | null>(null);
  const [selectedDiskFiles, setSelectedDiskFiles] = useState<Set<string>>(new Set());
  const [diskCleaning, setDiskCleaning] = useState(false);
  const [diskConfirmOpen, setDiskConfirmOpen] = useState(false);

  // Stale node_modules Hunter State
  const [nmRootPath, setNmRootPath] = useState<string>('');
  const [nmMinDays, setNmMinDays] = useState<number>(30);
  const [nmLoading, setNmLoading] = useState(false);
  const [nmResult, setNmResult] = useState<StaleNodeModulesScanResult | null>(null);
  const [selectedNmPaths, setSelectedNmPaths] = useState<Set<string>>(new Set());
  const [nmCleaning, setNmCleaning] = useState(false);
  const [nmConfirmOpen, setNmConfirmOpen] = useState(false);

  useEffect(() => {
    if (!telemetry?.quickPaths || diskRoots.length > 0) return;
    const initial = [telemetry.quickPaths.downloads, telemetry.quickPaths.documents].filter(Boolean);
    if (initial.length > 0) setDiskRoots(initial);
  }, [telemetry, diskRoots.length]);

  useEffect(() => {
    const unsub = window.kapsul.junk.onProgress((p) => {
      setProgress(p);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!activeScanResult) return;
    const defaults = new Set<JunkCategoryId>();
    for (const c of activeScanResult.categories) {
      if (c.defaultSelected && c.fileCount > 0) {
        defaults.add(c.id);
      }
    }
    setSelectedIds(defaults);
    setExcludedPaths(new Set());
  }, [activeScanResult]);

  const toggleSelect = (cat: JunkScanResult['categories'][number]) => {
    const next = new Set(selectedIds);
    if (next.has(cat.id)) {
      next.delete(cat.id);
    } else {
      next.add(cat.id);
      // Re-selecting a category clears any individual exclusions inside it
      if (cat.sampleFiles.length > 0) {
        setExcludedPaths((prev) => {
          const updated = new Set(prev);
          for (const f of cat.sampleFiles) updated.delete(f.path);
          return updated;
        });
      }
    }
    setSelectedIds(next);
  };

  const toggleIndividualFile = (
    cat: JunkScanResult['categories'][number],
    filePath: string
  ) => {
    if (cat.id === 'recycle-bin') return;
    const isCatSelected = selectedIds.has(cat.id);
    if (!isCatSelected) {
      // Selecting a single file inside an unselected category activates the category and excludes other shown samples
      setSelectedIds((prev) => new Set(prev).add(cat.id));
      setExcludedPaths((prev) => {
        const next = new Set(prev);
        for (const f of cat.sampleFiles) {
          if (f.path !== filePath) next.add(f.path);
          else next.delete(f.path);
        }
        return next;
      });
      return;
    }

    setExcludedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const toggleExpand = (id: JunkCategoryId) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  const categories = activeScanResult?.categories ?? [];
  const standardCategories = useMemo(
    () => categories.filter((c) => !c.group || c.group === 'standard'),
    [categories]
  );
  const advancedCategories = useMemo(
    () => categories.filter((c) => c.group === 'advanced'),
    [categories]
  );
  const specialistCategories = useMemo(
    () => categories.filter((c) => c.group === 'developer' || c.group === 'gamer'),
    [categories]
  );

  const visibleJunkCategories =
    activeSubTab === 'dev-gamer'
      ? specialistCategories
      : [...standardCategories, ...advancedCategories];

  const categoryEffectiveStats = (cat: JunkScanResult['categories'][number]) => {
    if (!selectedIds.has(cat.id)) {
      return { selectedCount: 0, selectedBytes: 0, excludedCount: 0 };
    }
    if (cat.id === 'recycle-bin') {
      return { selectedCount: cat.fileCount, selectedBytes: cat.totalSizeBytes, excludedCount: 0 };
    }
    let exclCount = 0;
    let exclBytes = 0;
    for (const f of cat.sampleFiles) {
      if (excludedPaths.has(f.path)) {
        exclCount++;
        exclBytes += f.sizeBytes;
      }
    }
    return {
      selectedCount: Math.max(0, cat.fileCount - exclCount),
      selectedBytes: Math.max(0, cat.totalSizeBytes - exclBytes),
      excludedCount: exclCount,
    };
  };

  const activeSelectedCategories = visibleJunkCategories.filter((c) => {
    const st = categoryEffectiveStats(c);
    return selectedIds.has(c.id) && st.selectedCount > 0;
  });

  const selectedSizeBytes = activeSelectedCategories.reduce(
    (sum, c) => sum + categoryEffectiveStats(c).selectedBytes,
    0
  );
  const selectedFileCount = activeSelectedCategories.reduce(
    (sum, c) => sum + categoryEffectiveStats(c).selectedCount,
    0
  );

  const standardTotalBytes = standardCategories.reduce((s, c) => s + c.totalSizeBytes, 0);
  const standardTotalFiles = standardCategories.reduce((s, c) => s + c.fileCount, 0);
  const specialistTotalBytes = specialistCategories.reduce((sum, c) => sum + c.totalSizeBytes, 0);
  const hasSelectedTempBytes = standardCategories.some(
    (c) =>
      (c.id === 'user-temp' || c.id === 'windows-temp') &&
      selectedIds.has(c.id) &&
      categoryEffectiveStats(c).selectedBytes > 0
  );

  const handleClean = async () => {
    const targetIds = activeSelectedCategories.map((c) => c.id);
    if (targetIds.length === 0) return;
    setConfirmOpen(false);
    setCleaning(true);
    setCancelling(false);
    setProgress({
      activeCategoryId: targetIds[0],
      processedFiles: 0,
      totalFiles: selectedFileCount,
      percent: 0,
      cleanedFiles: 0,
      skippedFiles: 0,
      freedBytes: 0,
      currentFile: '',
      elapsedMs: 0,
      rateFilesPerSec: 0,
    });
    try {
      const res = await window.kapsul.junk.clean({
        categoryIds: targetIds,
        mode,
        excludedPaths: excludedPaths.size > 0 ? Array.from(excludedPaths) : undefined,
      });
      setLastResult(res);
      setShowResultBanner(true);
      onCleaned(res);
      await handleRescan();
    } catch (err) {
      onError(err instanceof Error ? err.message : ui.cleanupFailed);
    } finally {
      setCleaning(false);
      setCancelling(false);
      setProgress(null);
    }
  };

  const handleCancelClean = async () => {
    setCancelling(true);
    await window.kapsul.junk.cancel();
  };

  // Duplicate & Large Files handlers
  const toggleDiskRoot = (dir: string) => {
    setDiskRoots((prev) =>
      prev.includes(dir) ? prev.filter((p) => p !== dir) : [...prev, dir]
    );
  };

  const handleAddCustomDiskRoot = async () => {
    const picked = await window.kapsul.folder.pick();
    if (!picked) return;
    setDiskRoots((prev) => (prev.includes(picked) ? prev : [...prev, picked]));
  };

  const handleAnalyzeDisk = async () => {
    if (diskRoots.length === 0) {
      onToast(ui.selectFolderToast, true);
      return;
    }
    setDiskLoading(true);
    setSelectedDiskFiles(new Set());
    try {
      const res = await window.kapsul.disk.analyze({
        roots: diskRoots,
        minDuplicateBytes: Math.round(minDupMb * 1024 * 1024),
        minLargeFileBytes: Math.round(minLargeMb * 1024 * 1024),
      });
      setDiskResult(res);
      const autoCopies = new Set<string>();
      for (const grp of res.duplicateGroups) {
        for (const f of grp.files) {
          if (!f.isOriginal) autoCopies.add(f.path);
        }
      }
      setSelectedDiskFiles(autoCopies);
    } catch (err) {
      onError(err instanceof Error ? err.message : ui.diskAnalysisFailed);
    } finally {
      setDiskLoading(false);
    }
  };

  const handleTrashSelectedDiskFiles = async () => {
    if (selectedDiskFiles.size === 0) return;
    setDiskConfirmOpen(false);
    setDiskCleaning(true);
    const diskMode: 'trash' | 'permanent' = mode === 'trash' ? 'trash' : 'permanent';
    try {
      const res = await window.kapsul.disk.trashFiles(Array.from(selectedDiskFiles), diskMode);
      onToast(
        diskMode === 'permanent'
          ? `${res.cleanedCount} ${ui.deletedWord} (${formatBytes(res.freedBytes)})`
          : ui.movedToTrashToast(res.cleanedCount, formatBytes(res.freedBytes)),
        res.cleanedCount === 0 && res.failedCount > 0
      );
      await handleAnalyzeDisk();
    } catch (err) {
      onError(err instanceof Error ? err.message : ui.cleanupFailed);
    } finally {
      setDiskCleaning(false);
    }
  };

  const selectedDiskBytes = useMemo(() => {
    if (!diskResult || selectedDiskFiles.size === 0) return 0;
    const sizeLookup = new Map<string, number>();
    for (const grp of diskResult.duplicateGroups) {
      for (const f of grp.files) sizeLookup.set(f.path, f.sizeBytes);
    }
    for (const lf of diskResult.largeFiles) sizeLookup.set(lf.path, lf.sizeBytes);
    let total = 0;
    for (const p of selectedDiskFiles) total += sizeLookup.get(p) ?? 0;
    return total;
  }, [diskResult, selectedDiskFiles]);

  // Stale node_modules handlers
  const handlePickNmFolder = async () => {
    const picked = await window.kapsul.folder.pick();
    if (picked) {
      setNmRootPath(picked);
      setNmResult(null);
      setSelectedNmPaths(new Set());
    }
  };

  const handleScanNodeModules = async () => {
    if (!nmRootPath) {
      onToast(ui.pickProjectFolderToast, true);
      return;
    }
    setNmLoading(true);
    try {
      const res = await window.kapsul.disk.scanNodeModules({
        rootPath: nmRootPath,
        minDays: nmMinDays,
      });
      setNmResult(res);
      setSelectedNmPaths(new Set(res.entries.map((e) => e.path)));
    } catch (err) {
      onError(err instanceof Error ? err.message : ui.nmScanFailed);
    } finally {
      setNmLoading(false);
    }
  };

  const handleCleanNodeModules = async () => {
    if (selectedNmPaths.size === 0) return;
    setNmConfirmOpen(false);
    setNmCleaning(true);
    try {
      const res = await window.kapsul.disk.cleanNodeModules({
        paths: Array.from(selectedNmPaths),
        mode: mode === 'trash' ? 'trash' : 'permanent',
      });
      onToast(
        ui.nmCleanedToast(res.cleanedCount, formatBytes(res.freedBytes)),
        res.cleanedCount === 0 && res.failedCount > 0
      );
      await handleScanNodeModules();
    } finally {
      setNmCleaning(false);
    }
  };

  const selectedNmBytes = useMemo(() => {
    if (!nmResult) return 0;
    return nmResult.entries
      .filter((e) => selectedNmPaths.has(e.path))
      .reduce((sum, e) => sum + e.sizeBytes, 0);
  }, [nmResult, selectedNmPaths]);

  const renderCategoryCard = (cat: JunkScanResult['categories'][number]) => {
    const isSelected = selectedIds.has(cat.id);
    const isExpanded = expandedIds.has(cat.id);
    const hasFiles = cat.fileCount > 0;
    const stats = categoryEffectiveStats(cat);
    const localized = catText[cat.id] ?? {
      title: cat.title,
      description: cat.description,
      badge: cat.risk === 'review' ? t('riskReview') : t('riskSafe'),
      badgeTone: cat.risk === 'review' ? 'review' : 'info',
    };
    const isRecycleBin = cat.id === 'recycle-bin';

    return (
      <div key={cat.id} className={`junk-card ${isSelected && stats.selectedCount > 0 ? 'selected' : ''}`}>
        <div className="junk-card-main">
          <input
            type="checkbox"
            checked={isSelected && stats.selectedCount > 0}
            disabled={!hasFiles}
            onChange={() => toggleSelect(cat)}
            style={{ accentColor: 'var(--accent-primary)', width: 16, height: 16 }}
          />
          <button
            type="button"
            className="junk-expand-trigger"
            onClick={() => toggleExpand(cat.id)}
            disabled={cat.sampleFiles.length === 0}
            aria-expanded={isExpanded}
          >
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>{isExpanded ? ui.hideFiles : ui.showFiles}</span>
          </button>
          <div className="junk-info">
            <div className="junk-title-row">
              <span className="junk-title">{localized.title}</span>
              <span className={`risk-pill ${localized.badgeTone}`}>
                {localized.badge}
              </span>
              {cat.group === 'developer' && (
                <span className="risk-pill info">
                  <Code2 size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                  DEV
                </span>
              )}
              {cat.group === 'gamer' && (
                <span className="risk-pill info">
                  <Gamepad2 size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                  GAMER
                </span>
              )}
              {cat.engineCommands?.includes('sqlite-vacuum') && (
                <span className="risk-pill info">VACUUM</span>
              )}
              {cat.engineCommands?.includes('winreg-delete') && (
                <span className="risk-pill neutral">REG</span>
              )}
              {cat.engineCommands?.includes('truncate') && (
                <span className="risk-pill neutral">TRUNCATE</span>
              )}
            </div>
            <div className="junk-desc">{localized.description}</div>

            {cat.runningApps && cat.runningApps.length > 0 && (
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--status-warn-ink)', marginTop: 4 }}>
                {ui.runningAppsWarn(cat.runningApps)}
              </div>
            )}

            {cat.breakdown && cat.breakdown.length > 0 && (
              <div className="breakdown-chips">
                {cat.breakdown.map((b) => (
                  <span key={b.label} className="breakdown-chip">
                    <strong style={{ color: 'var(--ink-primary)' }}>{b.label}</strong>
                    <span>{formatBytes(b.sizeBytes)}</span>
                  </span>
                ))}
              </div>
            )}

            {cat.accessNote && (
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--status-warn-ink)', marginTop: 4 }}>
                {ui.accessNote(cat.accessNote)}
              </div>
            )}
          </div>
          <div className="junk-metrics">
            <div className="junk-size">
              {isSelected && stats.excludedCount > 0
                ? formatBytes(stats.selectedBytes)
                : formatBytes(cat.totalSizeBytes)}
            </div>
            <div className="junk-count">
              {isSelected && stats.excludedCount > 0
                ? `${stats.selectedCount.toLocaleString(locale)} / ${cat.fileCount.toLocaleString(locale)} ${t('itemsWord')}`
                : `${cat.fileCount.toLocaleString(locale)} ${t('itemsWord')}`}
            </div>
          </div>
        </div>

        {isExpanded && cat.sampleFiles.length > 0 && (
          <div className="junk-samples">
            <div className="junk-samples-head">
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {ui.showingSamples(cat.sampleFiles.length, cat.fileCount.toLocaleString(locale))}
                {isRecycleBin ? ui.recycleBinWholeNote : ''}
              </span>
              {!isRecycleBin && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="tour-skip-link"
                    onClick={() => {
                      setSelectedIds((prev) => new Set(prev).add(cat.id));
                      setExcludedPaths((prev) => {
                        const next = new Set(prev);
                        for (const f of cat.sampleFiles) next.delete(f.path);
                        return next;
                      });
                    }}
                  >
                    {ui.selectAll}
                  </button>
                  <button
                    type="button"
                    className="tour-skip-link"
                    onClick={() => {
                      setExcludedPaths((prev) => {
                        const next = new Set(prev);
                        for (const f of cat.sampleFiles) next.add(f.path);
                        return next;
                      });
                    }}
                  >
                    {ui.clearSelection}
                  </button>
                </div>
              )}
            </div>

            <div className="junk-file-table">
              <div className="junk-file-thead">
                <span />
                <span>{ui.colName}</span>
                <span>{ui.colLocation}</span>
                <span>{ui.colModified}</span>
                <span style={{ textAlign: 'right' }}>{ui.colSize}</span>
              </div>
              {cat.sampleFiles.map((file, idx) => {
                const fileChecked = isSelected && !excludedPaths.has(file.path);
                const parentDir = getParentDir(file.path);
                return (
                  <div className="junk-file-row" key={`${file.path}-${idx}`}>
                    <span>
                      {!isRecycleBin ? (
                        <input
                          type="checkbox"
                          checked={fileChecked}
                          onChange={() => toggleIndividualFile(cat, file.path)}
                          style={{ accentColor: 'var(--accent-primary)', width: 14, height: 14 }}
                        />
                      ) : (
                        <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>•</span>
                      )}
                    </span>
                    <span className="junk-file-name" title={file.detail ? `${file.name} (${file.detail})` : file.name}>
                      {file.name}
                      {file.detail && (
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginLeft: 6 }}>
                          {file.detail}
                        </span>
                      )}
                    </span>
                    <span className="junk-file-loc mono" title={file.path}>
                      {parentDir}
                    </span>
                    <span className="junk-file-date mono">
                      {formatShortDate(file.modifiedAt, lang)}
                    </span>
                    <span className="junk-file-size mono">
                      {file.isDirectory ? t('emptyFolderBadge') : formatBytes(file.sizeBytes)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ paddingBottom: 36 }}>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('cleanerHeading')}</h1>
          <p>{t('cleanerDesc')}</p>
        </div>
        <div className="page-actions">
          {activeSubTab !== 'disk' ? (
            <>
              <button className="btn" onClick={() => void handleRescan()} disabled={isScanning || cleaning}>
                <RefreshCw size={14} className={isScanning ? 'spin' : ''} />
                {isScanning ? t('scanning') : t('rescan')}
              </button>
              <button
                className={mode !== 'trash' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={cleaning || isScanning || selectedFileCount === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Trash2 size={14} />
                <span>
                  {cleaning
                    ? t('cleaningBtn')
                    : mode === 'shred'
                      ? ui.modalShredConfirm
                      : mode === 'permanent'
                        ? t('modalPermConfirm')
                        : t('cleanSelectedBtn')}
                </span>
                {!cleaning && selectedSizeBytes > 0 && (
                  <span className="btn-count">{formatBytes(selectedSizeBytes)}</span>
                )}
              </button>
            </>
          ) : (
            <>
              <button
                className="btn btn-soft"
                onClick={() => void handleAnalyzeDisk()}
                disabled={diskLoading || diskCleaning}
              >
                <RefreshCw size={14} className={diskLoading ? 'spin' : ''} />
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
              <button
                className={mode !== 'trash' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={diskLoading || diskCleaning || selectedDiskFiles.size === 0}
                onClick={() => {
                  if (mode !== 'trash') {
                    setDiskConfirmOpen(true);
                  } else {
                    void handleTrashSelectedDiskFiles();
                  }
                }}
              >
                <Trash2 size={14} />
                <span>{mode !== 'trash' ? t('modalPermConfirm') : t('diskTrashSelectedBtn')}</span>
                {selectedDiskBytes > 0 && (
                  <span className="btn-count">{formatBytes(selectedDiskBytes)}</span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Cleaner Mode Sub-Tabs */}
      <div className="cleaner-subtabs">
        <button
          className={`cleaner-subtab ${activeSubTab === 'system' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('system')}
        >
          <Sparkles size={15} />
          <span>{t('cleanerTabSystem')}</span>
          {activeScanResult && (
            <span className="nav-badge">{formatBytes(standardTotalBytes)}</span>
          )}
        </button>

        <button
          className={`cleaner-subtab ${activeSubTab === 'disk' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('disk')}
        >
          <Copy size={15} />
          <span>{t('cleanerTabDisk')}</span>
          {diskResult && diskResult.totalWastedBytes > 0 && (
            <span className="nav-badge">{formatBytes(diskResult.totalWastedBytes)}</span>
          )}
        </button>

        <button
          className={`cleaner-subtab ${activeSubTab === 'dev-gamer' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('dev-gamer')}
        >
          <Code2 size={15} />
          <span>{t('cleanerTabDevGamer')}</span>
          {specialistTotalBytes > 0 && (
            <span className="nav-badge">{formatBytes(specialistTotalBytes)}</span>
          )}
        </button>
      </div>

      {/* Complete Cleanup Result Report Banner */}
      {showResultBanner && lastResult && !cleaning && (
        <div className="cleaner-result-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <CheckCircle2 size={16} color="var(--status-safe)" />
            <strong style={{ fontSize: 13 }}>
              {lastResult.cancelled ? ui.cleanupStopped : ui.cleanupCompleted}
            </strong>
            <span className="summary-dot">·</span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--status-safe)', fontWeight: 700 }}>
              {formatBytes(lastResult.freedBytes)} {ui.reclaimedWord}
            </span>
            <span className="summary-dot">·</span>
            <span className="mono" style={{ fontSize: 12 }}>
              {lastResult.cleanedFiles.toLocaleString(locale)} {ui.deletedWord}
            </span>
            <span className="summary-dot">·</span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              {lastResult.skippedFiles.toLocaleString(locale)} {ui.skippedWord}
            </span>
            <span className="summary-dot">·</span>
            <span
              className="mono"
              style={{
                fontSize: 12,
                color: (lastResult.failedFiles ?? 0) > 0 ? 'var(--status-warn-ink)' : 'var(--ink-secondary)',
              }}
            >
              {(lastResult.failedFiles ?? 0).toLocaleString(locale)} {ui.unableToDeleteWord}
            </span>
            {(lastResult.shreddedFiles ?? 0) > 0 && (
              <>
                <span className="summary-dot">·</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {lastResult.shreddedFiles?.toLocaleString(locale)} {ui.shreddedWord}
                </span>
              </>
            )}
            {(lastResult.vacuumedDbs ?? 0) > 0 && (
              <>
                <span className="summary-dot">·</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {lastResult.vacuumedDbs?.toLocaleString(locale)} {ui.vacuumedWord}
                </span>
              </>
            )}
            {(lastResult.truncatedFiles ?? 0) > 0 && (
              <>
                <span className="summary-dot">·</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {lastResult.truncatedFiles?.toLocaleString(locale)} {ui.truncatedWord}
                </span>
              </>
            )}
            {(lastResult.registryCleaned ?? 0) > 0 && (
              <>
                <span className="summary-dot">·</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {lastResult.registryCleaned?.toLocaleString(locale)} {ui.registryWord}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowResultBanner(false)}
            aria-label={ui.dismissResultAria}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Live Cleanup Progress Deck */}
      {cleaning && progress && (
        <div className="panel" style={{ borderColor: 'var(--accent-primary-border)' }}>
          <div className="panel-head" style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <RefreshCw size={15} className="spin" color="var(--accent-primary)" />
              <h3>
                {t('cleanProgressTitle')} — {progress.percent}%
              </h3>
              <span className="nav-badge">{catText[progress.activeCategoryId]?.title}</span>
            </div>
            <button className="btn btn-sm btn-danger" disabled={cancelling} onClick={handleCancelClean}>
              <Square size={11} fill="currentColor" />
              {cancelling ? t('cancellingCleanBtn') : t('cancelCleanBtn')}
            </button>
          </div>

          <div className="meter-track" style={{ height: 10, marginBottom: 10 }}>
            <div
              className="meter-fill"
              style={{
                width: `${Math.max(2, progress.percent)}%`,
                transition: 'width 0.15s linear',
              }}
            />
          </div>

          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              fontSize: 11.5,
              color: 'var(--ink-secondary)',
            }}
          >
            <span>
              {progress.processedFiles.toLocaleString(locale)} / {progress.totalFiles.toLocaleString(locale)}{' '}
              {t('cleanProcessedLabel')} ·{' '}
              <strong style={{ color: 'var(--status-safe)' }}>
                {formatBytes(progress.freedBytes)} {t('cleanFreedSoFar')}
              </strong>
            </span>
            <span>
              {progress.rateFilesPerSec.toLocaleString(locale)} {t('cleanSpeedUnit')} ·{' '}
              {(progress.elapsedMs / 1000).toFixed(1)}s
            </span>
          </div>

          {progress.currentFile && (
            <div
              className="mono"
              style={{
                marginTop: 6,
                fontSize: 11,
                color: 'var(--ink-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {progress.currentFile}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 1: SYSTEM CLEANER ==================== */}
      {activeSubTab === 'system' && (
        <>
          {/* Simplified 2-Field Summary Bar (combined Found/Selected + honest Last Cleanup) */}
          <div className="cleaner-summary-bar">
            <div className="cleaner-summary-cell">
              <span className="cleaner-summary-label">{ui.foundAndSelected}</span>
              <div className="cleaner-summary-main">
                {activeScanResult ? (
                  <>
                    <strong className="mono">{formatBytes(standardTotalBytes)}</strong>{' '}
                    <span>{ui.foundWord}</span>
                    <span className="summary-dot">·</span>
                    <strong className="mono" style={{ color: 'var(--ink-primary)' }}>
                      {formatBytes(selectedSizeBytes)}
                    </strong>{' '}
                    <span>
                      {ui.selectedItemsSummary(
                        selectedFileCount.toLocaleString(locale),
                        standardTotalFiles.toLocaleString(locale)
                      )}
                    </span>
                  </>
                ) : (
                  <span style={{ color: 'var(--ink-muted)' }}>{t('scanPending')}</span>
                )}
              </div>
            </div>

            <div className="cleaner-summary-cell">
              <span className="cleaner-summary-label">{t('kpiLastClean')}</span>
              <div className="cleaner-summary-main">
                {lastResult ? (
                  <>
                    <strong className="mono" style={{ color: 'var(--status-safe)' }}>
                      {formatBytes(lastResult.freedBytes)}
                    </strong>
                    <span className="summary-dot">·</span>
                    <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {ui.lastCleanStats(
                        lastResult.cleanedFiles,
                        lastResult.skippedFiles,
                        lastResult.failedFiles ?? 0
                      )}
                    </span>
                  </>
                ) : (
                  <span style={{ color: 'var(--ink-secondary)' }}>{t('noCleanYet')}</span>
                )}
              </div>
            </div>
          </div>

          <div className="options-bar" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={16} color="var(--status-safe)" />
                <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('safetyBanner')}</span>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', paddingLeft: 24 }}>
                {t('cleanFastTip')}
              </span>
            </div>
            <div className="segmented">
              <button
                className={mode === 'trash' ? 'active' : ''}
                disabled={cleaning}
                onClick={() => setMode('trash')}
              >
                {t('modeTrashBtn')}
              </button>
              <button
                className={mode === 'permanent' ? 'active' : ''}
                disabled={cleaning}
                onClick={() => setMode('permanent')}
              >
                {t('modePermBtn')}
              </button>
              <button
                className={mode === 'shred' ? 'active' : ''}
                disabled={cleaning}
                onClick={() => setMode('shred')}
              >
                {ui.modeShredBtn}
              </button>
            </div>
          </div>

          <div className={`cleaner-temp-optin ${includeRecentTemp ? 'active' : ''}`}>
            <label
              className="cleaner-temp-optin-label"
              title={ui.includeRecentTempHint}
            >
              <input
                type="checkbox"
                checked={includeRecentTemp}
                disabled={isScanning || cleaning}
                onChange={(e) => handleToggleIncludeRecentTemp(e.target.checked)}
              />
              <div>
                <div className="cleaner-temp-optin-title">{ui.includeRecentTempLabel}</div>
                <div className="cleaner-temp-optin-hint">{ui.includeRecentTempHint}</div>
              </div>
            </label>
          </div>

          {mode === 'trash' && hasSelectedTempBytes && (
            <div className="cleaner-inline-notice" role="note">
              <div className="cleaner-inline-notice-body">
                <Info size={15} style={{ flexShrink: 0, marginTop: 1, color: 'var(--ink-primary)' }} />
                <span>{ui.tempTrashNotice}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={cleaning}
                onClick={() => setMode('permanent')}
              >
                {ui.switchToPermanentBtn}
              </button>
            </div>
          )}

          {mode === 'shred' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '10px 12px',
                marginBottom: 12,
                borderRadius: 10,
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-surface)',
                fontSize: 12,
                color: 'var(--ink-secondary)',
                lineHeight: 1.45,
              }}
            >
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1, color: 'var(--ink-primary)' }} />
              <span>{ui.shredSsdWarning}</span>
            </div>
          )}

          {!activeScanResult && !isScanning ? (
            <div className="empty-state">
              <Sparkles size={28} color="var(--accent-primary)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('cleanerReadyTitle')}</div>
              <button className="btn btn-primary" onClick={() => void handleRescan()}>
                {t('startScanBtn')}
              </button>
            </div>
          ) : isScanning && !activeScanResult ? (
            <div className="empty-state">
              <RefreshCw size={24} className="spin" />
              <div>{t('cleanerScanningMsg')}</div>
            </div>
          ) : (
            <>
              <div className="junk-list">{standardCategories.map(renderCategoryCard)}</div>

              {advancedCategories.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 14px',
                      borderRadius: 10,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {advancedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <SlidersHorizontal size={14} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{ui.advancedSectionTitle}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 1 }}>
                          {ui.advancedSectionDesc}
                        </div>
                      </div>
                    </div>
                    <span className="risk-pill">{ui.advancedSectionBadge}</span>
                  </button>

                  {advancedOpen && (
                    <div className="junk-list" style={{ marginTop: 10 }}>
                      {advancedCategories.map(renderCategoryCard)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ==================== TAB 2: DUPLICATES & LARGE FILES ==================== */}
      {activeSubTab === 'disk' && (
        <>
          <div className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <HardDrive size={16} color="var(--accent-primary)" />
                <h3>{t('diskScopeHeading')}</h3>
              </div>
              <span className="risk-pill info">{t('diskAlgoBadge')}</span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {telemetry &&
                (
                  [
                    { label: t('quickDownloads'), path: telemetry.quickPaths.downloads },
                    { label: t('quickDocuments'), path: telemetry.quickPaths.documents },
                    { label: t('quickPictures'), path: telemetry.quickPaths.pictures },
                    { label: t('quickDesktop'), path: telemetry.quickPaths.desktop },
                  ] as const
                ).map((preset) => {
                  const active = diskRoots.includes(preset.path);
                  return (
                    <button
                      key={preset.path}
                      className={`cat-pill ${active ? 'active' : ''}`}
                      onClick={() => toggleDiskRoot(preset.path)}
                    >
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              <button className="btn btn-sm" onClick={() => void handleAddCustomDiskRoot()}>
                <FolderOpen size={13} />
                {t('pickFolderBtn')}
              </button>
            </div>

            {diskRoots.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                {diskRoots.map((r) => (
                  <span key={r} className="breakdown-chip">
                    <span className="mono">{r}</span>
                    <button
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ink-muted)',
                        padding: 0,
                        marginLeft: 2,
                      }}
                      onClick={() => toggleDiskRoot(r)}
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('diskMinDupLabel')}:</span>
                  <div className="segmented">
                    {[0.1, 1, 10].map((mb) => (
                      <button
                        key={mb}
                        className={minDupMb === mb ? 'active' : ''}
                        onClick={() => setMinDupMb(mb)}
                      >
                        {mb < 1 ? '100 KB' : `${mb} MB`}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('diskMinLargeLabel')}:</span>
                  <div className="segmented">
                    {[25, 50, 100, 250].map((mb) => (
                      <button
                        key={mb}
                        className={minLargeMb === mb ? 'active' : ''}
                        onClick={() => setMinLargeMb(mb)}
                      >
                        {mb} MB
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('secDefaults')}:</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={mode === 'trash' ? 'active' : ''}
                      disabled={diskCleaning}
                      onClick={() => setMode('trash')}
                    >
                      {t('modeTrashShort')}
                    </button>
                    <button
                      type="button"
                      className={mode !== 'trash' ? 'active' : ''}
                      disabled={diskCleaning}
                      onClick={() => setMode('permanent')}
                    >
                      {t('modePermShort')}
                    </button>
                  </div>
                </div>
              </div>

              <button
                className="btn btn-primary"
                disabled={diskLoading || diskRoots.length === 0}
                onClick={() => void handleAnalyzeDisk()}
              >
                <RefreshCw size={14} className={diskLoading ? 'spin' : ''} />
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
            </div>
          </div>

          {diskResult ? (
            <>
              <div className="kpi-strip">
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiWastedSpace')}</span>
                  <span className="kpi-value" style={{ color: 'var(--accent-primary)' }}>
                    {formatBytes(diskResult.totalWastedBytes)}
                  </span>
                  <span className="kpi-sub">
                    {diskResult.duplicateGroups.length} {t('kpiDuplicateGroups').toLowerCase()}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiLargeFiles')}</span>
                  <span className="kpi-value" style={{ color: 'var(--status-info)' }}>
                    {diskResult.largeFiles.length}
                  </span>
                  <span className="kpi-sub">{formatBytes(diskResult.totalLargeBytes)}</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiStageFilter')}</span>
                  <span className="kpi-value" style={{ fontSize: 19 }}>
                    {diskResult.totalScannedFiles.toLocaleString(locale)} &rarr; {diskResult.stage2Candidates}
                  </span>
                  <span className="kpi-sub">
                    {diskResult.durationMs} ms · S1: {diskResult.stage1Candidates}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiSelectedClean')}</span>
                  <span className="kpi-value" style={{ color: 'var(--status-safe)' }}>
                    {formatBytes(selectedDiskBytes)}
                  </span>
                  <span className="kpi-sub">
                    {selectedDiskFiles.size} {t('itemsSelectedSuffix')}
                  </span>
                </div>
              </div>

              {/* Duplicate Groups */}
              <div className="panel">
                <div className="panel-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Copy size={16} color="var(--accent-primary)" />
                    <h3>{t('diskDupHeading')}</h3>
                    <span className="nav-badge">{diskResult.duplicateGroups.length}</span>
                  </div>
                  {diskResult.duplicateGroups.length > 0 && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          const next = new Set<string>(selectedDiskFiles);
                          for (const g of diskResult.duplicateGroups) {
                            for (const f of g.files) {
                              if (!f.isOriginal) next.add(f.path);
                            }
                          }
                          setSelectedDiskFiles(next);
                        }}
                      >
                        {t('diskSelectCopiesBtn')}
                      </button>
                      <button className="btn btn-sm" onClick={() => setSelectedDiskFiles(new Set())}>
                        {t('diskClearSelBtn')}
                      </button>
                    </div>
                  )}
                </div>

                {diskResult.duplicateGroups.length === 0 ? (
                  <div className="empty-state" style={{ padding: '24px 16px' }}>
                    <div>{t('diskNoDuplicates')}</div>
                  </div>
                ) : (
                  diskResult.duplicateGroups.slice(0, 60).map((grp) => (
                    <div key={grp.hash + grp.files[0]?.path} className="dup-group-card">
                      <div className="dup-group-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <strong style={{ fontSize: 13, color: 'var(--ink-primary)' }}>
                            {grp.files[0]?.name}
                          </strong>
                          <span className="nav-badge">{grp.files.length}x</span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                            SHA-256: {grp.hash.slice(0, 12)}
                          </span>
                        </div>
                        <span className="mono" style={{ fontWeight: 700, color: 'var(--accent-primary-hover)' }}>
                          +{formatBytes(grp.wastedBytes)}
                        </span>
                      </div>
                      {grp.files.map((f) => {
                        const checked = selectedDiskFiles.has(f.path);
                        return (
                          <div
                            key={f.path}
                            className={`dup-file-row ${f.isOriginal ? 'original' : ''}`}
                          >
                            <label
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 9,
                                flex: 1,
                                minWidth: 0,
                                cursor: f.isOriginal ? 'default' : 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={f.isOriginal}
                                style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                onChange={(e) => {
                                  setSelectedDiskFiles((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(f.path);
                                    else next.delete(f.path);
                                    return next;
                                  });
                                }}
                              />
                              <span
                                className="mono"
                                style={{
                                  fontSize: 11.5,
                                  color: 'var(--ink-primary)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={f.path}
                              >
                                {f.path}
                              </span>
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                              <span className={`risk-pill ${f.isOriginal ? 'safe' : 'review'}`}>
                                {f.isOriginal ? t('diskOriginalBadge') : t('diskCopyBadge')}
                              </span>
                              <span className="mono" style={{ fontSize: 11.5 }}>
                                {formatBytes(f.sizeBytes)}
                              </span>
                              <button
                                className="icon-btn"
                                title={t('openFolderTitle')}
                                onClick={() => void window.kapsul.apps.openFolder(f.path)}
                              >
                                <FolderOpen size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>

              {/* Large Files Table */}
              <div className="panel">
                <div className="panel-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <HardDrive size={16} color="var(--status-info)" />
                    <h3>{t('diskLargeHeading')}</h3>
                    <span className="nav-badge">{diskResult.largeFiles.length}</span>
                  </div>
                </div>

                {diskResult.largeFiles.length === 0 ? (
                  <div className="empty-state" style={{ padding: '24px 16px' }}>
                    <div>{t('diskNoLargeFiles')}</div>
                  </div>
                ) : (
                  <div className="plan-table-wrap">
                    <table className="plan-table">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }} />
                          <th>{t('colFile')}</th>
                          <th>{t('colSize')}</th>
                          <th style={{ textAlign: 'right' }}>{t('colActions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diskResult.largeFiles.map((lf) => {
                          const checked = selectedDiskFiles.has(lf.path);
                          return (
                            <tr key={lf.path}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                  onChange={(e) => {
                                    setSelectedDiskFiles((prev) => {
                                      const next = new Set(prev);
                                      if (e.target.checked) next.add(lf.path);
                                      else next.delete(lf.path);
                                      return next;
                                    });
                                  }}
                                />
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{lf.name}</div>
                                <div
                                  className="mono"
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--ink-muted)',
                                    maxWidth: 520,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={lf.path}
                                >
                                  {lf.path}
                                </div>
                              </td>
                              <td className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                                {formatBytes(lf.sizeBytes)}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  className="icon-btn"
                                  title={t('openFolderTitle')}
                                  onClick={() => void window.kapsul.apps.openFolder(lf.path)}
                                >
                                  <FolderOpen size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Copy size={28} color="var(--accent-primary)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('diskEmptyTitle')}</div>
              <div style={{ fontSize: 12.5 }}>{t('diskEmptySub')}</div>
              <button className="btn btn-primary" onClick={() => void handleAnalyzeDisk()} disabled={diskLoading}>
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB 3: DEVELOPER & GAMER PACKS ==================== */}
      {activeSubTab === 'dev-gamer' && (
        <>
          <div className="options-bar" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="var(--status-info)" />
              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('devGamerNotice')}</span>
            </div>
            <div className="segmented">
              <button
                className={mode === 'trash' ? 'active' : ''}
                disabled={cleaning || nmCleaning}
                onClick={() => setMode('trash')}
              >
                {t('modeTrashShort')}
              </button>
              <button
                className={mode === 'permanent' ? 'active' : ''}
                disabled={cleaning || nmCleaning}
                onClick={() => setMode('permanent')}
              >
                {t('modePermShort')}
              </button>
            </div>
          </div>

          <div className="junk-list" style={{ marginBottom: 18 }}>
            {specialistCategories.map(renderCategoryCard)}
          </div>

          {/* Stale node_modules Hunter */}
          <div className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Code2 size={17} color="var(--accent-primary)" />
                <h3>{t('nmHeading')}</h3>
              </div>
              {nmResult && nmResult.entries.length > 0 && (
                <button
                  className={mode === 'permanent' ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-primary'}
                  disabled={nmCleaning || selectedNmPaths.size === 0}
                  onClick={() => setNmConfirmOpen(true)}
                >
                  <Trash2 size={13} />
                  <span>{t('nmCleanSelectedBtn')}</span>
                  <span className="btn-count">{formatBytes(selectedNmBytes)}</span>
                </button>
              )}
            </div>

            <p style={{ margin: '0 0 14px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {t('nmDesc')}
            </p>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-sm" onClick={() => void handlePickNmFolder()}>
                  <FolderOpen size={13} />
                  {t('nmPickFolderBtn')}
                </button>
                {nmRootPath && (
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    {nmRootPath}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('nmMinAgeLabel')}:</span>
                <div className="segmented">
                  {[14, 30, 60, 90].map((d) => (
                    <button
                      key={d}
                      className={nmMinDays === d ? 'active' : ''}
                      onClick={() => setNmMinDays(d)}
                    >
                      {d} {t('nmDaysSuffix')}
                    </button>
                  ))}
                </div>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={!nmRootPath || nmLoading}
                  onClick={() => void handleScanNodeModules()}
                >
                  <RefreshCw size={13} className={nmLoading ? 'spin' : ''} />
                  {nmLoading ? t('nmScanningBtn') : t('nmScanBtn')}
                </button>
              </div>
            </div>

            {nmResult &&
              (nmResult.entries.length === 0 ? (
                <div className="empty-state" style={{ padding: '22px 16px' }}>
                  <div>{t('nmEmptyMsg')}</div>
                </div>
              ) : (
                <div className="plan-table-wrap">
                  <table className="plan-table">
                    <thead>
                      <tr>
                        <th style={{ width: 34 }} />
                        <th>{t('colFolderName')}</th>
                        <th>{t('nmMinAgeLabel')}</th>
                        <th>{t('colSize')}</th>
                        <th style={{ textAlign: 'right' }}>{t('colActions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nmResult.entries.map((entry) => {
                        const checked = selectedNmPaths.has(entry.path);
                        return (
                          <tr key={entry.path}>
                            <td>
                              <input
                                type="checkbox"
                                checked={checked}
                                style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                onChange={(e) => {
                                  setSelectedNmPaths((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(entry.path);
                                    else next.delete(entry.path);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                                {entry.projectName}
                              </div>
                              <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                                {entry.path}
                              </div>
                            </td>
                            <td className="mono">
                              {entry.daysUntouched} {t('nmDaysAgoSuffix')}
                            </td>
                            <td className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                              {formatBytes(entry.sizeBytes)}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                className="icon-btn"
                                title={t('openFolderTitle')}
                                onClick={() => void window.kapsul.apps.openFolder(entry.projectPath)}
                              >
                                <FolderOpen size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        </>
      )}

      {/* Detailed Confirmation Modal (Permanent deletion lists exact categories, file count, total size & "Permanently delete") */}
      <ConfirmModal
        open={confirmOpen}
        title={
          mode === 'shred'
            ? ui.modalShredTitle
            : mode === 'permanent'
              ? t('modalPermTitle')
              : t('modalCleanTitle')
        }
        description={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              {ui.confirmCleanDesc(
                selectedFileCount.toLocaleString(locale),
                formatBytes(selectedSizeBytes),
                mode
              )}
            </div>
            {mode === 'shred' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-surface)',
                  fontSize: 11.5,
                  color: 'var(--ink-secondary)',
                  lineHeight: 1.45,
                }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1, color: 'var(--ink-primary)' }} />
                <span>{ui.shredSsdWarning}</span>
              </div>
            )}
            <div className="confirm-cat-summary">
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 4 }}>
                {ui.selectedCategoriesLabel}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activeSelectedCategories.map((c) => {
                  const st = categoryEffectiveStats(c);
                  return (
                    <span key={c.id} className="breakdown-chip">
                      <strong style={{ color: 'var(--ink-primary)' }}>
                        {catText[c.id]?.title ?? c.title}
                      </strong>
                      <span className="mono">
                        {st.selectedCount.toLocaleString(locale)} · {formatBytes(st.selectedBytes)}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        }
        variant={mode !== 'trash' ? 'danger' : 'primary'}
        confirmLabel={
          mode === 'shred'
            ? ui.modalShredConfirm
            : mode === 'permanent'
              ? t('modalPermConfirm')
              : t('modalCleanConfirm')
        }
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void handleClean()}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmModal
        open={diskConfirmOpen}
        title={t('modalPermTitle')}
        description={ui.confirmCleanDesc(
          selectedDiskFiles.size.toLocaleString(locale),
          formatBytes(selectedDiskBytes),
          'permanent'
        )}
        variant="danger"
        confirmLabel={t('modalPermConfirm')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void handleTrashSelectedDiskFiles()}
        onCancel={() => setDiskConfirmOpen(false)}
      />

      <ConfirmModal
        open={nmConfirmOpen}
        title={mode !== 'trash' ? t('modalPermTitle') : t('nmHeading')}
        description={ui.confirmNmDesc(
          selectedNmPaths.size,
          formatBytes(selectedNmBytes),
          mode !== 'trash'
        )}
        variant={mode !== 'trash' ? 'danger' : 'primary'}
        confirmLabel={mode !== 'trash' ? t('modalPermConfirm') : t('nmCleanSelectedBtn')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void handleCleanNodeModules()}
        onCancel={() => setNmConfirmOpen(false)}
      />
    </div>
  );
}
