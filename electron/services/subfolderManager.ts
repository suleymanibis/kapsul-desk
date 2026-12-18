import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ApplyPlanResult,
  BulkRenameOptions,
  BulkRenamePreviewItem,
  BulkRenameResult,
  HistoryTransaction,
  OrganizePlan,
  PlannedMove,
  SubfolderCategoryGroup,
  SubfolderEntry,
} from '../../shared/types';
import { categorizeFileExtension } from './categorizer';
import { applyPlannedMoves } from './moveExecutor';
import { appendHistoryTransaction } from './storageService';

const SKIPPED_SUBFOLDER_NAMES = new Set([
  '.git',
  'node_modules',
  '.vscode',
  '.idea',
  '__pycache__',
  '.venv',
  '$recycle.bin',
  'system volume information',
]);

const AUTO_GROUP_NAMES = new Set([
  'projeler_ve_kod',
  'medya_ve_tasarim',
  'belgeler',
  'oyun_ve_uygulama',
  'arsiv_ve_yedek',
  'bos_klasorler',
  'diger',
]);

const INVALID_WIN_NAME_RE = /[<>:"/\\|?*\x00-\x1f]/;

export function sanitizeFolderName(raw: string): string {
  return raw.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.+$/, '').trim();
}

export function validateNewFolderName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Klasör adı boş olamaz.';
  if (trimmed === '.' || trimmed === '..') return 'Geçersiz klasör adı.';
  if (INVALID_WIN_NAME_RE.test(trimmed)) {
    return 'Klasör adında < > : " / \\ | ? * karakterleri kullanılamaz.';
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(trimmed)) {
    return 'Windows tarafından ayrılmış sistem adı kullanılamaz.';
  }
  return null;
}

function classifySubfolder(
  name: string,
  fileCount: number,
  subfolderCount: number,
  domainCounts: Map<string, number>,
  hasProjectMarker: boolean
): SubfolderCategoryGroup {
  if (fileCount === 0 && subfolderCount === 0) {
    return 'Bos_Klasorler';
  }

  const lower = name.toLocaleLowerCase('tr-TR');
  if (hasProjectMarker || /(proje|project|kod|code|repo|dev\b|geliştir|gelistir|src\b|app\b)/i.test(lower)) {
    return 'Projeler_ve_Kod';
  }
  if (/(oyun|game|steam|epic|mod\b|save)/i.test(lower)) {
    return 'Oyun_ve_Uygulama';
  }
  if (/(foto|resim|gorsel|görsel|video|film|müzik|muzik|ses|tasarım|tasarim|media|medya|render)/i.test(lower)) {
    return 'Medya_ve_Tasarim';
  }
  if (/(belge|doküman|dokuman|pdf|not|ders|okul|iş|fatura|ofis|office|doc)/i.test(lower)) {
    return 'Belgeler';
  }
  if (/(arşiv|arsiv|yedek|backup|old|eski|zip)/i.test(lower)) {
    return 'Arsiv_ve_Yedek';
  }

  // Fallback: inspect dominant file types inside folder
  let topDomain = '';
  let topCount = 0;
  for (const [domain, count] of domainCounts.entries()) {
    if (count > topCount) {
      topDomain = domain;
      topCount = count;
    }
  }

  switch (topDomain) {
    case 'Kod_ve_Veri':
      return 'Projeler_ve_Kod';
    case 'Gorseller':
    case 'Videolar':
    case 'Ses':
    case 'Tasarim_ve_3D':
      return 'Medya_ve_Tasarim';
    case 'Belgeler':
    case 'E_Kitaplar':
      return 'Belgeler';
    case 'Kurulumlar':
    case 'Kisayollar':
      return 'Oyun_ve_Uygulama';
    case 'Arsivler':
      return 'Arsiv_ve_Yedek';
    default:
      return 'Diger';
  }
}

async function inspectSingleSubfolder(dirPath: string, name: string): Promise<SubfolderEntry> {
  let fileCount = 0;
  let subfolderCount = 0;
  let totalSizeBytes = 0;
  let hasProjectMarker = false;
  const domainCounts = new Map<string, number>();
  let visited = 0;
  const MAX_ITEMS = 400;

  async function walk(cur: string, depth: number): Promise<void> {
    if (visited >= MAX_ITEMS) return;
    let entries;
    try {
      entries = await fs.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (visited >= MAX_ITEMS) break;
      if (entry.isSymbolicLink()) continue;
      visited++;
      const lower = entry.name.toLowerCase();

      if (
        lower === '.git' ||
        lower === 'package.json' ||
        lower === 'cargo.toml' ||
        lower === 'pyproject.toml' ||
        lower === 'pom.xml' ||
        lower.endsWith('.sln') ||
        lower.endsWith('.csproj')
      ) {
        hasProjectMarker = true;
      }

      if (entry.isDirectory()) {
        if (depth === 0) subfolderCount++;
        if (depth < 1 && !SKIPPED_SUBFOLDER_NAMES.has(lower)) {
          await walk(path.join(cur, entry.name), depth + 1);
        }
      } else if (entry.isFile()) {
        fileCount++;
        const ext = path.extname(entry.name).toLowerCase().replace(/^\./, '');
        const domain = categorizeFileExtension(ext);
        domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
        try {
          const st = await fs.stat(path.join(cur, entry.name));
          totalSizeBytes += st.size;
        } catch {
          // ignore
        }
      }
    }
  }

  let modifiedAt = new Date().toISOString();
  try {
    const stat = await fs.stat(dirPath);
    modifiedAt = stat.mtime.toISOString();
  } catch {
    // ignore
  }

  await walk(dirPath, 0);

  return {
    name,
    fullPath: dirPath,
    fileCount,
    subfolderCount,
    totalSizeBytes,
    modifiedAt,
    dominantGroup: classifySubfolder(name, fileCount, subfolderCount, domainCounts, hasProjectMarker),
  };
}

export async function listSubfolders(parentDir: string): Promise<SubfolderEntry[]> {
  let entries;
  try {
    entries = await fs.readdir(parentDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs = entries.filter(
    (e) =>
      !e.isSymbolicLink() &&
      e.isDirectory() &&
      !e.name.startsWith('.') &&
      !SKIPPED_SUBFOLDER_NAMES.has(e.name.toLowerCase())
  );

  const inspected = await Promise.all(
    dirs.map((d) => inspectSingleSubfolder(path.join(parentDir, d.name), d.name))
  );

  return inspected.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

function applyCaseTransform(input: string, mode: BulkRenameOptions['caseMode']): string {
  switch (mode) {
    case 'lower':
      return input.toLocaleLowerCase('tr-TR');
    case 'upper':
      return input.toLocaleUpperCase('tr-TR');
    case 'title':
      return input
        .split(/(\s+|[_-]+)/)
        .map((part) => {
          if (!part || /^(\s+|[_-]+)$/.test(part)) return part;
          return part[0].toLocaleUpperCase('tr-TR') + part.slice(1).toLocaleLowerCase('tr-TR');
        })
        .join('');
    case 'slug': {
      const trMap: Record<string, string> = {
        ç: 'c', Ç: 'c', ğ: 'g', Ğ: 'g', ı: 'i', İ: 'i', ö: 'o', Ö: 'o', ş: 's', Ş: 's', ü: 'u', Ü: 'u',
      };
      return input
        .split('')
        .map((ch) => trMap[ch] ?? ch)
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    }
    case 'keep':
    default:
      return input;
  }
}

export function previewBulkRename(
  folders: Array<{ fullPath: string; name: string }>,
  options: BulkRenameOptions,
  allSiblingNames?: string[]
): BulkRenamePreviewItem[] {
  const batchOldLower = new Set(folders.map((f) => f.name.toLowerCase()));
  const unselectedSiblingLower = new Set(
    (allSiblingNames ?? [])
      .map((n) => n.toLowerCase())
      .filter((n) => !batchOldLower.has(n))
  );

  const seenLower = new Set<string>();
  const rawResults = folders.map((f, idx) => {
    let next = f.name;
    if (options.findText) {
      next = next.split(options.findText).join(options.replaceText ?? '');
    }
    next = applyCaseTransform(next, options.caseMode);
    if (options.prefix) next = `${options.prefix}${next}`;
    if (options.suffix) next = `${next}${options.suffix}`;
    if (options.addNumbering) {
      const num = String(idx + 1).padStart(2, '0');
      next = `${num}_${next}`;
    }
    next = sanitizeFolderName(next) || f.name;
    return {
      fullPath: f.fullPath,
      oldName: f.name,
      newName: next,
      changed: next !== f.name,
      conflict: false,
    };
  });

  // Detect duplicate target names within the batch AND collisions with unselected siblings
  const countMap = new Map<string, number>();
  for (const item of rawResults) {
    const k = item.newName.toLowerCase();
    countMap.set(k, (countMap.get(k) ?? 0) + 1);
  }
  for (const item of rawResults) {
    const k = item.newName.toLowerCase();
    if (
      (countMap.get(k) ?? 0) > 1 ||
      seenLower.has(k) ||
      (item.changed && unselectedSiblingLower.has(k))
    ) {
      item.conflict = true;
    }
    seenLower.add(k);
  }

  return rawResults;
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function renameSubfoldersBatch(params: {
  parentDir: string;
  items: Array<{ fullPath: string; newName: string }>;
  label?: string;
}): Promise<BulkRenameResult> {
  const transactionId = `tx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const executed: Array<{ from: string; to: string }> = [];
  const errors: Array<{ path: string; message: string }> = [];

  interface PendingRename {
    from: string;
    to: string;
    dir: string;
    newName: string;
    tempPath?: string;
  }

  const pending: PendingRename[] = [];
  const pendingSourceLower = new Set<string>();
  const pendingTargetLower = new Set<string>();

  for (const item of params.items) {
    const errMsg = validateNewFolderName(item.newName);
    if (errMsg) {
      errors.push({ path: item.fullPath, message: errMsg });
      continue;
    }
    const dir = path.dirname(item.fullPath);
    const trimmed = item.newName.trim();
    const targetPath = path.join(dir, trimmed);
    if (targetPath === item.fullPath) continue;
    pending.push({ from: item.fullPath, to: targetPath, dir, newName: trimmed });
    pendingSourceLower.add(item.fullPath.toLowerCase());
    pendingTargetLower.add(targetPath.toLowerCase());
  }

  // Phase 1: Stage any case-only or chained/cyclic renames (e.g. 01->02, 02->03 or A<->B) to unique temp paths
  const staged: PendingRename[] = [];
  for (const op of pending) {
    const fromLower = op.from.toLowerCase();
    const targetLower = op.to.toLowerCase();
    const isCaseOnly = targetLower === fromLower;
    const isChained = pendingSourceLower.has(targetLower) || pendingTargetLower.has(fromLower);

    if (!isCaseOnly && !pendingSourceLower.has(targetLower) && (await pathExists(op.to))) {
      errors.push({
        path: op.from,
        message: `"${op.newName}" adında bir öğe zaten mevcut.`,
      });
      continue;
    }

    if (isCaseOnly || isChained) {
      const tempPath = path.join(op.dir, `.kapsul-tmp-${crypto.randomBytes(4).toString('hex')}`);
      try {
        await fs.rename(op.from, tempPath);
        op.tempPath = tempPath;
        staged.push(op);
      } catch (err) {
        errors.push({
          path: op.from,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      staged.push(op);
    }
  }

  // Phase 2: Move each item to its final target path
  for (const op of staged) {
    const sourceNow = op.tempPath || op.from;
    try {
      if (await pathExists(op.to)) {
        // Restore temp hop if final slot unexpectedly exists
        if (op.tempPath) {
          await fs.rename(op.tempPath, op.from).catch(() => {});
        }
        errors.push({
          path: op.from,
          message: `"${op.newName}" adında bir öğe zaten mevcut.`,
        });
        continue;
      }
      await fs.rename(sourceNow, op.to);
      executed.push({ from: op.from, to: op.to });
    } catch (err) {
      if (op.tempPath) {
        await fs.rename(op.tempPath, op.from).catch(() => {});
      }
      errors.push({
        path: op.from,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (executed.length > 0) {
    const tx: HistoryTransaction = {
      id: transactionId,
      kind: 'folder',
      label:
        params.label ||
        (executed.length === 1
          ? `Klasör Adı: ${path.basename(executed[0].from)} -> ${path.basename(executed[0].to)}`
          : `Toplu Klasör Yeniden Adlandırma (${executed.length})`),
      rootPath: params.parentDir,
      createdAt: new Date().toISOString(),
      undone: false,
      moves: executed,
      createdDirs: [],
    };
    await appendHistoryTransaction(tx);
  }

  return {
    transactionId,
    renamedCount: executed.length,
    failedCount: errors.length,
    errors,
  };
}

export async function createSubfolder(parentDir: string, folderName: string): Promise<{ path: string }> {
  const errMsg = validateNewFolderName(folderName);
  if (errMsg) throw new Error(errMsg);
  const fullPath = path.join(parentDir, folderName.trim());
  if (await pathExists(fullPath)) {
    throw new Error(`"${folderName.trim()}" adında klasör zaten var.`);
  }
  await fs.mkdir(fullPath, { recursive: true });
  return { path: fullPath };
}

export async function moveSubfoldersToDestination(params: {
  parentDir: string;
  sourcePaths: string[];
  destinationDir: string;
  label?: string;
}): Promise<ApplyPlanResult> {
  const destResolved = path.resolve(params.destinationDir);
  const validMoves: PlannedMove[] = [];

  for (const src of params.sourcePaths) {
    const srcResolved = path.resolve(src);
    const srcLower = srcResolved.toLowerCase();
    const destLower = destResolved.toLowerCase();

    if (destLower === srcLower || destLower.startsWith(srcLower + path.sep)) {
      throw new Error(`"${path.basename(src)}" klasörü kendi içine taşınamaz.`);
    }
    if (path.dirname(srcResolved).toLowerCase() === destLower) {
      continue;
    }

    const name = path.basename(srcResolved);
    validMoves.push({
      id: `submv-${validMoves.length + 1}`,
      sourcePath: srcResolved,
      targetDir: destResolved,
      targetPath: path.join(destResolved, name),
      fileName: name,
      bucket: path.basename(destResolved),
      sizeBytes: 0,
      isDirectory: true,
      reason: 'Alt klasör taşıma',
      enabled: true,
    });
  }

  return applyPlannedMoves({
    kind: 'folder',
    label:
      params.label ||
      `Alt Klasör Taşıma (${validMoves.length} -> ${path.basename(destResolved)})`,
    rootPath: params.parentDir,
    moves: validMoves,
  });
}

const SUBFOLDER_GROUP_ORDER: Record<SubfolderCategoryGroup, number> = {
  Projeler_ve_Kod: 1,
  Medya_ve_Tasarim: 2,
  Belgeler: 3,
  Oyun_ve_Uygulama: 4,
  Arsiv_ve_Yedek: 5,
  Bos_Klasorler: 6,
  Diger: 7,
};

export function buildSubfolderAutoGroupPlan(
  parentDir: string,
  subfolders: SubfolderEntry[],
  prefixNumbers: boolean
): OrganizePlan {
  const moves: PlannedMove[] = [];
  const skipped: Array<{ name: string; fullPath: string; reason: string }> = [];
  const bucketMap = new Map<string, { count: number; totalSizeBytes: number; items: string[] }>();

  for (const sub of subfolders) {
    const stripped = sub.name.replace(/^\d{2}_/, '').toLowerCase();
    if (AUTO_GROUP_NAMES.has(stripped)) {
      skipped.push({
        name: sub.name,
        fullPath: sub.fullPath,
        reason: 'Zaten üst kategori klasörü',
      });
      continue;
    }

    const order = SUBFOLDER_GROUP_ORDER[sub.dominantGroup];
    const bucket = prefixNumbers
      ? `${String(order).padStart(2, '0')}_${sub.dominantGroup}`
      : sub.dominantGroup;
    const targetDir = path.join(parentDir, bucket);

    moves.push({
      id: `sgmv-${moves.length + 1}`,
      sourcePath: sub.fullPath,
      targetDir,
      targetPath: path.join(targetDir, sub.name),
      fileName: sub.name,
      bucket,
      sizeBytes: sub.totalSizeBytes,
      isDirectory: true,
      reason: `İçerik analizi (${sub.fileCount} dosya)`,
      enabled: true,
    });

    const b = bucketMap.get(bucket) ?? { count: 0, totalSizeBytes: 0, items: [] };
    b.count++;
    b.totalSizeBytes += sub.totalSizeBytes;
    b.items.push(sub.name);
    bucketMap.set(bucket, b);
  }

  const buckets = Array.from(bucketMap.entries())
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  return {
    rootPath: parentDir,
    patternId: 'subfolder-auto-group',
    patternName: 'Alt Klasör Akıllı Gruplama',
    moves,
    skipped,
    buckets,
    totalFiles: moves.length,
    totalSizeBytes: moves.reduce((s, m) => s + m.sizeBytes, 0),
  };
}
