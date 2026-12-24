import type { AppUsageSummary, InstalledApp, PcHealthSummary } from './types';

function normalizeToken(value: string): string {
  return (value || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/\.(exe|lnk|cmd|bat|msc)$/i, '')
    .replace(/\((x64|x86|64-bit|32-bit|user|machine|system)\)/gi, '')
    .replace(/\b\d+(\.\d+){1,3}([-_]\d+)?\b/g, '')
    .replace(/[^a-z0-9ğüşöç]+/gi, '')
    .trim();
}

function normalizeCoreToken(value: string): string {
  const cleaned = (value || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/\b20[1-3]\d\b/g, ' ')
    .replace(
      /\b(desktop|client|launcher|browser|edition|professional|plus|community|enterprise|ultimate|pro|user|setup|update|app|microsoft|adobe|jetbrains|google|mozilla)\b/gi,
      ' '
    );
  return normalizeToken(cleaned);
}

function normalizeWinPath(rawPath?: string): string {
  if (!rawPath) return '';
  return rawPath
    .trim()
    .replace(/^"+|"+$/g, '')
    .replace(/,\s*-?\d+$/, '')
    .replace(/^"+|"+$/g, '')
    .replace(/\//g, '\\')
    .toLowerCase();
}

function isSpecificInstallDir(normDir: string): boolean {
  if (!normDir || normDir.length < 6) return false;
  const clean = normDir.replace(/\\+$/, '');
  if (
    clean === 'c:\\windows' ||
    clean === 'c:\\windows\\system32' ||
    clean === 'c:\\windows\\syswow64' ||
    clean === 'c:\\program files' ||
    clean === 'c:\\program files (x86)' ||
    clean === 'c:\\programdata'
  ) {
    return false;
  }
  const segments = clean.split('\\').filter(Boolean);
  // Require drive + parent + app folder (e.g. C:\Program Files\AppName)
  return segments.length >= 3;
}

function extractParentDirPrefix(normExePath: string): string {
  if (!normExePath.endsWith('.exe')) return '';
  const idx = normExePath.lastIndexOf('\\');
  if (idx <= 0) return '';
  const parent = normExePath.slice(0, idx).replace(/\\+$/, '');
  return isSpecificInstallDir(parent) ? `${parent}\\` : '';
}

function extractPathBasename(rawPath?: string): string {
  if (!rawPath) return '';
  const cleaned = rawPath.replace(/^"+|"+$/g, '').trim();
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

const SYSTEM_TOOL_EXACT_NAMES = new Set<string>([
  'administrative tools',
  'windows administrative tools',
  'windows tools',
  'yönetimsel araçlar',
  'windows yönetimsel araçları',
  'windows araçları',
  'character map',
  'karakter eşlem',
  'settings',
  'ayarlar',
  'control panel',
  'denetim masası',
  'command prompt',
  'komut istemi',
  'windows powershell',
  'windows powershell ise',
  'powershell',
  'registry editor',
  'kayıt defteri düzenleyicisi',
  'task manager',
  'görev yöneticisi',
  'device manager',
  'aygıt yöneticisi',
  'computer management',
  'bilgisayar yönetimi',
  'component services',
  'bileşen hizmetleri',
  'event viewer',
  'olay görüntüleyicisi',
  'services',
  'hizmetler',
  'system configuration',
  'sistem yapılandırması',
  'system information',
  'sistem bilgisi',
  'resource monitor',
  'kaynak izleyicisi',
  'performance monitor',
  'performans izleyicisi',
  'task scheduler',
  'görev zamanlayıcı',
  'disk cleanup',
  'disk temizleme',
  'defragment and optimize drives',
  'sürücüleri birleştir ve iyileştir',
  'windows memory diagnostic',
  'windows bellek tanılama',
  'windows defender firewall with advanced security',
  'windows defender firewall',
  'windows security',
  'windows güvenliği',
  'windows backup',
  'windows yedekleme',
  'recovery drive',
  'kurtarma sürücüsü',
  'print management',
  'yazdırma yönetimi',
  'local security policy',
  'yerel güvenlik ilkesi',
  'iscsi initiator',
  'iscsi başlatıcısı',
  'steps recorder',
  'adım kaydedicisi',
  'remote desktop connection',
  'uzak masaüstü bağlantısı',
  'file explorer',
  'dosya gezgini',
  'run',
  'çalıştır',
  'magnifier',
  'büyüteç',
  'narrator',
  'ekran okuyucusu',
  'on-screen keyboard',
  'ekran klavyesi',
  'live captions',
  'canlı açıklamalı alt yazılar',
  'voice access',
  'sesli erişim',
  'quick assist',
  'hızlı yardım',
  'windows fax and scan',
  'windows faks ve tarama',
  'windows media player legacy',
  'sync center',
  'eşitleme merkezi',
  'hyper-v manager',
  'hyper-v quick create',
  'odbc data sources (32-bit)',
  'odbc data sources (64-bit)',
  'odbc veri kaynakları (32 bit)',
  'odbc veri kaynakları (64 bit)',
  'dfrgui',
  'recoverydrive',
  'livecaptions',
  'magnify',
  'voiceaccess',
  'memory diagnostics tool',
  'security configuration management',
  'wsl',
  'wsl settings',
  'xbox service',
  'game bar',
  'mixed reality portal',
  'başlarken',
  'get started',
  'yardım alın',
  'get help',
  'tıklayarak yap',
  'click to do',
  'tips',
  'ipuçları',
  'telemetry log for office',
  'office language preferences',
  'python launcher',
  'gpuview',
]);

const SYSTEM_TOOL_PATTERNS: RegExp[] = [
  /^windows (administrative|powershell|defender|security|memory diagnostic|tools|backup|fax|system|speech|performance|app cert|software development kit|sdk\b)/i,
  /^(odbc data sources|odbc veri kaynakları)/i,
  /^(x64|x86)(_x64|_x86)? (native|cross) tools command prompt/i,
  /^developer (command prompt|powershell) for vs/i,
  /^(application verifier|debuggable package manager)\b/i,
  /^microsoft \.net (sdk|runtime|windows desktop runtime|asp\.net|host|targeting pack)/i,
  /^microsoft visual c\+\+/i,
  /^microsoft (sql server .* localdb|web deploy|odbc driver|system clr types|update health|gameinput|edge webview2|visual studio installer|windows application compatibility)/i,
  /^(visual studio (installer|build tools|derleme araçları)|iis \d+(\.\d+)? express)/i,
  /^nvidia (graphics driver|hd audio driver|usbc driver|physx|frameview sdk)/i,
  /^(realtek|intel|amd|qualcomm|broadcom|killer|synaptics|elan|dts)\b.*(driver|audio processing|audio console|chipset|management engine|serial io|dynamic tuning|wifi|wi-fi|bluetooth|proset|grafikleri kontrol merkezi|graphics command center)/i,
  /^(denuvo anti-cheat|punkbuster services|easy anti-cheat|battleye|riot vanguard)\b/i,
  /^(install additional tools for node\.js|node\.js command prompt)$/i,
  /^update for .*windows/i,
  /\b(administrative tools|yönetimsel araçlar|character map|karakter eşlem|registry editor|kayıt defteri)\b/i,
  /\b(redistributable|runtime package|driver package)\b/i,
  /^microsoft\.windows\.(immersivecontrolpanel|sechealthui|shellexperiencehost)/i,
];

const SYSTEM_UWP_PACKAGE_PATTERNS: RegExp[] = [
  /^windows\.immersivecontrolpanel_/i,
  /^microsoftwindows\.client\.(cbs|coreai|webexperience)_/i,
  /^microsoft\.sechealthui_/i,
  /^microsoft\.gethelp_/i,
  /^microsoft\.getstarted_/i,
  /^microsoft\.windowsfeedbackhub_/i,
  /^microsoft\.xboxgamingoverlay_/i,
  /^microsoft\.mixedreality\.portal_/i,
  /^microsoft\.desktopappinstaller_/i,
  /^microsoft\.storepurchaseapp_/i,
  /^microsoft\.services\.store\./i,
  /^microsoft\.(heif|hevc|vp9|av1|raw|webp|mpeg2|webmedia|dolby).*extension/i,
  /^realteksemiconductorcorp\.realtekaudiocontrol_/i,
  /^dtsinc\.dtsaudioprocessing_/i,
  /^appup\.intelgraphicsexperience_/i,
  /^appup\.intelarcsoftware_/i,
];

const WINDOWS_SYSTEM_BIN_RE =
  /^[a-z]:\\windows\\(system32|syswow64|winsxs|immersivecontrolpanel|systemapps)(\\|$)/i;

const WINDOWS_STARTMENU_SYS_RE =
  /\\start menu\\programs\\(windows system|windows administrative tools|administrative tools|windows accessories|accessories|windows ease of access|accessibility|system tools|windows powershell|windows kits|windows sistemi|windows yönetimsel araçları|yönetimsel araçlar|windows donatıları|donatılar|windows erişim kolaylığı|sistem araçları)\\|\\start menu\\programs\\visual studio[^\\]*\\visual studio tools\\/i;

/**
 * Identifies built-in Windows system utilities, drivers, SDK/runtime packages,
 * and OS helper components that should be separated from everyday user apps.
 */
export function isSystemComponentApp(app: InstalledApp): boolean {
  if (app.systemCriticalLevel === 'critical' && app.systemCriticalReasonKey === 'windows-core') {
    return true;
  }

  const lowerName = (app.name || '').trim().toLowerCase();
  if (SYSTEM_TOOL_EXACT_NAMES.has(lowerName)) {
    return true;
  }
  if (SYSTEM_TOOL_PATTERNS.some((rx) => rx.test(lowerName))) {
    return true;
  }

  const target = (app.launchTarget || '').trim();
  const installLoc = (app.installLocation || '').trim();
  const combinedPath = `${target} ${installLoc}`.toLowerCase();

  if (app.launchType === 'uwp' && target && SYSTEM_UWP_PACKAGE_PATTERNS.some((rx) => rx.test(target))) {
    return true;
  }

  if (
    /^ms-settings:/i.test(target) ||
    /\.msc$/i.test(target) ||
    WINDOWS_SYSTEM_BIN_RE.test(target) ||
    WINDOWS_SYSTEM_BIN_RE.test(installLoc) ||
    WINDOWS_STARTMENU_SYS_RE.test(target)
  ) {
    return true;
  }

  if (
    /\\windows\\(explorer|regedit|notepad|hh|winhlp32)\.exe$/i.test(target) ||
    combinedPath.includes('windows.immersivecontrolpanel')
  ) {
    return true;
  }

  return false;
}

/**
 * Matches an InstalledApp to its tracked AppUsageSummary entry using real
 * executable path, specific install directory (with path boundary), or
 * normalized display/process name. Never fabricates data; returns null when
 * no genuine tracking match exists.
 */
export function matchAppToUsage(
  app: InstalledApp,
  usageItems: AppUsageSummary[]
): AppUsageSummary | null {
  if (usageItems.length === 0) return null;

  const appNameTok = normalizeToken(app.name);
  const appCoreTok = normalizeCoreToken(app.name);
  const appLaunchNorm = normalizeWinPath(app.launchTarget);
  const appIconNorm = normalizeWinPath(app.iconPath);
  const appBaseTok = normalizeToken(extractPathBasename(appLaunchNorm));
  const appIconBaseTok = normalizeToken(extractPathBasename(appIconNorm));
  const appInstallNorm = normalizeWinPath(app.installLocation).replace(/\\+$/, '');
  const installPrefixes: string[] = [];
  if (isSpecificInstallDir(appInstallNorm)) installPrefixes.push(`${appInstallNorm}\\`);
  const launchDir = extractParentDirPrefix(appLaunchNorm);
  if (launchDir && !installPrefixes.includes(launchDir)) installPrefixes.push(launchDir);
  const iconDir = extractParentDirPrefix(appIconNorm);
  if (iconDir && !installPrefixes.includes(iconDir)) installPrefixes.push(iconDir);

  let best: AppUsageSummary | null = null;
  let bestScore = 0;

  const isBetterTie = (candidate: AppUsageSummary, current: AppUsageSummary): boolean => {
    if (candidate.isRunningNow !== current.isRunningNow) {
      return Boolean(candidate.isRunningNow);
    }
    const candTs = Date.parse(candidate.lastSeenAt || '');
    const currTs = Date.parse(current.lastSeenAt || '');
    if (Number.isFinite(candTs) && Number.isFinite(currTs) && candTs !== currTs) {
      return candTs > currTs;
    }
    return (candidate.activeSeconds || 0) > (current.activeSeconds || 0);
  };

  for (const item of usageItems) {
    let score = 0;
    const itemNameTok = normalizeToken(item.displayName);
    const itemCoreTok = normalizeCoreToken(item.displayName);
    const itemKeyTok = normalizeToken(item.key);
    const itemProcTok = normalizeToken(item.processName);
    const itemExeNorm = normalizeWinPath(item.executablePath);
    const itemExeBaseTok = normalizeToken(extractPathBasename(itemExeNorm));

    if (
      (appLaunchNorm && itemExeNorm && appLaunchNorm === itemExeNorm) ||
      (appIconNorm && appIconNorm.endsWith('.exe') && itemExeNorm && appIconNorm === itemExeNorm)
    ) {
      score = 110;
    } else if (itemExeNorm && installPrefixes.some((p) => itemExeNorm.startsWith(p))) {
      score = 100;
    } else if (
      (appBaseTok &&
        appBaseTok.length >= 3 &&
        ((itemProcTok && appBaseTok === itemProcTok) ||
          (itemExeBaseTok && appBaseTok === itemExeBaseTok))) ||
      (appIconBaseTok &&
        appIconBaseTok.length >= 3 &&
        ((itemProcTok && appIconBaseTok === itemProcTok) ||
          (itemExeBaseTok && appIconBaseTok === itemExeBaseTok)))
    ) {
      score = 92;
    } else if (
      appNameTok &&
      ((itemNameTok && appNameTok === itemNameTok) || (itemKeyTok && appNameTok === itemKeyTok))
    ) {
      score = 86;
    } else if (appNameTok && appNameTok.length >= 3 && itemProcTok && appNameTok === itemProcTok) {
      score = 82;
    } else if (
      appCoreTok &&
      appCoreTok.length >= 4 &&
      ((itemCoreTok && appCoreTok === itemCoreTok) ||
        (itemProcTok && appCoreTok === itemProcTok) ||
        (itemKeyTok && appCoreTok === itemKeyTok))
    ) {
      score = 78;
    } else if (
      itemExeNorm &&
      appCoreTok.length >= 5 &&
      itemExeNorm.split('\\').some((seg) => normalizeToken(seg) === appCoreTok)
    ) {
      score = 74;
    } else if (
      appNameTok &&
      itemNameTok &&
      appNameTok.length >= 5 &&
      itemNameTok.length >= 5 &&
      (appNameTok.includes(itemNameTok) || itemNameTok.includes(appNameTok))
    ) {
      score = 65;
    } else if (
      appCoreTok &&
      itemCoreTok &&
      appCoreTok.length >= 5 &&
      itemCoreTok.length >= 5 &&
      (appCoreTok.includes(itemCoreTok) || itemCoreTok.includes(appCoreTok))
    ) {
      score = 60;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    } else if (score > 0 && score === bestScore && best && isBetterTie(item, best)) {
      best = item;
    }
  }

  return best;
}

/**
 * Single source of truth for whether the PC Health Summary has actionable
 * space-saving or startup suggestions. Shared by HomeHub and PcHealthSummaryCard.
 */
export function hasHealthSuggestions(summary: PcHealthSummary | null): boolean {
  if (!summary) return false;
  return (
    summary.status !== 'good' ||
    summary.unusedHeavyApps.length > 0 ||
    summary.highImpactStartupApps.length > 0 ||
    summary.pendingJunkBytes >= 50 * 1024 * 1024
  );
}
