import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AppLanguage,
  DesktopGroupItem,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
  SystemDesktopIconId,
} from '../../shared/types';
import { DESKTOP_GROUP_COLORS, DESKTOP_GROUP_TEMPLATES } from '../../shared/groupTemplates';
import {
  pickNonOverlappingGroupCoords,
  resolveDesktopGroupReflow,
  resolveGroupDragPosition,
  resolveGroupResize,
  type LayoutWorkArea,
} from '../../shared/groupLayoutEngine';
import { getDataDir, loadUserData, updateDesktopGroups } from './storageService';
import { getDesktopPaths } from './desktopOrganizer';
import { classifyDesktopIcon } from './zonePlanner';
import {
  getSystemIconLabel,
  readVisibleSystemDesktopIcons,
  setSystemDesktopIconsHidden,
  SYSTEM_ICON_BY_ID,
} from './systemDesktopIcons';

const execFileAsync = promisify(execFile);

export const MAX_DESKTOP_GROUPS = 5;
export const GROUP_HEADER_HEIGHT = 36;
const IGNORED_DESKTOP_NAMES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);

// Runtime-only set of unlocked password-protected group IDs (always resets locked on app boot)
const unlockedGroupIds = new Set<string>();

export function hashGroupPassword(
  password: string,
  saltHex?: string
): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return { hash, salt };
}

export function verifyGroupPassword(password: string, hashHex: string, saltHex: string): boolean {
  if (!password || !hashHex || !saltHex) return false;
  try {
    const derived = crypto.scryptSync(password, saltHex, 32);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function isGroupPasswordLocked(
  group: Pick<DesktopGroupWindow, 'id' | 'passwordProtected'>
): boolean {
  return Boolean(group.passwordProtected) && !unlockedGroupIds.has(group.id);
}

export function sanitizeDesktopGroupsForRenderer(
  groups: DesktopGroupWindow[]
): DesktopGroupWindow[] {
  return groups.map((g) => {
    const lockedByPassword = isGroupPasswordLocked(g);
    const { passwordHash: _h, passwordSalt: _s, ...safe } = g;
    if (lockedByPassword) {
      return {
        ...safe,
        passwordProtected: true,
        isPasswordLocked: true,
        hiddenItemCount: g.items.length,
        items: [],
      };
    }
    return {
      ...safe,
      passwordProtected: Boolean(g.passwordProtected),
      isPasswordLocked: false,
      hiddenItemCount: 0,
    };
  });
}

export function isPathInsideLockedGroup(itemPath: string, groups: DesktopGroupWindow[]): boolean {
  if (!itemPath) return false;
  const targetNorm = itemPath.startsWith('system://')
    ? itemPath.toLowerCase()
    : normalizePathKey(itemPath);
  for (const g of groups) {
    if (!isGroupPasswordLocked(g)) continue;
    const vaultDir = normalizePathKey(path.join(getDesktopVaultDir(), g.id));
    if (!itemPath.startsWith('system://') && (targetNorm === vaultDir || targetNorm.startsWith(`${vaultDir}${path.sep}`))) {
      return true;
    }
    for (const it of g.items) {
      const cur = it.currentPath.startsWith('system://')
        ? it.currentPath.toLowerCase()
        : normalizePathKey(it.currentPath);
      if (cur === targetNorm) return true;
    }
  }
  return false;
}

export function resetUnlockedDesktopGroups(): void {
  unlockedGroupIds.clear();
}

export async function setDesktopGroupPassword(params: {
  groupId: string;
  newPassword: string;
  currentPassword?: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }> {
  const cleanNew = (params.newPassword || '').trim();
  if (cleanNew.length < 3 || cleanNew.length > 64) {
    return {
      ok: false,
      error:
        params.lang === 'en'
          ? 'Password must be between 3 and 64 characters.'
          : 'Şifre 3 ile 64 karakter arasında olmalıdır.',
      groups: await listDesktopGroups(),
    };
  }

  let errMsg: string | undefined;
  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === params.groupId);
    if (!target) {
      errMsg = params.lang === 'en' ? 'Group not found.' : 'Grup bulunamadı.';
      return prev;
    }
    if (target.passwordProtected && target.passwordHash && target.passwordSalt) {
      if (!verifyGroupPassword((params.currentPassword || '').trim(), target.passwordHash, target.passwordSalt)) {
        errMsg = params.lang === 'en' ? 'Current password is incorrect.' : 'Mevcut şifre yanlış.';
        return prev;
      }
    }
    const { hash, salt } = hashGroupPassword(cleanNew);
    unlockedGroupIds.add(target.id);
    return prev.map((g) =>
      g.id === target.id
        ? {
            ...g,
            passwordProtected: true,
            passwordHash: hash,
            passwordSalt: salt,
            updatedAt: new Date().toISOString(),
          }
        : g
    );
  });

  return { ok: !errMsg, error: errMsg, groups };
}

export async function removeDesktopGroupPassword(params: {
  groupId: string;
  currentPassword: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }> {
  let errMsg: string | undefined;
  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === params.groupId);
    if (!target) {
      errMsg = params.lang === 'en' ? 'Group not found.' : 'Grup bulunamadı.';
      return prev;
    }
    if (!target.passwordProtected || !target.passwordHash || !target.passwordSalt) {
      return prev;
    }
    if (!verifyGroupPassword((params.currentPassword || '').trim(), target.passwordHash, target.passwordSalt)) {
      errMsg = params.lang === 'en' ? 'Incorrect password.' : 'Şifre hatalı.';
      return prev;
    }
    unlockedGroupIds.delete(target.id);
    return prev.map((g) => {
      if (g.id !== target.id) return g;
      const { passwordHash: _h, passwordSalt: _s, ...rest } = g;
      return {
        ...rest,
        passwordProtected: false,
        updatedAt: new Date().toISOString(),
      };
    });
  });

  return { ok: !errMsg, error: errMsg, groups };
}

export async function unlockDesktopGroup(params: {
  groupId: string;
  password: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }> {
  const groups = await listDesktopGroups();
  const target = groups.find((g) => g.id === params.groupId);
  if (!target) {
    return {
      ok: false,
      error: params.lang === 'en' ? 'Group not found.' : 'Grup bulunamadı.',
      groups,
    };
  }
  if (!target.passwordProtected || !target.passwordHash || !target.passwordSalt) {
    return { ok: true, groups };
  }
  if (!verifyGroupPassword((params.password || '').trim(), target.passwordHash, target.passwordSalt)) {
    return {
      ok: false,
      error: params.lang === 'en' ? 'Incorrect password.' : 'Şifre hatalı.',
      groups,
    };
  }
  unlockedGroupIds.add(target.id);
  return { ok: true, groups };
}

export async function lockDesktopGroup(groupId: string): Promise<DesktopGroupWindow[]> {
  unlockedGroupIds.delete(groupId);
  return listDesktopGroups();
}

/**
 * Pure hit-test helper used when an item drag ends: returns true only when the final
 * cursor point lies inside screen workArea and strictly outside every group window box.
 */
export function isPointOutsideAllGroups(
  point: { x: number; y: number },
  workArea: { x: number; y: number; width: number; height: number },
  groups: Array<Pick<DesktopGroupWindow, 'x' | 'y' | 'width' | 'height' | 'collapsed'>>
): boolean {
  const relX = point.x - workArea.x;
  const relY = point.y - workArea.y;
  // Must be inside primary desktop work area (not on taskbar or off-screen)
  if (relX < 0 || relY < 0 || relX > workArea.width || relY > workArea.height) {
    return false;
  }
  for (const g of groups) {
    const effH = g.collapsed ? GROUP_HEADER_HEIGHT : g.height;
    if (relX >= g.x && relX <= g.x + g.width && relY >= g.y && relY <= g.y + effH) {
      return false;
    }
  }
  return true;
}

export function getDesktopVaultDir(): string {
  return path.join(getDataDir(), 'desktop-vault');
}

function normalizePathKey(p: string): string {
  return path.resolve(p).toLowerCase();
}

export function isDirectChildOfDir(filePath: string, parentDir: string): boolean {
  const parentNorm = path.resolve(parentDir).toLowerCase();
  const dirNorm = path.dirname(path.resolve(filePath)).toLowerCase();
  return dirNorm === parentNorm;
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function resolveNonCollidingPath(destDir: string, fileName: string, isDir: boolean): Promise<string> {
  let candidate = path.join(destDir, fileName);
  if (!(await pathExists(candidate))) return candidate;

  const ext = isDir ? '' : path.extname(fileName);
  const base = isDir ? fileName : fileName.slice(0, fileName.length - ext.length);
  for (let i = 1; i < 1000; i++) {
    candidate = path.join(destDir, `${base} (${i})${ext}`);
    if (!(await pathExists(candidate))) return candidate;
  }
  return path.join(destDir, `${base}-${crypto.randomBytes(2).toString('hex')}${ext}`);
}

async function moveEntrySafely(src: string, dest: string): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fs.rename(src, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV') {
      await fs.cp(src, dest, { recursive: true, preserveTimestamps: true });
      await fs.rm(src, { recursive: true, force: true });
      return;
    }
    throw err;
  }
}

/**
 * Batch-moves protected Public Desktop shortcuts (C:\Users\Public\Desktop) into the vault
 * via a single UAC prompt when standard non-elevated rename hits EPERM/EACCES.
 */
async function batchMoveElevated(pairs: Array<{ src: string; dest: string }>): Promise<Set<string>> {
  const moved = new Set<string>();
  if (pairs.length === 0) return moved;

  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const runId = crypto.randomBytes(4).toString('hex');
  const mapFile = path.join(dir, `kapsul-pubmove-${runId}.json`);
  const scriptFile = path.join(dir, `kapsul-pubmove-${runId}.ps1`);

  await fs.writeFile(mapFile, `\uFEFF${JSON.stringify(pairs)}`, 'utf-8');
  const childScript = `
$ErrorActionPreference = 'SilentlyContinue'
$items = Get-Content -LiteralPath '${mapFile.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($it in @($items)) {
  $destDir = Split-Path -Parent $it.dest
  if ($destDir -and -not (Test-Path -LiteralPath $destDir)) {
    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
  }
  Move-Item -LiteralPath $it.src -Destination $it.dest -Force
}
`;
  await fs.writeFile(scriptFile, `\uFEFF${childScript}`, 'utf-8');

  try {
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File','${scriptFile.replace(/'/g, "''")}') -Verb RunAs -Wait`,
      ],
      { timeout: 45000, windowsHide: true }
    );
    for (const pair of pairs) {
      if ((await pathExists(pair.dest)) && !(await pathExists(pair.src))) {
        moved.add(normalizePathKey(pair.src));
      }
    }
  } catch {
    // User cancelled UAC or elevation unavailable — keep items safe as references
  } finally {
    await fs.rm(mapFile, { force: true }).catch(() => {});
    await fs.rm(scriptFile, { force: true }).catch(() => {});
  }
  return moved;
}

/**
 * Computes non-overlapping default position for a new group window within screen workArea.
 */
function pickDefaultCoords(
  existing: DesktopGroupWindow[],
  workArea: { x: number; y: number; width: number; height: number },
  preferred?: { x?: number; y?: number; width?: number; height?: number; isScreenPoint?: boolean }
): { x: number; y: number; width: number; height: number } {
  const prefRelX =
    preferred?.x !== undefined
      ? preferred.isScreenPoint
        ? Math.round(preferred.x - workArea.x - 24)
        : Math.round(preferred.x)
      : undefined;
  const prefRelY =
    preferred?.y !== undefined
      ? preferred.isScreenPoint
        ? Math.round(preferred.y - workArea.y - 18)
        : Math.round(preferred.y)
      : undefined;
  return pickNonOverlappingGroupCoords(
    existing,
    { width: workArea.width, height: workArea.height },
    {
      x: prefRelX,
      y: prefRelY,
      width: preferred?.width,
      height: preferred?.height,
    }
  );
}

export async function listDesktopGroups(): Promise<DesktopGroupWindow[]> {
  const data = await loadUserData();
  // Prune any broken items whose currentPath no longer exists? Keep them safe unless explicitly removed
  return data.desktopGroups;
}

export async function createDesktopGroup(params: {
  title?: string;
  x?: number;
  y?: number;
  isScreenPoint?: boolean;
  width?: number;
  height?: number;
  color?: string;
  bgOpacity?: number;
  password?: string;
  workArea: { x: number; y: number; width: number; height: number };
  lang?: AppLanguage;
}): Promise<{ group: DesktopGroupWindow; groups: DesktopGroupWindow[] }> {
  let created!: DesktopGroupWindow;
  const cleanPwd = (params.password || '').trim();
  if (cleanPwd.length > 0 && (cleanPwd.length < 3 || cleanPwd.length > 64)) {
    throw new Error(
      params.lang === 'en'
        ? 'Password must be between 3 and 64 characters.'
        : 'Şifre 3 ile 64 karakter arasında olmalıdır.'
    );
  }
  const groups = await updateDesktopGroups((prev) => {
    if (prev.length >= MAX_DESKTOP_GROUPS) {
      throw new Error(
        params.lang === 'en'
          ? `Maximum ${MAX_DESKTOP_GROUPS} desktop group windows allowed.`
          : `Masaüstünde en fazla ${MAX_DESKTOP_GROUPS} grup penceresi oluşturulabilir.`
      );
    }
    const coords = pickDefaultCoords(prev, params.workArea, {
      x: params.x,
      y: params.y,
      isScreenPoint: params.isScreenPoint,
      width: params.width,
      height: params.height,
    });
    const color =
      params.color && /^#[0-9a-f]{6}$/i.test(params.color)
        ? params.color
        : DESKTOP_GROUP_COLORS[prev.length % DESKTOP_GROUP_COLORS.length];
    const now = new Date().toISOString();
    const defaultTitle =
      cleanPwd.length > 0
        ? params.lang === 'en'
          ? 'Private Vault'
          : 'Gizli Kasa'
        : params.lang === 'en'
          ? `Group ${prev.length + 1}`
          : `Grup ${prev.length + 1}`;
    const pwdData = cleanPwd.length > 0 ? hashGroupPassword(cleanPwd) : null;

    created = {
      id: `dgrp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title: (params.title?.trim() || defaultTitle).slice(0, 48),
      x: coords.x,
      y: coords.y,
      anchorX: coords.x,
      anchorY: coords.y,
      width: coords.width,
      height: coords.height,
      color,
      bgOpacity: Math.max(0.15, Math.min(0.95, Number(params.bgOpacity) || 0.72)),
      locked: false,
      collapsed: false,
      items: [],
      ...(pwdData
        ? {
            passwordProtected: true,
            passwordHash: pwdData.hash,
            passwordSalt: pwdData.salt,
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    };
    if (pwdData) {
      unlockedGroupIds.add(created.id);
    }
    return [...prev, created];
  });
  return { group: created, groups };
}

export async function updateDesktopGroupProps(
  groupId: string,
  patch: Partial<
    Pick<
      DesktopGroupWindow,
      'title' | 'x' | 'y' | 'width' | 'height' | 'color' | 'bgOpacity' | 'locked' | 'collapsed'
    >
  >,
  workArea?: LayoutWorkArea
): Promise<DesktopGroupWindow[]> {
  const bounds: LayoutWorkArea = {
    width: Math.max(400, Math.round(workArea?.width ?? 1920)),
    height: Math.max(300, Math.round(workArea?.height ?? 1032)),
  };

  return updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === groupId);
    if (!target) return prev;

    const isMove = patch.x !== undefined || patch.y !== undefined;
    const isResize = patch.width !== undefined || patch.height !== undefined;
    const isCollapseToggle = patch.collapsed !== undefined && patch.collapsed !== target.collapsed;
    const now = new Date().toISOString();

    let nextList = prev.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        title: patch.title !== undefined ? patch.title.trim().slice(0, 48) || g.title : g.title,
        color: patch.color && /^#[0-9a-f]{6}$/i.test(patch.color) ? patch.color : g.color,
        bgOpacity:
          patch.bgOpacity !== undefined && Number.isFinite(patch.bgOpacity)
            ? Math.max(0.15, Math.min(0.95, Number(patch.bgOpacity)))
            : g.bgOpacity,
        locked: patch.locked !== undefined ? Boolean(patch.locked) : g.locked,
        collapsed: patch.collapsed !== undefined ? Boolean(patch.collapsed) : g.collapsed,
        updatedAt: now,
      };
    });

    if (isMove) {
      const desiredX = patch.x !== undefined && Number.isFinite(patch.x) ? Math.round(patch.x) : target.x;
      const desiredY = patch.y !== undefined && Number.isFinite(patch.y) ? Math.round(patch.y) : target.y;
      const resolved = resolveGroupDragPosition(
        nextList,
        groupId,
        desiredX,
        desiredY,
        bounds,
        target.x,
        target.y,
        { gridSnap: false }
      );
      nextList = nextList.map((g) =>
        g.id === groupId
          ? {
              ...g,
              x: resolved.x,
              y: resolved.y,
              anchorX: resolved.x,
              anchorY: resolved.y,
            }
          : g
      );
    }

    if (isResize) {
      const desiredW =
        patch.width !== undefined && Number.isFinite(patch.width)
          ? Math.max(220, Math.round(patch.width))
          : target.width;
      const desiredH =
        patch.height !== undefined && Number.isFinite(patch.height)
          ? Math.max(150, Math.round(patch.height))
          : target.height;
      const resized = resolveGroupResize(nextList, groupId, desiredW, desiredH, bounds, {
        gridSnap: false,
      });
      nextList = resized.groups;
    } else if (isCollapseToggle) {
      nextList = resolveDesktopGroupReflow(nextList, bounds, groupId);
    }

    return nextList;
  });
}

/**
 * Restores a single vaulted item back to its original Desktop location (never loses files).
 */
async function restoreVaultedItemToDesktop(item: DesktopGroupItem): Promise<boolean> {
  if (item.storageMode !== 'vaulted') return true;
  if (!(await pathExists(item.currentPath))) return false;

  const targetDir = path.dirname(item.originalPath);
  const fileName = path.basename(item.originalPath);
  const dest = await resolveNonCollidingPath(targetDir, fileName, item.isDirectory);
  try {
    await moveEntrySafely(item.currentPath, dest);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // If originalPath was in Public Desktop and non-elevated restore hits EPERM/EACCES,
    // restore cleanly to User Desktop so the user immediately gets their icon back without losing it
    if (code === 'EPERM' || code === 'EACCES') {
      const userDesktop = getDesktopPaths().userDesktop;
      const fallbackDest = await resolveNonCollidingPath(userDesktop, fileName, item.isDirectory);
      await moveEntrySafely(item.currentPath, fallbackDest);
      return true;
    }
    throw err;
  }
}

/**
 * Adds dropped file/folder paths into a group at Grid Slot #1 (index 0).
 * Real Fences mode: items dropped from User Desktop OR Public Desktop are moved into the Kapsül
 * vault so there is strictly ONE icon (no duplicate on the desktop). Public Desktop shortcuts that
 * require admin permission trigger a single batched UAC move (and gracefully fall back to reference
 * if the user cancels UAC). Non-Desktop items are added as zero-move references.
 */
export async function addItemsToDesktopGroup(
  groupId: string,
  filePaths: string[],
  options?: {
    userDesktopOverride?: string;
    publicDesktopOverride?: string;
    insertAtStart?: boolean;
    allowElevatedPublicMove?: boolean;
  }
): Promise<{
  addedCount: number;
  skippedCount: number;
  groups: DesktopGroupWindow[];
}> {
  const desktopPaths = getDesktopPaths();
  const userDesktop = options?.userDesktopOverride || desktopPaths.userDesktop;
  const publicDesktop = options?.publicDesktopOverride ?? desktopPaths.publicDesktop;
  const insertAtStart = options?.insertAtStart !== false;
  const allowElevatedPublicMove = options?.allowElevatedPublicMove !== false;
  const vaultRoot = path.join(getDesktopVaultDir(), groupId);

  let addedCount = 0;
  let skippedCount = 0;

  const groups = await updateDesktopGroups(async (prev) => {
    const targetGroup = prev.find((g) => g.id === groupId);
    if (!targetGroup || isGroupPasswordLocked(targetGroup)) return prev;

    const existingKeys = new Set<string>();
    for (const g of prev) {
      for (const it of g.items) {
        existingKeys.add(normalizePathKey(it.currentPath));
        existingKeys.add(normalizePathKey(it.originalPath));
      }
    }

    const newlyAdded: DesktopGroupItem[] = [];
    const pendingPublicMoves: Array<{
      item: DesktopGroupItem;
      src: string;
      dest: string;
    }> = [];

    for (const rawPath of filePaths) {
      const cleanPath = rawPath?.trim();
      if (!cleanPath) continue;

      const resolved = path.resolve(cleanPath);
      const baseName = path.basename(resolved);
      if (!baseName || IGNORED_DESKTOP_NAMES.has(baseName.toLowerCase())) {
        skippedCount++;
        continue;
      }

      const normKey = normalizePathKey(resolved);
      if (existingKeys.has(normKey)) {
        skippedCount++;
        continue;
      }

      let stat;
      try {
        stat = await fs.stat(resolved);
      } catch {
        skippedCount++;
        continue;
      }

      const isDirectory = stat.isDirectory();
      const ext = isDirectory ? '' : path.extname(baseName).toLowerCase().replace(/^\./, '');
      const displayName =
        !isDirectory && (ext === 'lnk' || ext === 'url' || ext === 'appref-ms')
          ? path.parse(baseName).name
          : baseName;

      let currentPath = resolved;
      let storageMode: 'vaulted' | 'reference' = 'reference';
      const isUserDesktop = isDirectChildOfDir(resolved, userDesktop);
      const isPublicDesktop = Boolean(publicDesktop) && isDirectChildOfDir(resolved, publicDesktop);

      // Real Fences mode: move Desktop items (both User & Public Desktop) off Desktop into vault
      let deferredPublicDest: string | null = null;
      if (isUserDesktop || isPublicDesktop) {
        try {
          await fs.mkdir(vaultRoot, { recursive: true });
          const dest = await resolveNonCollidingPath(vaultRoot, baseName, isDirectory);
          await moveEntrySafely(resolved, dest);
          currentPath = dest;
          storageMode = 'vaulted';
        } catch (err) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (isPublicDesktop && allowElevatedPublicMove && (code === 'EPERM' || code === 'EACCES')) {
            await fs.mkdir(vaultRoot, { recursive: true });
            deferredPublicDest = await resolveNonCollidingPath(vaultRoot, baseName, isDirectory);
          }
          currentPath = resolved;
          storageMode = 'reference';
        }
      }

      const newItem: DesktopGroupItem = {
        id: `ditem-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        name: displayName,
        currentPath,
        originalPath: resolved,
        storageMode,
        isDirectory,
        extension: ext,
        addedAt: new Date().toISOString(),
      };

      if (deferredPublicDest) {
        pendingPublicMoves.push({ item: newItem, src: resolved, dest: deferredPublicDest });
      }

      existingKeys.add(normKey);
      existingKeys.add(normalizePathKey(currentPath));

      newlyAdded.push(newItem);
      addedCount++;
    }

    // If any Public Desktop shortcuts hit EPERM/EACCES, batch-move them in ONE single UAC prompt
    if (pendingPublicMoves.length > 0) {
      const elevatedMoved = await batchMoveElevated(
        pendingPublicMoves.map((p) => ({ src: p.src, dest: p.dest }))
      );
      for (const p of pendingPublicMoves) {
        if (elevatedMoved.has(normalizePathKey(p.src))) {
          p.item.currentPath = p.dest;
          p.item.storageMode = 'vaulted';
        }
      }
    }

    if (newlyAdded.length === 0) return prev;

    const now = new Date().toISOString();
    return prev.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        // Drop snaps automatically to Slot #1 (first position in grid)
        items: insertAtStart ? [...newlyAdded, ...g.items] : [...g.items, ...newlyAdded],
        collapsed: false,
        updatedAt: now,
      };
    });
  });

  return { addedCount, skippedCount, groups };
}

/**
 * Adds Windows System Desktop Icons (This PC, Control Panel, Recycle Bin, etc.) into a group
 * and hides their duplicate copies on the bare Windows Desktop via HKCU (zero admin needed).
 */
export async function addSystemIconsToDesktopGroup(
  groupId: string,
  iconIds: SystemDesktopIconId[],
  options?: { lang?: AppLanguage; hideOnDesktop?: boolean; insertAtStart?: boolean }
): Promise<{ addedCount: number; groups: DesktopGroupWindow[] }> {
  const lang = options?.lang ?? 'tr';
  const hideOnDesktop = options?.hideOnDesktop !== false;
  const insertAtStart = options?.insertAtStart !== false;
  const addedIds: SystemDesktopIconId[] = [];

  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === groupId);
    if (!target || isGroupPasswordLocked(target)) return prev;

    const existingSys = new Set<SystemDesktopIconId>();
    for (const g of prev) {
      for (const it of g.items) {
        if (it.storageMode === 'system' && it.systemIconId) {
          existingSys.add(it.systemIconId);
        }
      }
    }

    const newlyAdded: DesktopGroupItem[] = [];
    for (const id of iconIds) {
      const meta = SYSTEM_ICON_BY_ID.get(id);
      if (!meta || existingSys.has(id)) continue;
      existingSys.add(id);
      addedIds.push(id);
      newlyAdded.push({
        id: `dsys-${id}-${crypto.randomBytes(2).toString('hex')}`,
        name: getSystemIconLabel(id, lang),
        currentPath: `system://${id}`,
        originalPath: `::${meta.clsid}`,
        storageMode: 'system',
        systemIconId: id,
        isDirectory: false,
        extension: '',
        addedAt: new Date().toISOString(),
      });
    }

    if (newlyAdded.length === 0) return prev;

    const now = new Date().toISOString();
    return prev.map((g) =>
      g.id === groupId
        ? {
            ...g,
            items: insertAtStart ? [...newlyAdded, ...g.items] : [...g.items, ...newlyAdded],
            collapsed: false,
            updatedAt: now,
          }
        : g
    );
  });

  if (addedIds.length > 0 && hideOnDesktop) {
    await setSystemDesktopIconsHidden(addedIds, true);
  }

  return { addedCount: addedIds.length, groups };
}

/**
 * Prunes broken external reference items whose files were deleted outside Kapsül.
 * Vaulted and Windows system items are never pruned blindly.
 */
export async function refreshDesktopGroups(): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups(async (prev) => {
    const next: DesktopGroupWindow[] = [];
    for (const g of prev) {
      const validItems: DesktopGroupItem[] = [];
      for (const item of g.items) {
        if (item.storageMode === 'system' || item.storageMode === 'vaulted') {
          validItems.push(item);
          continue;
        }
        if (await pathExists(item.currentPath)) {
          validItems.push(item);
        }
      }
      next.push(
        validItems.length !== g.items.length
          ? { ...g, items: validItems, updatedAt: new Date().toISOString() }
          : g
      );
    }
    return next;
  });
}

/**
 * Removes an item from a group; if it was vaulted off Desktop or a hidden Windows System Icon,
 * restores it right back to the Windows Desktop!
 */
export async function removeItemFromDesktopGroup(
  groupId: string,
  itemId: string,
  options?: { syncSystemRegistry?: boolean }
): Promise<{ restoredToDesktop: boolean; groups: DesktopGroupWindow[] }> {
  let restoredToDesktop = false;
  let restoredSystemId: SystemDesktopIconId | null = null;
  const groups = await updateDesktopGroups(async (prev) => {
    const group = prev.find((g) => g.id === groupId);
    const item = group?.items.find((i) => i.id === itemId);
    if (!group || !item || isGroupPasswordLocked(group)) return prev;

    if (item.storageMode === 'vaulted') {
      try {
        restoredToDesktop = await restoreVaultedItemToDesktop(item);
      } catch {
        restoredToDesktop = false;
      }
    } else if (item.storageMode === 'system' && item.systemIconId) {
      restoredSystemId = item.systemIconId;
      restoredToDesktop = true;
    }

    const now = new Date().toISOString();
    return prev.map((g) =>
      g.id === groupId
        ? { ...g, items: g.items.filter((i) => i.id !== itemId), updatedAt: now }
        : g
    );
  });

  if (restoredSystemId && options?.syncSystemRegistry !== false) {
    await setSystemDesktopIconsHidden([restoredSystemId], false);
  }

  return { restoredToDesktop, groups };
}

/**
 * Moves an item between two groups (or reorders within the same group).
 */
export async function moveItemBetweenDesktopGroups(params: {
  fromGroupId: string;
  toGroupId: string;
  itemId: string;
  targetIndex?: number;
}): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups(async (prev) => {
    const srcGroup = prev.find((g) => g.id === params.fromGroupId);
    const dstGroup = prev.find((g) => g.id === params.toGroupId);
    if (!srcGroup || !dstGroup || isGroupPasswordLocked(srcGroup) || isGroupPasswordLocked(dstGroup)) {
      return prev;
    }
    const item = srcGroup.items.find((i) => i.id === params.itemId);
    if (!item) return prev;

    let movedItem = item;
    if (params.fromGroupId !== params.toGroupId && item.storageMode === 'vaulted') {
      try {
        const dstVault = path.join(getDesktopVaultDir(), params.toGroupId);
        await fs.mkdir(dstVault, { recursive: true });
        const dest = await resolveNonCollidingPath(
          dstVault,
          path.basename(item.currentPath),
          item.isDirectory
        );
        await moveEntrySafely(item.currentPath, dest);
        movedItem = { ...item, currentPath: dest };
      } catch {
        // keep current vault path if file is temporarily open
      }
    }

    const now = new Date().toISOString();
    if (params.fromGroupId === params.toGroupId) {
      const without = srcGroup.items.filter((i) => i.id !== params.itemId);
      const idx = Math.max(0, Math.min(without.length, params.targetIndex ?? 0));
      without.splice(idx, 0, movedItem);
      return prev.map((g) => (g.id === srcGroup.id ? { ...g, items: without, updatedAt: now } : g));
    }

    return prev.map((g) => {
      if (g.id === params.fromGroupId) {
        return { ...g, items: g.items.filter((i) => i.id !== params.itemId), updatedAt: now };
      }
      if (g.id === params.toGroupId) {
        const nextItems = [...g.items];
        const idx = Math.max(0, Math.min(nextItems.length, params.targetIndex ?? 0));
        nextItems.splice(idx, 0, movedItem);
        return { ...g, items: nextItems, collapsed: false, updatedAt: now };
      }
      return g;
    });
  });
}

/**
 * Deletes a group window and ALWAYS restores all vaulted items AND hidden Windows System Icons
 * back to the user's Desktop first.
 */
export async function deleteDesktopGroup(
  groupId: string,
  options?: { syncSystemRegistry?: boolean }
): Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }> {
  let restoredCount = 0;
  const systemIdsToRestore: SystemDesktopIconId[] = [];
  const groups = await updateDesktopGroups(async (prev) => {
    const target = prev.find((g) => g.id === groupId);
    if (!target) return prev;
    if (isGroupPasswordLocked(target)) {
      throw new Error('Şifreli grup kilitliyken silinemez. Önce şifreyi açın.');
    }
    unlockedGroupIds.delete(groupId);

    for (const item of target.items) {
      if (item.storageMode === 'vaulted') {
        try {
          if (await restoreVaultedItemToDesktop(item)) restoredCount++;
        } catch {
          // continue restoring remaining items
        }
      } else if (item.storageMode === 'system' && item.systemIconId) {
        systemIdsToRestore.push(item.systemIconId);
        restoredCount++;
      }
    }

    // Remove empty vault folder for this group
    const groupVault = path.join(getDesktopVaultDir(), groupId);
    await fs.rmdir(groupVault).catch(() => {});

    return prev.filter((g) => g.id !== groupId);
  });

  if (systemIdsToRestore.length > 0 && options?.syncSystemRegistry !== false) {
    await setSystemDesktopIconsHidden(systemIdsToRestore, false);
  }

  return { restoredCount, groups };
}

/**
 * Restores EVERY vaulted item AND hidden Windows System Icon across all groups back to Desktop.
 */
export async function restoreAllVaultedDesktopItems(options?: {
  clearGroups?: boolean;
  syncSystemRegistry?: boolean;
}): Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }> {
  let restoredCount = 0;
  const systemIdsToRestore: SystemDesktopIconId[] = [];
  const groups = await updateDesktopGroups(async (prev) => {
    const nextGroups: DesktopGroupWindow[] = [];
    for (const g of prev) {
      if (isGroupPasswordLocked(g)) {
        nextGroups.push(g);
        continue;
      }
      const remainingItems: DesktopGroupItem[] = [];
      for (const item of g.items) {
        if (item.storageMode === 'vaulted') {
          try {
            if (await restoreVaultedItemToDesktop(item)) {
              restoredCount++;
              continue;
            }
          } catch {
            remainingItems.push(item);
            continue;
          }
        } else if (item.storageMode === 'system' && item.systemIconId) {
          systemIdsToRestore.push(item.systemIconId);
          restoredCount++;
          continue;
        }
        if (!options?.clearGroups) {
          remainingItems.push(item);
        }
      }
      const groupVault = path.join(getDesktopVaultDir(), g.id);
      await fs.rmdir(groupVault).catch(() => {});

      if (!options?.clearGroups) {
        nextGroups.push({
          ...g,
          items: remainingItems,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return nextGroups;
  });

  if (systemIdsToRestore.length > 0 && options?.syncSystemRegistry !== false) {
    await setSystemDesktopIconsHidden(systemIdsToRestore, false);
  }

  return { restoredCount, groups };
}

/**
 * Applies a built-in Desktop Group Template:
 * 1. Restores any previously vaulted items & system icons back to Desktop first (zero data loss).
 * 2. Creates the template's floating group windows scaled to screen workArea.
 * 3. Optionally auto-populates existing User Desktop, Public Desktop, and visible Windows System Icons!
 */
export async function applyDesktopGroupTemplate(params: {
  templateId: DesktopGroupTemplateId;
  workArea: { x: number; y: number; width: number; height: number };
  lang: AppLanguage;
  autoPopulateDesktop?: boolean;
  userDesktopOverride?: string;
  systemIconsOverride?: SystemDesktopIconId[];
}): Promise<{
  groups: DesktopGroupWindow[];
  populatedCount: number;
}> {
  const tpl =
    DESKTOP_GROUP_TEMPLATES.find((t) => t.id === params.templateId) ?? DESKTOP_GROUP_TEMPLATES[0];

  // Restore any existing unlocked vaulted items & hidden system icons before replacing groups
  await restoreAllVaultedDesktopItems({
    clearGroups: true,
    syncSystemRegistry: !params.userDesktopOverride,
  });

  const preservedLocked = (await listDesktopGroups()).filter((g) => isGroupPasswordLocked(g));
  const allowedNewSlots = Math.max(0, MAX_DESKTOP_GROUPS - preservedLocked.length);

  const now = new Date().toISOString();
  const createdGroups: DesktopGroupWindow[] = tpl.groups.slice(0, allowedNewSlots).map((g, idx) => {
    const gx = Math.round((g.xPct / 100) * params.workArea.width);
    const gy = Math.round((g.yPct / 100) * params.workArea.height);
    return {
      id: `dgrp-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      title: params.lang === 'en' ? g.titleEn : g.titleTr,
      x: gx,
      y: gy,
      anchorX: gx,
      anchorY: gy,
      width: Math.max(220, Math.round((g.wPct / 100) * params.workArea.width)),
      height: Math.max(160, Math.round((g.hPct / 100) * params.workArea.height)),
      color: g.color,
      bgOpacity: g.bgOpacity,
      locked: false,
      collapsed: false,
      items: [],
      createdAt: now,
      updatedAt: now,
    };
  });

  await updateDesktopGroups(() =>
    resolveDesktopGroupReflow(
      [...preservedLocked, ...createdGroups],
      { width: params.workArea.width, height: params.workArea.height }
    )
  );

  let populatedCount = 0;
  if (params.autoPopulateDesktop && tpl.id !== 'blank-starter' && createdGroups.length > 0) {
    const desktopPaths = getDesktopPaths();
    const userDesktop = params.userDesktopOverride || desktopPaths.userDesktop;
    const scanDirs = [userDesktop];
    if (
      !params.userDesktopOverride &&
      desktopPaths.publicDesktop &&
      desktopPaths.publicDesktop.toLowerCase() !== userDesktop.toLowerCase()
    ) {
      scanDirs.push(desktopPaths.publicDesktop);
    }

    const buckets = new Map<string, string[]>();
    const fallbackIdx = tpl.groups.findIndex((g) => g.isFallback);
    const fallbackGroup =
      (fallbackIdx >= 0 ? createdGroups[fallbackIdx] : undefined) ??
      createdGroups[createdGroups.length - 1];

    for (const dir of scanDirs) {
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (IGNORED_DESKTOP_NAMES.has(entry.name.toLowerCase()) || entry.name.startsWith('.')) {
            continue;
          }
          const fullPath = path.join(dir, entry.name);
          const sem = classifyDesktopIcon({
            name: entry.name,
            parsingPath: fullPath,
            isDirectory: entry.isDirectory(),
          });
          let matchedIdx = tpl.groups.findIndex((g) => g.matchGroups.includes(sem));
          if (matchedIdx < 0) matchedIdx = fallbackIdx >= 0 ? fallbackIdx : createdGroups.length - 1;
          const targetId = createdGroups[matchedIdx]?.id ?? fallbackGroup.id;
          const list = buckets.get(targetId) ?? [];
          list.push(fullPath);
          buckets.set(targetId, list);
        }
      } catch {
        // non-fatal if directory unreadable
      }
    }

    // First add all items without per-group UAC prompts; collect any Public Desktop items for 1 single UAC batch
    for (const [gId, paths] of buckets.entries()) {
      const res = await addItemsToDesktopGroup(gId, paths, {
        userDesktopOverride: userDesktop,
        publicDesktopOverride: params.userDesktopOverride ? '' : desktopPaths.publicDesktop,
        insertAtStart: false,
        allowElevatedPublicMove: false,
      });
      populatedCount += res.addedCount;
    }

    // If any Public Desktop shortcuts remained in reference mode due to EPERM/EACCES, offer 1 single UAC batch move
    if (!params.userDesktopOverride && desktopPaths.publicDesktop) {
      const pubDir = desktopPaths.publicDesktop;
      const currentGroups = await listDesktopGroups();
      const pendingPairs: Array<{ groupId: string; itemId: string; src: string; dest: string }> = [];
      for (const g of currentGroups) {
        const groupVault = path.join(getDesktopVaultDir(), g.id);
        for (const it of g.items) {
          if (it.storageMode === 'reference' && isDirectChildOfDir(it.originalPath, pubDir)) {
            await fs.mkdir(groupVault, { recursive: true });
            const dest = await resolveNonCollidingPath(
              groupVault,
              path.basename(it.originalPath),
              it.isDirectory
            );
            pendingPairs.push({ groupId: g.id, itemId: it.id, src: it.originalPath, dest });
          }
        }
      }
      if (pendingPairs.length > 0) {
        const movedKeys = await batchMoveElevated(
          pendingPairs.map((p) => ({ src: p.src, dest: p.dest }))
        );
        if (movedKeys.size > 0) {
          await updateDesktopGroups((prev) =>
            prev.map((g) => ({
              ...g,
              items: g.items.map((it) => {
                const match = pendingPairs.find(
                  (p) => p.groupId === g.id && p.itemId === it.id && movedKeys.has(normalizePathKey(p.src))
                );
                return match ? { ...it, currentPath: match.dest, storageMode: 'vaulted' as const } : it;
              }),
            }))
          );
        }
      }
    }

    // Include visible Windows System Desktop Icons (This PC, Control Panel, Recycle Bin, etc.)
    const visibleSystemIcons =
      params.systemIconsOverride ??
      (params.userDesktopOverride ? [] : await readVisibleSystemDesktopIcons());

    if (visibleSystemIcons.length > 0) {
      let sysGroupIdx = tpl.groups.findIndex((g) => g.matchGroups.includes('system'));
      if (sysGroupIdx < 0) sysGroupIdx = fallbackIdx >= 0 ? fallbackIdx : createdGroups.length - 1;
      const sysGroup = createdGroups[sysGroupIdx] ?? fallbackGroup;
      if (sysGroup) {
        const sysRes = await addSystemIconsToDesktopGroup(sysGroup.id, visibleSystemIcons, {
          lang: params.lang,
          hideOnDesktop: !params.userDesktopOverride,
          insertAtStart: false,
        });
        populatedCount += sysRes.addedCount;
      }
    }
  }

  const finalGroups = await listDesktopGroups();
  return { groups: finalGroups, populatedCount };
}
