import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CustomFolderRule,
  FolderAnalyzeOptions,
  FolderStats,
  OrganizePlan,
  PlannedMove,
} from '../../shared/types';
import { categorizeFileExtension, FILE_DOMAIN_COLORS, type FileDomainCategory } from './categorizer';
import { isSafeRegexPattern } from './cleaner/cleanerSafety';

const IGNORED_FILES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.vscode', '.idea', '__pycache__', '.venv']);

interface ScannedFile {
  name: string;
  fullPath: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  mtimeMs: number;
}

async function scanFilesInFolder(rootDir: string, includeSubfolders: boolean, maxDepth = 4): Promise<{
  files: ScannedFile[];
  folderCount: number;
}> {
  const files: ScannedFile[] = [];
  let folderCount = 0;

  async function walk(currentDir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue; // Never follow symlinks or Windows junctions
      const lower = entry.name.toLowerCase();
      if (entry.name.startsWith('.') || IGNORED_FILES.has(lower)) continue;
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(lower)) continue;
        const dirStat = await fs.lstat(fullPath).catch(() => null);
        if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
        folderCount++;
        if (includeSubfolders && depth < maxDepth) {
          await walk(fullPath, depth + 1);
        }
        continue;
      }

      if (!entry.isFile()) continue;

      try {
        const stat = await fs.lstat(fullPath);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase().replace(/^\./, '');
        files.push({
          name: entry.name,
          fullPath,
          extension: ext,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        });
      } catch {
        // skip unreadable
      }
    }
  }

  await walk(rootDir, 0);
  return { files, folderCount };
}

export async function analyzeFolderStats(folderPath: string, includeSubfolders = false): Promise<FolderStats> {
  const { files, folderCount } = await scanFilesInFolder(folderPath, includeSubfolders);
  const byDomain = new Map<FileDomainCategory, { count: number; sizeBytes: number }>();

  let totalSizeBytes = 0;
  for (const f of files) {
    totalSizeBytes += f.sizeBytes;
    const domain = categorizeFileExtension(f.extension);
    const cur = byDomain.get(domain) ?? { count: 0, sizeBytes: 0 };
    cur.count++;
    cur.sizeBytes += f.sizeBytes;
    byDomain.set(domain, cur);
  }

  const breakdown = Array.from(byDomain.entries())
    .map(([label, stats]) => ({
      label,
      count: stats.count,
      sizeBytes: stats.sizeBytes,
      color: FILE_DOMAIN_COLORS[label],
    }))
    .sort((a, b) => b.count - a.count);

  return {
    folderPath,
    totalFiles: files.length,
    totalFolders: folderCount,
    totalSizeBytes,
    breakdown,
  };
}

function classifyBySize(sizeBytes: number): { bucket: string; order: number; reason: string } {
  const MB = 1024 * 1024;
  if (sizeBytes >= 100 * MB) {
    return { bucket: 'Buyuk_Dosyalar_100MB_Ustu', order: 1, reason: 'Boyut >= 100 MB' };
  }
  if (sizeBytes >= 10 * MB) {
    return { bucket: 'Orta_Dosyalar_10_100MB', order: 2, reason: 'Boyut 10–100 MB' };
  }
  if (sizeBytes >= 1 * MB) {
    return { bucket: 'Standart_Dosyalar_1_10MB', order: 3, reason: 'Boyut 1–10 MB' };
  }
  return { bucket: 'Kucuk_Dosyalar_1MB_Alti', order: 4, reason: 'Boyut < 1 MB' };
}

function sanitizeRuleBucketName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.{2,}/g, '_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..' || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

const DAY_MS = 86_400_000;
const MB_BYTES = 1024 * 1024;
const MAX_NAME_PATTERN_LEN = 120;

function matchesNamePattern(fileName: string, rawPattern: string): boolean {
  const pattern = rawPattern.trim();
  if (!pattern || pattern.length > MAX_NAME_PATTERN_LEN || pattern.includes('\0')) return false;

  const regexLiteral = /^\/(.+)\/([a-z]*)$/.exec(pattern);
  if (regexLiteral) {
    const [, body, rawFlags] = regexLiteral;
    if (!body || !isSafeRegexPattern(body, MAX_NAME_PATTERN_LEN)) return false;
    if (/[^iu]/.test(rawFlags)) return false;
    try {
      const re = new RegExp(body, rawFlags);
      return re.test(fileName);
    } catch {
      return false;
    }
  }

  const collapsed = pattern.replace(/\*+/g, '*');
  const escapedGlob = collapsed
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try {
    const re = new RegExp(`^${escapedGlob}$`, 'i');
    return re.test(fileName);
  } catch {
    return false;
  }
}

export function matchesCustomFolderRule(
  file: { name: string; ext: string; sizeBytes: number; mtimeMs: number },
  rule: CustomFolderRule,
  nowMs = Date.now()
): boolean {
  if (!rule.enabled) return false;

  const normalizedExts = Array.isArray(rule.extensions)
    ? rule.extensions
        .map((e) => (typeof e === 'string' ? e.toLowerCase().replace(/^\./, '').trim() : ''))
        .filter(Boolean)
    : [];
  const rawPattern = typeof rule.namePattern === 'string' ? rule.namePattern.trim() : '';
  const minAgeDays =
    typeof rule.minAgeDays === 'number' && Number.isFinite(rule.minAgeDays) && rule.minAgeDays > 0
      ? rule.minAgeDays
      : 0;
  const minSizeMb =
    typeof rule.minSizeMb === 'number' && Number.isFinite(rule.minSizeMb) && rule.minSizeMb > 0
      ? rule.minSizeMb
      : 0;

  // Rule must have at least one active criterion
  if (normalizedExts.length === 0 && !rawPattern && minAgeDays <= 0 && minSizeMb <= 0) {
    return false;
  }

  if (normalizedExts.length > 0) {
    const cleanExt = (file.ext || '').toLowerCase().replace(/^\./, '').trim();
    if (!normalizedExts.includes(cleanExt)) return false;
  }

  if (rawPattern) {
    if (!matchesNamePattern(file.name, rawPattern)) return false;
  }

  if (minAgeDays > 0) {
    if (!Number.isFinite(file.mtimeMs) || nowMs - file.mtimeMs < minAgeDays * DAY_MS) {
      return false;
    }
  }

  if (minSizeMb > 0) {
    if (!Number.isFinite(file.sizeBytes) || file.sizeBytes < minSizeMb * MB_BYTES) {
      return false;
    }
  }

  return true;
}

function buildCustomRuleReason(file: ScannedFile, rule: CustomFolderRule): string {
  const details: string[] = [];
  if (Array.isArray(rule.extensions) && rule.extensions.length > 0 && file.extension) {
    details.push(`.${file.extension}`);
  }
  const pattern = typeof rule.namePattern === 'string' ? rule.namePattern.trim() : '';
  if (pattern) {
    details.push(`desen: ${pattern}`);
  }
  if (typeof rule.minAgeDays === 'number' && Number.isFinite(rule.minAgeDays) && rule.minAgeDays > 0) {
    details.push(`>= ${rule.minAgeDays} gün`);
  }
  if (typeof rule.minSizeMb === 'number' && Number.isFinite(rule.minSizeMb) && rule.minSizeMb > 0) {
    details.push(`>= ${rule.minSizeMb} MB`);
  }
  return details.length > 0 ? `Özel kural: ${details.join(', ')}` : 'Özel kural eşleşti';
}

function classifyByCustomRules(
  file: ScannedFile,
  rules: CustomFolderRule[],
  nowMs: number
): { bucket: string; order: number; reason: string } {
  let idx = 1;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (
      matchesCustomFolderRule(
        {
          name: file.name,
          ext: file.extension,
          sizeBytes: file.sizeBytes,
          mtimeMs: file.mtimeMs,
        },
        rule,
        nowMs
      )
    ) {
      return {
        bucket: sanitizeRuleBucketName(rule.folderName, `Kural_${idx}`),
        order: idx,
        reason: buildCustomRuleReason(file, rule),
      };
    }
    idx++;
  }
  return { bucket: 'Diger', order: 99, reason: 'Özel kural eşleşmedi' };
}

const DOMAIN_ORDER: Record<FileDomainCategory, number> = {
  Belgeler: 1,
  Gorseller: 2,
  Tasarim_ve_3D: 3,
  Videolar: 4,
  Ses: 5,
  Kod_ve_Veri: 6,
  Arsivler: 7,
  Kurulumlar: 8,
  E_Kitaplar: 9,
  Kisayollar: 10,
  Diger: 11,
};

export async function buildFolderPlan(
  folderPath: string,
  options: FolderAnalyzeOptions
): Promise<OrganizePlan> {
  const { files } = await scanFilesInFolder(folderPath, options.includeSubfolders);

  // Pre-count extensions if grouping rare extensions
  const extCounts = new Map<string, number>();
  if (options.mode === 'by-extension') {
    for (const f of files) {
      const k = f.extension || '_uzantisiz';
      extCounts.set(k, (extCounts.get(k) ?? 0) + 1);
    }
  }

  const moves: PlannedMove[] = [];
  const skipped: Array<{ name: string; fullPath: string; reason: string }> = [];
  const bucketMap = new Map<string, { count: number; totalSizeBytes: number; items: string[] }>();
  const targetDirEntriesCache = new Map<string, Set<string>>();
  const reservedTargets = new Set<string>();
  const nowMs = Date.now();

  async function getTargetDirExistingNames(dir: string): Promise<Set<string>> {
    const key = dir.toLowerCase();
    const cached = targetDirEntriesCache.get(key);
    if (cached) return cached;
    const set = new Set<string>();
    try {
      const entries = await fs.readdir(dir);
      for (const e of entries) set.add(e.toLowerCase());
    } catch {
      // target dir does not exist yet
    }
    targetDirEntriesCache.set(key, set);
    return set;
  }

  for (const file of files) {
    let bucket = 'Diger';
    let order = 11;
    let reason = '';

    switch (options.mode) {
      case 'by-extension': {
        const key = file.extension || '_uzantisiz';
        const count = extCounts.get(key) ?? 0;
        if (options.groupRareExtensions && count < 2) {
          bucket = 'Diger_Uzantilar';
          order = 99;
          reason = `Tekil uzantı (.${file.extension || 'yok'})`;
        } else {
          bucket = file.extension ? file.extension.toUpperCase() : 'Uzantisiz';
          order = 1;
          reason = `Uzantı grubu (.${file.extension || 'yok'})`;
        }
        break;
      }
      case 'by-date': {
        const d = new Date(file.modifiedAt);
        const ym = Number.isNaN(d.getTime())
          ? 'Bilinmeyen_Tarih'
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        bucket = ym;
        order = 1;
        reason = `Tarih: ${ym}`;
        break;
      }
      case 'by-size': {
        const s = classifyBySize(file.sizeBytes);
        bucket = s.bucket;
        order = s.order;
        reason = s.reason;
        break;
      }
      case 'custom-rules': {
        const r = classifyByCustomRules(file, options.customRules ?? [], nowMs);
        bucket = r.bucket;
        order = r.order;
        reason = r.reason;
        break;
      }
      case 'smart-category':
      default: {
        const domain = categorizeFileExtension(file.extension);
        bucket = domain;
        order = DOMAIN_ORDER[domain];
        reason = `Akıllı kategori (.${file.extension || 'yok'})`;
        break;
      }
    }

    const usePrefix =
      options.prefixNumbers && (options.mode === 'smart-category' || options.mode === 'by-size');
    const finalBucket = usePrefix ? `${String(order).padStart(2, '0')}_${bucket}` : bucket;

    const targetDir = path.join(folderPath, finalBucket);
    const targetPath = path.join(targetDir, file.name);

    // Skip if file is already inside exact target directory
    if (path.dirname(file.fullPath).toLowerCase() === targetDir.toLowerCase()) {
      skipped.push({ name: file.name, fullPath: file.fullPath, reason: 'Zaten hedef klasörde' });
      continue;
    }

    // Preview collision rename so user knows before applying that existing files won't be overwritten
    const existingNames = await getTargetDirExistingNames(targetDir);
    let collisionRename: string | undefined;
    let candidateName = file.name;
    let candidatePath = targetPath;
    if (existingNames.has(candidateName.toLowerCase()) || reservedTargets.has(candidatePath.toLowerCase())) {
      const parsed = path.parse(file.name);
      let counter = 1;
      do {
        candidateName = `${parsed.name} (${counter})${parsed.ext}`;
        candidatePath = path.join(targetDir, candidateName);
        counter++;
      } while (
        existingNames.has(candidateName.toLowerCase()) ||
        reservedTargets.has(candidatePath.toLowerCase())
      );
      collisionRename = candidateName;
    }
    reservedTargets.add(candidatePath.toLowerCase());

    moves.push({
      id: `fmv-${moves.length + 1}`,
      sourcePath: file.fullPath,
      targetDir,
      targetPath: candidatePath,
      fileName: file.name,
      bucket: finalBucket,
      sizeBytes: file.sizeBytes,
      isDirectory: false,
      reason,
      enabled: true,
      collisionRename,
    });

    const b = bucketMap.get(finalBucket) ?? { count: 0, totalSizeBytes: 0, items: [] };
    b.count++;
    b.totalSizeBytes += file.sizeBytes;
    b.items.push(file.name);
    bucketMap.set(finalBucket, b);
  }

  const buckets = Array.from(bucketMap.entries())
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  const modeNames: Record<FolderAnalyzeOptions['mode'], string> = {
    'smart-category': 'Akıllı Kategori',
    'by-extension': 'Uzantıya Göre',
    'by-date': 'Tarihe Göre',
    'by-size': 'Boyuta Göre',
    'custom-rules': 'Özel Kurallar',
  };

  return {
    rootPath: folderPath,
    patternId: options.mode,
    patternName: modeNames[options.mode],
    moves,
    skipped,
    buckets,
    totalFiles: moves.length,
    totalSizeBytes: moves.reduce((sum, m) => sum + m.sizeBytes, 0),
  };
}
