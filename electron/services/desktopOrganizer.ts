import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AppCategoryId,
  DesktopAnalyzeResult,
  DesktopItem,
  DesktopPatternId,
  OrganizePlan,
  OrganizePlanOptions,
  PlannedMove,
} from '../../shared/types';
import { DESKTOP_PATTERNS } from '../../shared/categories';
import { categorizeApp, categorizeFileExtension } from './categorizer';
import { getKnownWindowsPaths } from './windowsPaths';

const execFileAsync = promisify(execFile);

const IGNORED_DESKTOP_NAMES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);

const KNOWN_BUCKET_NAMES = new Set([
  'gelistirme',
  'tarayici_ve_iletisim',
  'oyunlar',
  'belgeler',
  'medya_ve_tasarim',
  'arsiv_ve_kurulum',
  'araclar_ve_diger',
  'ide_ve_araclar',
  'projeler_ve_kod',
  'dokumanlar_ve_notlar',
  'medya_ve_gorseller',
  'gecici_ve_diger',
  'yayin_ve_iletisim',
  'tarayici_ve_uygulamalar',
  'klipler_ve_ekrangoruntuleri',
  'dosyalar_ve_diger',
  'uygulamalar',
  'kisayollar',
  'gorseller',
  'videolar',
  'ses',
  'kod',
  'arsivler',
  'kurulumlar',
  'diger',
]);

function stripNumberPrefix(folderName: string): string {
  return folderName.replace(/^\d{2}_/, '').toLowerCase();
}

export function getDesktopPaths(): { userDesktop: string; publicDesktop: string } {
  const userDesktop = getKnownWindowsPaths().desktop || path.join(os.homedir(), 'Desktop');
  const publicDesktop = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop');
  return { userDesktop, publicDesktop };
}

async function resolveShortcutTargets(lnkPaths: string[]): Promise<Record<string, string>> {
  if (lnkPaths.length === 0) return {};
  const merged: Record<string, string> = {};
  const BATCH_SIZE = 40;
  for (let i = 0; i < lnkPaths.length; i += BATCH_SIZE) {
    const batch = lnkPaths.slice(i, i + BATCH_SIZE);
    try {
      const escapedList = batch.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
      const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wsh = New-Object -ComObject WScript.Shell
$out = @{}
foreach ($p in @(${escapedList})) {
  try {
    $sc = $wsh.CreateShortcut($p)
    $out[$p] = [string]$sc.TargetPath
  } catch {}
}
$out | ConvertTo-Json -Compress
`;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { maxBuffer: 5 * 1024 * 1024, timeout: 12000, windowsHide: true }
      );
      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed) as Record<string, string>;
        Object.assign(merged, parsed);
      }
    } catch {
      // continue remaining batches
    }
  }
  return merged;
}

async function readUrlShortcutTarget(urlFilePath: string): Promise<string> {
  try {
    const content = await fs.readFile(urlFilePath, 'utf-8');
    const match = /^URL=(.+)$/im.exec(content);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

async function readDesktopDir(dirPath: string, isPublicDesktop: boolean): Promise<DesktopItem[]> {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const lnkPaths: string[] = [];
  const items: DesktopItem[] = [];

  for (const entry of entries) {
    if (IGNORED_DESKTOP_NAMES.has(entry.name.toLowerCase())) continue;
    const fullPath = path.join(dirPath, entry.name);
    try {
      const stat = await fs.stat(fullPath);
      const isDirectory = stat.isDirectory();
      const ext = isDirectory ? '' : path.extname(entry.name).toLowerCase().replace(/^\./, '');
      const isShortcut = !isDirectory && (ext === 'lnk' || ext === 'url' || ext === 'appref-ms');
      if (ext === 'lnk') lnkPaths.push(fullPath);

      items.push({
        name: entry.name,
        fullPath,
        isDirectory,
        isShortcut,
        isPublicDesktop,
        extension: ext,
        sizeBytes: isDirectory ? 0 : stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    } catch {
      // skip inaccessible entry
    }
  }

  const lnkTargets = await resolveShortcutTargets(lnkPaths);

  for (const item of items) {
    if (item.extension === 'lnk') {
      item.shortcutTarget = lnkTargets[item.fullPath] || '';
    } else if (item.extension === 'url') {
      item.shortcutTarget = await readUrlShortcutTarget(item.fullPath);
    }

    if (item.isShortcut) {
      const baseName = path.parse(item.name).name;
      const isSteamUrl = (item.shortcutTarget || '').toLowerCase().startsWith('steam://');
      const isEpicUrl = (item.shortcutTarget || '').toLowerCase().startsWith('com.epicgames.launcher://');
      const cat = categorizeApp({
        name: baseName,
        launchTarget: item.shortcutTarget,
        sources: isSteamUrl ? ['steam'] : isEpicUrl ? ['epic'] : ['desktop'],
      });
      item.detectedAppCategory = cat.category;
    }
  }

  return items;
}

export async function analyzeDesktop(customDesktopPath?: string): Promise<DesktopAnalyzeResult> {
  const { userDesktop, publicDesktop } = getDesktopPaths();
  const targetUserDesktop = customDesktopPath || userDesktop;

  const [userItems, publicItems] = await Promise.all([
    readDesktopDir(targetUserDesktop, false),
    customDesktopPath ? Promise.resolve([]) : readDesktopDir(publicDesktop, true),
  ]);

  const items = [...userItems, ...publicItems].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, 'tr');
  });

  const totalSizeBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);

  return {
    desktopPath: targetUserDesktop,
    publicDesktopPath: publicDesktop,
    items,
    totalSizeBytes,
    userItemCount: userItems.length,
    publicItemCount: publicItems.length,
  };
}

function formatYearMonth(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return 'Bilinmeyen_Tarih';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function classifyForSmartCategories(item: DesktopItem): { bucket: string; order: number; reason: string } {
  if (item.isShortcut) {
    const cat: AppCategoryId = item.detectedAppCategory || 'other';
    if (cat === 'dev') return { bucket: 'Gelistirme', order: 1, reason: 'Geliştirme / IDE kısayolu' };
    if (cat === 'browsers' || cat === 'communication') {
      return { bucket: 'Tarayici_ve_Iletisim', order: 2, reason: 'Tarayıcı veya iletişim uygulaması' };
    }
    if (cat === 'games') return { bucket: 'Oyunlar', order: 3, reason: 'Oyun veya oyun başlatıcısı' };
    if (cat === 'creative') return { bucket: 'Medya_ve_Tasarim', order: 5, reason: 'Medya / tasarım uygulaması' };
    if (cat === 'productivity') return { bucket: 'Belgeler', order: 4, reason: 'Ofis / verimlilik uygulaması' };
    return { bucket: 'Araclar_ve_Diger', order: 7, reason: 'Sistem veya yardımcı uygulama' };
  }

  const domain = categorizeFileExtension(item.extension);
  switch (domain) {
    case 'Kod_ve_Veri':
      return { bucket: 'Gelistirme', order: 1, reason: `Kod/veri dosyası (.${item.extension})` };
    case 'Belgeler':
    case 'E_Kitaplar':
      return { bucket: 'Belgeler', order: 4, reason: `Belge dosyası (.${item.extension})` };
    case 'Gorseller':
    case 'Videolar':
    case 'Ses':
    case 'Tasarim_ve_3D':
      return { bucket: 'Medya_ve_Tasarim', order: 5, reason: `Medya/tasarım dosyası (.${item.extension})` };
    case 'Arsivler':
    case 'Kurulumlar':
      return { bucket: 'Arsiv_ve_Kurulum', order: 6, reason: `Arşiv/kurulum (.${item.extension})` };
    default:
      return { bucket: 'Araclar_ve_Diger', order: 7, reason: item.isDirectory ? 'Klasör' : 'Diğer dosya' };
  }
}

function classifyForDeveloperStudio(item: DesktopItem): { bucket: string; order: number; reason: string } {
  if (item.isShortcut) {
    const cat = item.detectedAppCategory || 'other';
    if (cat === 'dev') return { bucket: 'IDE_ve_Araclar', order: 1, reason: 'IDE / Geliştirici aracı' };
    if (cat === 'browsers' || cat === 'communication') {
      return { bucket: 'IDE_ve_Araclar', order: 1, reason: 'Çalışma tarayıcısı / iletişim' };
    }
    return { bucket: 'Gecici_ve_Diger', order: 5, reason: 'Diğer uygulama kısayolu' };
  }
  const domain = categorizeFileExtension(item.extension);
  if (domain === 'Kod_ve_Veri' || item.isDirectory) {
    return { bucket: 'Projeler_ve_Kod', order: 2, reason: item.isDirectory ? 'Proje klasörü' : 'Kaynak kod / veri' };
  }
  if (domain === 'Belgeler' || domain === 'E_Kitaplar') {
    return { bucket: 'Dokumanlar_ve_Notlar', order: 3, reason: 'Doküman / not' };
  }
  if (domain === 'Gorseller' || domain === 'Videolar' || domain === 'Tasarim_ve_3D' || domain === 'Ses') {
    return { bucket: 'Medya_ve_Gorseller', order: 4, reason: 'Görsel / tasarım / medya' };
  }
  return { bucket: 'Gecici_ve_Diger', order: 5, reason: 'Arşiv, kurulum veya diğer' };
}

function classifyForGamerCockpit(item: DesktopItem): { bucket: string; order: number; reason: string } {
  if (item.isShortcut) {
    const cat = item.detectedAppCategory || 'other';
    if (cat === 'games') return { bucket: 'Oyunlar', order: 1, reason: 'Oyun / başlatıcı' };
    if (cat === 'communication' || cat === 'creative') {
      return { bucket: 'Yayin_ve_Iletisim', order: 2, reason: 'Discord / yayın / medya' };
    }
    return { bucket: 'Tarayici_ve_Uygulamalar', order: 3, reason: 'Günlük uygulama' };
  }
  const domain = categorizeFileExtension(item.extension);
  if (domain === 'Videolar' || domain === 'Gorseller' || domain === 'Ses') {
    return { bucket: 'Klipler_ve_EkranGoruntuleri', order: 4, reason: 'Klip veya ekran görüntüsü' };
  }
  return { bucket: 'Dosyalar_ve_Diger', order: 5, reason: 'Genel dosya' };
}

function classifyForMinimalistZen(item: DesktopItem): { bucket: string; order: number; reason: string } {
  const ym = formatYearMonth(new Date().toISOString());
  const archiveRoot = `Masaustu_Arsivi_${ym}`;
  if (item.isShortcut) {
    return { bucket: 'Uygulamalar', order: 1, reason: 'Uygulama kısayolu' };
  }
  const domain = categorizeFileExtension(item.extension);
  if (domain === 'Belgeler' || domain === 'E_Kitaplar' || domain === 'Kod_ve_Veri') {
    return { bucket: path.join(archiveRoot, 'Belgeler'), order: 2, reason: 'Arşivlenen belge' };
  }
  if (domain === 'Gorseller' || domain === 'Videolar' || domain === 'Ses' || domain === 'Tasarim_ve_3D') {
    return { bucket: path.join(archiveRoot, 'Medya'), order: 3, reason: 'Arşivlenen medya' };
  }
  if (domain === 'Arsivler' || domain === 'Kurulumlar') {
    return { bucket: path.join(archiveRoot, 'Arsivler'), order: 4, reason: 'Arşiv/kurulum paketi' };
  }
  return { bucket: path.join(archiveRoot, 'Diger'), order: 5, reason: 'Arşivlenen öğe' };
}

function classifyForByFileType(item: DesktopItem): { bucket: string; order: number; reason: string } {
  if (item.isShortcut) return { bucket: 'Kisayollar', order: 1, reason: 'Masaüstü kısayolu' };
  const domain = categorizeFileExtension(item.extension);
  const map: Record<string, { bucket: string; order: number }> = {
    Belgeler: { bucket: 'Belgeler', order: 2 },
    E_Kitaplar: { bucket: 'Belgeler', order: 2 },
    Gorseller: { bucket: 'Gorseller', order: 3 },
    Tasarim_ve_3D: { bucket: 'Gorseller', order: 3 },
    Videolar: { bucket: 'Videolar', order: 4 },
    Ses: { bucket: 'Ses', order: 5 },
    Kod_ve_Veri: { bucket: 'Kod', order: 6 },
    Arsivler: { bucket: 'Arsivler', order: 7 },
    Kurulumlar: { bucket: 'Kurulumlar', order: 8 },
  };
  const found = map[domain];
  if (found) return { ...found, reason: `Dosya türü: ${domain}` };
  return { bucket: 'Diger', order: 9, reason: 'Diğer dosya' };
}

function classifyForChronological(item: DesktopItem): { bucket: string; order: number; reason: string } {
  if (item.isShortcut) return { bucket: 'Kisayollar', order: 1, reason: 'Uygulama kısayolu' };
  const ym = formatYearMonth(item.modifiedAt);
  return { bucket: `Arsiv_${ym}`, order: 2, reason: `Değiştirilme tarihi: ${ym}` };
}

export function buildDesktopPlan(
  items: DesktopItem[],
  rootPath: string,
  patternId: DesktopPatternId,
  options: OrganizePlanOptions
): OrganizePlan {
  const patternMeta = DESKTOP_PATTERNS.find((p) => p.id === patternId) ?? DESKTOP_PATTERNS[0];
  const moves: PlannedMove[] = [];
  const skipped: Array<{ name: string; fullPath: string; reason: string }> = [];
  const bucketMap = new Map<string, { count: number; totalSizeBytes: number; items: string[] }>();

  for (const item of items) {
    if (item.isPublicDesktop) {
      skipped.push({
        name: item.name,
        fullPath: item.fullPath,
        reason: 'Ortak Masaüstü (yönetici korumalı sistem kısayolu)',
      });
      continue;
    }

    if (item.isDirectory) {
      const normalizedDir = stripNumberPrefix(item.name);
      if (
        KNOWN_BUCKET_NAMES.has(normalizedDir) ||
        /^masaustu_arsivi_\d{4}-\d{2}$/i.test(item.name) ||
        /^arsiv_\d{4}-\d{2}$/i.test(item.name)
      ) {
        skipped.push({
          name: item.name,
          fullPath: item.fullPath,
          reason: 'Zaten düzenleme kategori klasörü',
        });
        continue;
      }
      if (!options.includeExistingFolders) {
        skipped.push({
          name: item.name,
          fullPath: item.fullPath,
          reason: 'Mevcut klasör korundu',
        });
        continue;
      }
    }

    if (item.isShortcut && options.keepShortcutsLoose) {
      skipped.push({
        name: item.name,
        fullPath: item.fullPath,
        reason: 'Kısayollar masaüstünde bırakıldı',
      });
      continue;
    }

    let decision: { bucket: string; order: number; reason: string };
    switch (patternId) {
      case 'developer-studio':
        decision = classifyForDeveloperStudio(item);
        break;
      case 'gamer-cockpit':
        decision = classifyForGamerCockpit(item);
        break;
      case 'minimalist-zen':
        decision = classifyForMinimalistZen(item);
        break;
      case 'by-file-type':
        decision = classifyForByFileType(item);
        break;
      case 'chronological':
        decision = classifyForChronological(item);
        break;
      case 'smart-categories':
      default:
        decision = classifyForSmartCategories(item);
        break;
    }

    const usePrefix =
      options.prefixNumbers &&
      patternId !== 'chronological' &&
      !decision.bucket.includes(path.sep);
    const finalBucket = usePrefix
      ? `${String(decision.order).padStart(2, '0')}_${decision.bucket}`
      : decision.bucket;

    const targetDir = path.join(rootPath, finalBucket);
    const targetPath = path.join(targetDir, item.name);

    moves.push({
      id: `mv-${moves.length + 1}`,
      sourcePath: item.fullPath,
      targetDir,
      targetPath,
      fileName: item.name,
      bucket: finalBucket.replace(/\\/g, '/'),
      sizeBytes: item.sizeBytes,
      isDirectory: item.isDirectory,
      reason: decision.reason,
      enabled: true,
    });

    const displayBucket = finalBucket.replace(/\\/g, '/');
    const b = bucketMap.get(displayBucket) ?? { count: 0, totalSizeBytes: 0, items: [] };
    b.count++;
    b.totalSizeBytes += item.sizeBytes;
    b.items.push(item.name);
    bucketMap.set(displayBucket, b);
  }

  const buckets = Array.from(bucketMap.entries())
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  return {
    rootPath,
    patternId: patternMeta.id,
    patternName: patternMeta.name,
    moves,
    skipped,
    buckets,
    totalFiles: moves.length,
    totalSizeBytes: moves.reduce((sum, m) => sum + m.sizeBytes, 0),
  };
}
