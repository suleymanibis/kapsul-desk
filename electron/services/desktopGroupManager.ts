import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AppLanguage,
  DesktopGroupAppearanceFields,
  DesktopGroupItem,
  DesktopGroupKind,
  DesktopGroupProfileSlot,
  DesktopGroupTemplateId,
  DesktopGroupUpdatePatch,
  DesktopGroupWindow,
  DesktopTodoItem,
  DesktopWeatherConfig,
  NamedDesktopGroupProfile,
  SemanticDesktopGroup,
  SystemDesktopIconId,
} from '../../shared/types';
import {
  extractAppearanceForProfile,
  GROUP_SHARED_STYLE_KEYS,
  resolveGroupAppearance,
  sanitizeGroupAppearancePatch,
} from '../../shared/groupAppearance';
import {
  DESKTOP_GROUP_COLORS,
  DESKTOP_GROUP_TEMPLATES,
  getGroupTemplateSlotTitle,
} from '../../shared/groupTemplates';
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
import { readUrlShortcutTarget, resolveShortcutTargetsBatch } from './shortcutResolver';
import {
  getSystemIconLabel,
  readVisibleSystemDesktopIcons,
  setSystemDesktopIconsHidden,
  SYSTEM_ICON_BY_ID,
} from './systemDesktopIcons';

const execFileAsync = promisify(execFile);

export const MAX_DESKTOP_GROUPS = 5;
export const MAX_TODO_GROUPS = 1;
export const MAX_WEATHER_GROUPS = 1;
export const GROUP_HEADER_HEIGHT = 36;
const IGNORED_DESKTOP_NAMES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
const IGNORED_DESKTOP_TEMP_RE =
  /^~\$|(\.tmp|\.crdownload|\.part|\.partial|\.opdownload|\.download|\.aria2|\.!qb|~)$/i;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const GROUP_TITLE_MATCHERS: Array<{ pattern: RegExp; groups: SemanticDesktopGroup[] }> = [
  { pattern: /(geliştirme|dev|ide|kod|yazılım|terminal|code)/i, groups: ['dev'] },
  { pattern: /(oyun|game|steam|arena)/i, groups: ['games'] },
  { pattern: /(belge|doc|klasör|folder|proje|project)/i, groups: ['documents', 'folders'] },
  { pattern: /(medya|media|video|müzik|music|foto|photo|tasarım|creative)/i, groups: ['media', 'creative'] },
  { pattern: /(tarayıcı|browser|iletişim|sohbet|comm|stream|yayın)/i, groups: ['browsers', 'communication'] },
  {
    pattern: /(uygulama|app|hızlı|quick|araç|tool|sistem|system)/i,
    groups: ['utilities', 'productivity', 'security', 'browsers', 'communication', 'system', 'other'],
  },
];

export const FALLBACK_GROUP_TITLE_RE = /(gelen|inbox|diğer|other|misc|belge|dosya|file)/i;

export function buildDesktopItemProfileKey(
  item: Pick<DesktopGroupItem, 'storageMode' | 'systemIconId' | 'originalPath' | 'currentPath' | 'name'>
): string | null {
  if (item.storageMode === 'system' && item.systemIconId) {
    return `system:${item.systemIconId.toLowerCase()}`;
  }
  const base = path.basename(item.originalPath || item.currentPath || item.name || '').trim();
  return base ? base.toLowerCase() : null;
}

export function buildElevatedPowerShellCommand(scriptFile: string): string {
  const safe = scriptFile.replace(/'/g, "''");
  return `Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${safe}"' -Verb RunAs -Wait`;
}

// Runtime-only set of unlocked password-protected group IDs (always resets locked on app boot)
const unlockedGroupIds = new Set<string>();

export function generateRecoveryKey(): string {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i++) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `KPS-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export function normalizeRecoverySecret(secret: string): string {
  return (secret || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeSecurityAnswer(answer: string): string {
  return (answer || '').trim().toLocaleLowerCase('tr-TR').replace(/\u0307/g, '').replace(/\s+/g, ' ');
}

export function isWidgetGroup(group: Pick<DesktopGroupWindow, 'kind'>): boolean {
  return group.kind === 'todo' || group.kind === 'weather';
}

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
    const hasRecovery = Boolean(
      (g.recoveryKeyHash && g.recoveryKeySalt) ||
        (g.securityQuestion && g.securityAnswerHash && g.securityAnswerSalt)
    );
    const {
      passwordHash: _h,
      passwordSalt: _s,
      recoveryKeyHash: _rh,
      recoveryKeySalt: _rs,
      securityAnswerHash: _ah,
      securityAnswerSalt: _as,
      ...safe
    } = g;
    if (lockedByPassword) {
      return {
        ...safe,
        passwordProtected: true,
        isPasswordLocked: true,
        hasRecovery,
        hiddenItemCount: g.items.length,
        items: [],
      };
    }
    return {
      ...safe,
      passwordProtected: Boolean(g.passwordProtected),
      isPasswordLocked: false,
      hasRecovery,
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

const GROUP_MGR_TEXT: Record<
  AppLanguage,
  {
    pwdLength: string;
    newPwdLength: string;
    groupNotFound: string;
    widgetNoPwd: string;
    currentPwdWrong: string;
    pwdWrong: string;
    notProtected: string;
    noRecoveryKey: string;
    invalidRecoveryKey: string;
    noSecurityQuestion: string;
    securityAnswerWrong: string;
    useRecoveryMethod: string;
    groupNameMismatch: string;
    maxTodoGroups: string;
    maxWeatherGroups: string;
    maxFileGroups: (max: number) => string;
    cannotDeleteLocked: string;
  }
> = {
  tr: {
    pwdLength: 'Şifre 3 ile 64 karakter arasında olmalıdır.',
    newPwdLength: 'Yeni şifre 3 ile 64 karakter arasında olmalıdır.',
    groupNotFound: 'Grup bulunamadı.',
    widgetNoPwd: 'Widget grupları şifreyle koruma altına alınamaz.',
    currentPwdWrong: 'Mevcut şifre yanlış.',
    pwdWrong: 'Şifre hatalı.',
    notProtected: 'Bu grup şifre korumalı değil.',
    noRecoveryKey: 'Bu grup için kurtarma anahtarı tanımlı değil.',
    invalidRecoveryKey: 'Kurtarma anahtarı hatalı.',
    noSecurityQuestion: 'Bu grup için güvenlik sorusu tanımlı değil.',
    securityAnswerWrong: 'Güvenlik sorusu cevabı hatalı.',
    useRecoveryMethod: 'Bu grubun şifresini kurtarma anahtarı veya güvenlik sorusu ile sıfırla.',
    groupNameMismatch: 'Grup adı eşleşmiyor.',
    maxTodoGroups: 'Masaüstünde en fazla 1 Yapılacaklar grubu eklenebilir.',
    maxWeatherGroups: 'Masaüstünde en fazla 1 Hava Durumu grubu eklenebilir.',
    maxFileGroups: (max) => `Masaüstünde en fazla ${max} grup penceresi oluşturulabilir.`,
    cannotDeleteLocked: 'Şifreli grup kilitliyken silinemez. Önce şifreyi açın.',
  },
  en: {
    pwdLength: 'Password must be between 3 and 64 characters.',
    newPwdLength: 'New password must be between 3 and 64 characters.',
    groupNotFound: 'Group not found.',
    widgetNoPwd: 'Widget groups cannot be password protected.',
    currentPwdWrong: 'Current password is incorrect.',
    pwdWrong: 'Incorrect password.',
    notProtected: 'This group is not password protected.',
    noRecoveryKey: 'No recovery key was configured for this group.',
    invalidRecoveryKey: 'Invalid recovery key.',
    noSecurityQuestion: 'No security question was configured for this group.',
    securityAnswerWrong: 'Security answer is incorrect.',
    useRecoveryMethod: 'Use your recovery key or security question to reset this group.',
    groupNameMismatch: 'Group name does not match.',
    maxTodoGroups: 'Only one To-Do List group can be added.',
    maxWeatherGroups: 'Only one Weather group can be added.',
    maxFileGroups: (max) => `Maximum ${max} desktop group windows allowed.`,
    cannotDeleteLocked: 'Unlock this password-protected group before deleting it.',
  },
  de: {
    pwdLength: 'Das Passwort muss zwischen 3 und 64 Zeichen lang sein.',
    newPwdLength: 'Das neue Passwort muss zwischen 3 und 64 Zeichen lang sein.',
    groupNotFound: 'Gruppe nicht gefunden.',
    widgetNoPwd: 'Widget-Gruppen können nicht mit einem Passwort geschützt werden.',
    currentPwdWrong: 'Aktuelles Passwort ist falsch.',
    pwdWrong: 'Falsches Passwort.',
    notProtected: 'Diese Gruppe ist nicht passwortgeschützt.',
    noRecoveryKey: 'Für diese Gruppe wurde kein Wiederherstellungsschlüssel eingerichtet.',
    invalidRecoveryKey: 'Ungültiger Wiederherstellungsschlüssel.',
    noSecurityQuestion: 'Für diese Gruppe wurde keine Sicherheitsfrage eingerichtet.',
    securityAnswerWrong: 'Die Sicherheitsantwort ist falsch.',
    useRecoveryMethod: 'Setze diese Gruppe über den Wiederherstellungsschlüssel oder die Sicherheitsfrage zurück.',
    groupNameMismatch: 'Der Gruppenname stimmt nicht überein.',
    maxTodoGroups: 'Es kann nur eine Aufgabenlisten-Gruppe hinzugefügt werden.',
    maxWeatherGroups: 'Es kann nur eine Wetter-Gruppe hinzugefügt werden.',
    maxFileGroups: (max) => `Maximal ${max} Desktop-Gruppenfenster erlaubt.`,
    cannotDeleteLocked: 'Entsperre diese passwortgeschützte Gruppe vor dem Löschen.',
  },
  es: {
    pwdLength: 'La contraseña debe tener entre 3 y 64 caracteres.',
    newPwdLength: 'La nueva contraseña debe tener entre 3 y 64 caracteres.',
    groupNotFound: 'Grupo no encontrado.',
    widgetNoPwd: 'Los grupos de widgets no se pueden proteger con contraseña.',
    currentPwdWrong: 'La contraseña actual es incorrecta.',
    pwdWrong: 'Contraseña incorrecta.',
    notProtected: 'Este grupo no está protegido con contraseña.',
    noRecoveryKey: 'No se configuró una clave de recuperación para este grupo.',
    invalidRecoveryKey: 'Clave de recuperación no válida.',
    noSecurityQuestion: 'No se configuró una pregunta de seguridad para este grupo.',
    securityAnswerWrong: 'La respuesta de seguridad es incorrecta.',
    useRecoveryMethod: 'Usa tu clave de recuperación o pregunta de seguridad para restablecer este grupo.',
    groupNameMismatch: 'El nombre del grupo no coincide.',
    maxTodoGroups: 'Solo se puede agregar un grupo de lista de tareas.',
    maxWeatherGroups: 'Solo se puede agregar un grupo de clima.',
    maxFileGroups: (max) => `Se permiten como máximo ${max} ventanas de grupo en el escritorio.`,
    cannotDeleteLocked: 'Desbloquea este grupo protegido con contraseña antes de eliminarlo.',
  },
  fr: {
    pwdLength: 'Le mot de passe doit contenir entre 3 et 64 caractères.',
    newPwdLength: 'Le nouveau mot de passe doit contenir entre 3 et 64 caractères.',
    groupNotFound: 'Groupe introuvable.',
    widgetNoPwd: 'Les groupes de widgets ne peuvent pas être protégés par mot de passe.',
    currentPwdWrong: 'Le mot de passe actuel est incorrect.',
    pwdWrong: 'Mot de passe incorrect.',
    notProtected: 'Ce groupe n’est pas protégé par mot de passe.',
    noRecoveryKey: 'Aucune clé de récupération n’a été configurée pour ce groupe.',
    invalidRecoveryKey: 'Clé de récupération invalide.',
    noSecurityQuestion: 'Aucune question de sécurité n’a été configurée pour ce groupe.',
    securityAnswerWrong: 'La réponse de sécurité est incorrecte.',
    useRecoveryMethod: 'Utilisez votre clé de récupération ou votre question de sécurité pour réinitialiser ce groupe.',
    groupNameMismatch: 'Le nom du groupe ne correspond pas.',
    maxTodoGroups: 'Un seul groupe de liste de tâches peut être ajouté.',
    maxWeatherGroups: 'Un seul groupe météo peut être ajouté.',
    maxFileGroups: (max) => `Maximum ${max} fenêtres de groupe sur le bureau.`,
    cannotDeleteLocked: 'Déverrouillez ce groupe protégé par mot de passe avant de le supprimer.',
  },
  pt: {
    pwdLength: 'A senha deve ter entre 3 e 64 caracteres.',
    newPwdLength: 'A nova senha deve ter entre 3 e 64 caracteres.',
    groupNotFound: 'Grupo não encontrado.',
    widgetNoPwd: 'Grupos de widgets não podem ser protegidos por senha.',
    currentPwdWrong: 'A senha atual está incorreta.',
    pwdWrong: 'Senha incorreta.',
    notProtected: 'Este grupo não está protegido por senha.',
    noRecoveryKey: 'Nenhuma chave de recuperação foi configurada para este grupo.',
    invalidRecoveryKey: 'Chave de recuperação inválida.',
    noSecurityQuestion: 'Nenhuma pergunta de segurança foi configurada para este grupo.',
    securityAnswerWrong: 'A resposta de segurança está incorreta.',
    useRecoveryMethod: 'Use sua chave de recuperação ou pergunta de segurança para redefinir este grupo.',
    groupNameMismatch: 'O nome do grupo não coincide.',
    maxTodoGroups: 'Só é possível adicionar um grupo de lista de tarefas.',
    maxWeatherGroups: 'Só é possível adicionar um grupo de clima.',
    maxFileGroups: (max) => `Máximo de ${max} janelas de grupo na área de trabalho.`,
    cannotDeleteLocked: 'Desbloqueie este grupo protegido por senha antes de excluí-lo.',
  },
};

function gmt(lang?: AppLanguage) {
  return GROUP_MGR_TEXT[lang ?? 'tr'] ?? GROUP_MGR_TEXT.en;
}

export async function setDesktopGroupPassword(params: {
  groupId: string;
  newPassword: string;
  currentPassword?: string;
  securityQuestion?: string;
  securityAnswer?: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; error?: string; recoveryKey?: string; groups: DesktopGroupWindow[] }> {
  const cleanNew = (params.newPassword || '').trim();
  if (cleanNew.length < 3 || cleanNew.length > 64) {
    return {
      ok: false,
      error: gmt(params.lang).pwdLength,
      groups: await listDesktopGroups(),
    };
  }

  let errMsg: string | undefined;
  let generatedKey: string | undefined;
  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === params.groupId);
    if (!target) {
      errMsg = gmt(params.lang).groupNotFound;
      return prev;
    }
    if (isWidgetGroup(target)) {
      errMsg = gmt(params.lang).widgetNoPwd;
      return prev;
    }
    if (target.passwordProtected && target.passwordHash && target.passwordSalt) {
      if (!verifyGroupPassword((params.currentPassword || '').trim(), target.passwordHash, target.passwordSalt)) {
        errMsg = gmt(params.lang).currentPwdWrong;
        return prev;
      }
    }
    const { hash, salt } = hashGroupPassword(cleanNew);
    const recKey = generateRecoveryKey();
    const recHashed = hashGroupPassword(normalizeRecoverySecret(recKey));
    generatedKey = recKey;

    const cleanQ = (params.securityQuestion || '').trim().slice(0, 120);
    const cleanA = normalizeSecurityAnswer(params.securityAnswer || '');
    const secAnsHashed = cleanQ && cleanA ? hashGroupPassword(cleanA) : null;

    unlockedGroupIds.add(target.id);
    return prev.map((g) =>
      g.id === target.id
        ? {
            ...g,
            passwordProtected: true,
            passwordHash: hash,
            passwordSalt: salt,
            recoveryKeyHash: recHashed.hash,
            recoveryKeySalt: recHashed.salt,
            ...(secAnsHashed
              ? {
                  securityQuestion: cleanQ,
                  securityAnswerHash: secAnsHashed.hash,
                  securityAnswerSalt: secAnsHashed.salt,
                }
              : {}),
            updatedAt: new Date().toISOString(),
          }
        : g
    );
  });

  return { ok: !errMsg, error: errMsg, recoveryKey: errMsg ? undefined : generatedKey, groups };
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
      errMsg = gmt(params.lang).groupNotFound;
      return prev;
    }
    if (!target.passwordProtected || !target.passwordHash || !target.passwordSalt) {
      return prev;
    }
    if (!verifyGroupPassword((params.currentPassword || '').trim(), target.passwordHash, target.passwordSalt)) {
      errMsg = gmt(params.lang).pwdWrong;
      return prev;
    }
    unlockedGroupIds.delete(target.id);
    return prev.map((g) => {
      if (g.id !== target.id) return g;
      const {
        passwordHash: _h,
        passwordSalt: _s,
        recoveryKeyHash: _rh,
        recoveryKeySalt: _rs,
        securityQuestion: _sq,
        securityAnswerHash: _ah,
        securityAnswerSalt: _as,
        ...rest
      } = g;
      return {
        ...rest,
        passwordProtected: false,
        updatedAt: new Date().toISOString(),
      };
    });
  });

  return { ok: !errMsg, error: errMsg, groups };
}

export async function recoverDesktopGroupPassword(params: {
  groupId: string;
  method: 'recovery-key' | 'security-question';
  secret: string;
  newPassword: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; error?: string; newRecoveryKey?: string; groups: DesktopGroupWindow[] }> {
  const cleanNew = (params.newPassword || '').trim();
  if (cleanNew.length < 3 || cleanNew.length > 64) {
    return {
      ok: false,
      error: gmt(params.lang).newPwdLength,
      groups: await listDesktopGroups(),
    };
  }

  let errMsg: string | undefined;
  let rotatedKey: string | undefined;

  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === params.groupId);
    if (!target) {
      errMsg = gmt(params.lang).groupNotFound;
      return prev;
    }
    if (!target.passwordProtected) {
      errMsg = gmt(params.lang).notProtected;
      return prev;
    }

    if (params.method === 'recovery-key') {
      if (!target.recoveryKeyHash || !target.recoveryKeySalt) {
        errMsg = gmt(params.lang).noRecoveryKey;
        return prev;
      }
      const normKey = normalizeRecoverySecret(params.secret);
      if (!verifyGroupPassword(normKey, target.recoveryKeyHash, target.recoveryKeySalt)) {
        errMsg = gmt(params.lang).invalidRecoveryKey;
        return prev;
      }
      const nextKey = generateRecoveryKey();
      const nextRec = hashGroupPassword(normalizeRecoverySecret(nextKey));
      const nextPwd = hashGroupPassword(cleanNew);
      rotatedKey = nextKey;
      unlockedGroupIds.add(target.id);
      return prev.map((g) =>
        g.id === target.id
          ? {
              ...g,
              passwordHash: nextPwd.hash,
              passwordSalt: nextPwd.salt,
              recoveryKeyHash: nextRec.hash,
              recoveryKeySalt: nextRec.salt,
              updatedAt: new Date().toISOString(),
            }
          : g
      );
    }

    // Security question recovery
    if (!target.securityQuestion || !target.securityAnswerHash || !target.securityAnswerSalt) {
      errMsg = gmt(params.lang).noSecurityQuestion;
      return prev;
    }
    const normAns = normalizeSecurityAnswer(params.secret);
    if (!verifyGroupPassword(normAns, target.securityAnswerHash, target.securityAnswerSalt)) {
      errMsg = gmt(params.lang).securityAnswerWrong;
      return prev;
    }
    const nextPwd = hashGroupPassword(cleanNew);
    unlockedGroupIds.add(target.id);
    return prev.map((g) =>
      g.id === target.id
        ? {
            ...g,
            passwordHash: nextPwd.hash,
            passwordSalt: nextPwd.salt,
            updatedAt: new Date().toISOString(),
          }
        : g
    );
  });

  return { ok: !errMsg, error: errMsg, newRecoveryKey: errMsg ? undefined : rotatedKey, groups };
}

/**
 * Fallback recovery for legacy pre-v1.9.6 password-protected groups that have neither a recovery key
 * nor a security question: requires typing the exact group title to remove the lock and restore items.
 */
export async function emergencyResetLegacyLockedGroup(params: {
  groupId: string;
  confirmTitle: string;
  lang?: AppLanguage;
}): Promise<{ ok: boolean; restoredCount: number; error?: string; groups: DesktopGroupWindow[] }> {
  let errMsg: string | undefined;
  let restoredCount = 0;
  const systemIdsToRestore: SystemDesktopIconId[] = [];

  const groups = await updateDesktopGroups(async (prev) => {
    const target = prev.find((g) => g.id === params.groupId);
    if (!target) {
      errMsg = gmt(params.lang).groupNotFound;
      return prev;
    }
    const hasRec = Boolean(
      (target.recoveryKeyHash && target.recoveryKeySalt) ||
        (target.securityQuestion && target.securityAnswerHash && target.securityAnswerSalt)
    );
    if (hasRec) {
      errMsg = gmt(params.lang).useRecoveryMethod;
      return prev;
    }
    if (
      (params.confirmTitle || '').trim().toLocaleLowerCase('tr-TR') !==
      target.title.trim().toLocaleLowerCase('tr-TR')
    ) {
      errMsg = gmt(params.lang).groupNameMismatch;
      return prev;
    }

    for (const item of target.items) {
      if (item.storageMode === 'vaulted') {
        try {
          const restored = await restoreVaultedItemToDesktop(item);
          if (restored.ok) restoredCount++;
        } catch {
          // continue
        }
      } else if (item.storageMode === 'system' && item.systemIconId) {
        systemIdsToRestore.push(item.systemIconId);
        restoredCount++;
      }
    }
    unlockedGroupIds.delete(target.id);
    return prev.map((g) => {
      if (g.id !== target.id) return g;
      const { passwordHash: _h, passwordSalt: _s, ...rest } = g;
      return {
        ...rest,
        passwordProtected: false,
        items: [],
        updatedAt: new Date().toISOString(),
      };
    });
  });

  if (systemIdsToRestore.length > 0) {
    await setSystemDesktopIconsHidden(systemIdsToRestore, false);
  }

  return { ok: !errMsg, restoredCount, error: errMsg, groups };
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
      error: gmt(params.lang).groupNotFound,
      groups,
    };
  }
  if (!target.passwordProtected || !target.passwordHash || !target.passwordSalt) {
    return { ok: true, groups };
  }
  if (!verifyGroupPassword((params.password || '').trim(), target.passwordHash, target.passwordSalt)) {
    return {
      ok: false,
      error: gmt(params.lang).pwdWrong,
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
  if ((Test-Path -LiteralPath $it.src) -and -not (Test-Path -LiteralPath $it.dest)) {
    Copy-Item -LiteralPath $it.src -Destination $it.dest -Recurse -Force
    if (Test-Path -LiteralPath $it.dest) {
      Remove-Item -LiteralPath $it.src -Recurse -Force
    }
  }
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
        buildElevatedPowerShellCommand(scriptFile),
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
  kind?: DesktopGroupKind;
  x?: number;
  y?: number;
  isScreenPoint?: boolean;
  width?: number;
  height?: number;
  color?: string;
  bgOpacity?: number;
  blurEnabled?: boolean;
  matchGroups?: SemanticDesktopGroup[];
  password?: string;
  securityQuestion?: string;
  securityAnswer?: string;
  workArea: { x: number; y: number; width: number; height: number };
  lang?: AppLanguage;
} & DesktopGroupAppearanceFields): Promise<{ group: DesktopGroupWindow; groups: DesktopGroupWindow[]; recoveryKey?: string }> {
  let created!: DesktopGroupWindow;
  let generatedKey: string | undefined;
  const kind: DesktopGroupKind =
    params.kind === 'todo' || params.kind === 'weather' ? params.kind : 'files';
  const cleanPwd = kind === 'files' ? (params.password || '').trim() : '';
  if (cleanPwd.length > 0 && (cleanPwd.length < 3 || cleanPwd.length > 64)) {
    throw new Error(gmt(params.lang).pwdLength);
  }
  const groups = await updateDesktopGroups((prev) => {
    if (kind === 'todo') {
      const todoCount = prev.filter((g) => g.kind === 'todo').length;
      if (todoCount >= MAX_TODO_GROUPS) {
        throw new Error(gmt(params.lang).maxTodoGroups);
      }
    } else if (kind === 'weather') {
      const weatherCount = prev.filter((g) => g.kind === 'weather').length;
      if (weatherCount >= MAX_WEATHER_GROUPS) {
        throw new Error(gmt(params.lang).maxWeatherGroups);
      }
    } else {
      const fileCount = prev.filter((g) => !g.kind || g.kind === 'files').length;
      if (fileCount >= MAX_DESKTOP_GROUPS) {
        throw new Error(gmt(params.lang).maxFileGroups(MAX_DESKTOP_GROUPS));
      }
    }

    const defaultW = kind === 'todo' ? 304 : kind === 'weather' ? 286 : undefined;
    const defaultH = kind === 'todo' ? 344 : kind === 'weather' ? 236 : undefined;
    const coords = pickDefaultCoords(prev, params.workArea, {
      x: params.x,
      y: params.y,
      isScreenPoint: params.isScreenPoint,
      width: params.width ?? defaultW,
      height: params.height ?? defaultH,
    });
    const color =
      params.color && /^#[0-9a-f]{6}$/i.test(params.color)
        ? params.color
        : kind === 'todo'
          ? '#5f9a82'
          : kind === 'weather'
            ? '#6b8cae'
            : DESKTOP_GROUP_COLORS[prev.length % DESKTOP_GROUP_COLORS.length];
    const now = new Date().toISOString();
    const fileGroupNumber = prev.filter((g) => !g.kind || g.kind === 'files').length + 1;
    const defaultTitlesByLang: Record<
      AppLanguage,
      { todo: string; weather: string; vault: string; group: string }
    > = {
      tr: { todo: 'Yapılacaklar', weather: 'Hava Durumu', vault: 'Gizli Kasa', group: 'Grup' },
      en: { todo: 'To-Do List', weather: 'Weather', vault: 'Private Vault', group: 'Group' },
      de: { todo: 'Aufgabenliste', weather: 'Wetter', vault: 'Privater Tresor', group: 'Gruppe' },
      es: { todo: 'Lista de tareas', weather: 'Clima', vault: 'Bóveda privada', group: 'Grupo' },
      fr: { todo: 'Liste de tâches', weather: 'Météo', vault: 'Coffre privé', group: 'Groupe' },
      pt: { todo: 'Lista de tarefas', weather: 'Clima', vault: 'Cofre privado', group: 'Grupo' },
    };
    const dt = defaultTitlesByLang[params.lang ?? 'tr'] ?? defaultTitlesByLang.en;
    const defaultTitle =
      kind === 'todo'
        ? dt.todo
        : kind === 'weather'
          ? dt.weather
          : cleanPwd.length > 0
            ? dt.vault
            : `${dt.group} ${fileGroupNumber}`;
    const pwdData = cleanPwd.length > 0 ? hashGroupPassword(cleanPwd) : null;
    let recData: { hash: string; salt: string } | null = null;
    let secAnsData: { hash: string; salt: string } | null = null;
    const cleanQ = (params.securityQuestion || '').trim().slice(0, 120);
    const cleanA = normalizeSecurityAnswer(params.securityAnswer || '');
    if (pwdData) {
      const recKey = generateRecoveryKey();
      generatedKey = recKey;
      recData = hashGroupPassword(normalizeRecoverySecret(recKey));
      if (cleanQ && cleanA) {
        secAnsData = hashGroupPassword(cleanA);
      }
    }

    created = {
      id: `dgrp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title: (params.title?.trim() || defaultTitle).slice(0, 48),
      kind,
      x: coords.x,
      y: coords.y,
      anchorX: coords.x,
      anchorY: coords.y,
      width: coords.width,
      height: coords.height,
      color,
      bgOpacity: Math.max(0.15, Math.min(0.95, Number(params.bgOpacity) || 0.72)),
      ...sanitizeGroupAppearancePatch(params),
      blurEnabled: params.blurEnabled !== false,
      locked: false,
      collapsed: false,
      ...(Array.isArray(params.matchGroups) && params.matchGroups.length > 0
        ? { matchGroups: [...params.matchGroups] }
        : {}),
      items: [],
      ...(kind === 'todo' ? { todoItems: [] } : {}),
      ...(kind === 'weather'
        ? {
            weatherConfig: {
              mode: 'manual' as const,
              autoLocationConsent: false,
              city: '',
              unit: 'c' as const,
            },
          }
        : {}),
      ...(pwdData
        ? {
            passwordProtected: true,
            passwordHash: pwdData.hash,
            passwordSalt: pwdData.salt,
            ...(recData
              ? {
                  recoveryKeyHash: recData.hash,
                  recoveryKeySalt: recData.salt,
                }
              : {}),
            ...(secAnsData
              ? {
                  securityQuestion: cleanQ,
                  securityAnswerHash: secAnsData.hash,
                  securityAnswerSalt: secAnsData.salt,
                }
              : {}),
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
  return { group: created, groups, recoveryKey: generatedKey };
}

export async function addTodoToDesktopGroup(
  groupId: string,
  input: { text: string; dueDate: string }
): Promise<DesktopGroupWindow[]> {
  const cleanText = (input.text || '').trim().slice(0, 140);
  if (!cleanText) return listDesktopGroups();
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate || '')
    ? input.dueDate
    : new Date().toISOString().slice(0, 10);

  return updateDesktopGroups((prev) =>
    prev.map((g) => {
      if (g.id !== groupId || g.kind !== 'todo') return g;
      const item: DesktopTodoItem = {
        id: `todo-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        text: cleanText,
        completed: false,
        dueDate,
        createdAt: new Date().toISOString(),
      };
      const existing = Array.isArray(g.todoItems) ? g.todoItems : [];
      return {
        ...g,
        todoItems: [item, ...existing].slice(0, 120),
        collapsed: false,
        updatedAt: new Date().toISOString(),
      };
    })
  );
}

export async function toggleTodoInDesktopGroup(
  groupId: string,
  todoId: string
): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups((prev) =>
    prev.map((g) => {
      if (g.id !== groupId || g.kind !== 'todo') return g;
      const existing = Array.isArray(g.todoItems) ? g.todoItems : [];
      return {
        ...g,
        todoItems: existing.map((t) =>
          t.id === todoId ? { ...t, completed: !t.completed } : t
        ),
        updatedAt: new Date().toISOString(),
      };
    })
  );
}

export async function deleteTodoFromDesktopGroup(
  groupId: string,
  todoId: string
): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups((prev) =>
    prev.map((g) => {
      if (g.id !== groupId || g.kind !== 'todo') return g;
      const existing = Array.isArray(g.todoItems) ? g.todoItems : [];
      return {
        ...g,
        todoItems: existing.filter((t) => t.id !== todoId),
        updatedAt: new Date().toISOString(),
      };
    })
  );
}

export async function updateWeatherConfigInDesktopGroup(
  groupId: string,
  patch: Partial<DesktopWeatherConfig>
): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups((prev) =>
    prev.map((g) => {
      if (g.id !== groupId || g.kind !== 'weather') return g;
      const current: DesktopWeatherConfig = g.weatherConfig ?? {
        mode: 'manual',
        autoLocationConsent: false,
        city: '',
        unit: 'c',
      };
      const nextConsent =
        patch.mode === 'manual'
          ? false
          : patch.autoLocationConsent !== undefined
            ? Boolean(patch.autoLocationConsent)
            : Boolean(current.autoLocationConsent);
      const requestedMode =
        patch.mode === 'manual' ? 'manual' : patch.mode === 'auto' ? 'auto' : current.mode;
      // Automatic IP location is only permitted with explicit user consent
      const resolvedMode: 'auto' | 'manual' =
        requestedMode === 'auto' && nextConsent ? 'auto' : 'manual';

      const next: DesktopWeatherConfig = {
        mode: resolvedMode,
        autoLocationConsent: resolvedMode === 'auto' ? true : false,
        city: patch.city !== undefined ? patch.city.trim().slice(0, 80) : current.city,
        country: patch.country !== undefined ? patch.country.trim().slice(0, 60) : current.country,
        latitude:
          patch.latitude !== undefined
            ? Number.isFinite(patch.latitude)
              ? patch.latitude
              : undefined
            : current.latitude,
        longitude:
          patch.longitude !== undefined
            ? Number.isFinite(patch.longitude)
              ? patch.longitude
              : undefined
            : current.longitude,
        unit: patch.unit === 'f' ? 'f' : patch.unit === 'c' ? 'c' : current.unit,
      };
      if (resolvedMode === 'auto') {
        next.latitude = undefined;
        next.longitude = undefined;
      }
      return {
        ...g,
        weatherConfig: next,
        updatedAt: new Date().toISOString(),
      };
    })
  );
}

export async function updateDesktopGroupProps(
  groupId: string,
  patch: DesktopGroupUpdatePatch,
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
    const appearancePatch = sanitizeGroupAppearancePatch(patch);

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
        ...appearancePatch,
        matchGroups: Array.isArray(patch.matchGroups) ? [...patch.matchGroups] : g.matchGroups,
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
 * Copies the shared visual appearance settings from one source group to all other desktop groups
 * (preserving each group's unique title, accent color, header icon, position, size, and items).
 */
export async function applyDesktopGroupStyleToAll(sourceGroupId: string): Promise<{
  groups: DesktopGroupWindow[];
  updatedCount: number;
  previousByGroupId: Record<string, DesktopGroupUpdatePatch>;
  appliedPatch: DesktopGroupUpdatePatch;
}> {
  const previousByGroupId: Record<string, DesktopGroupUpdatePatch> = {};
  let appliedPatch: DesktopGroupUpdatePatch = {};
  let updatedCount = 0;

  const groups = await updateDesktopGroups((prev) => {
    const source = prev.find((g) => g.id === sourceGroupId);
    if (!source) return prev;
    const resolved = resolveGroupAppearance(source);
    const sharedPatch: DesktopGroupUpdatePatch = {
      bgOpacity: source.bgOpacity,
      surfaceTheme: resolved.surfaceTheme,
      blurEnabled: resolved.blurEnabled,
      blurStrength: resolved.blurStrength,
      cornerRadius: resolved.cornerRadius,
      borderStyle: resolved.borderStyle,
      shadowStyle: resolved.shadowStyle,
      headerStyle: resolved.headerStyle,
      titleAlign: resolved.titleAlign,
      showItemCount: resolved.showItemCount,
      viewMode: resolved.viewMode,
      iconSize: resolved.iconSize,
      labelLines: resolved.labelLines,
      sortOrder: resolved.sortOrder,
    };
    appliedPatch = sharedPatch;
    const now = new Date().toISOString();

    return prev.map((g) => {
      if (g.id === sourceGroupId) return g;
      const beforeResolved = resolveGroupAppearance(g);
      const beforeSnap: DesktopGroupUpdatePatch = {
        bgOpacity: g.bgOpacity,
        surfaceTheme: beforeResolved.surfaceTheme,
        blurEnabled: beforeResolved.blurEnabled,
        blurStrength: beforeResolved.blurStrength,
        cornerRadius: beforeResolved.cornerRadius,
        borderStyle: beforeResolved.borderStyle,
        shadowStyle: beforeResolved.shadowStyle,
        headerStyle: beforeResolved.headerStyle,
        titleAlign: beforeResolved.titleAlign,
        showItemCount: beforeResolved.showItemCount,
        viewMode: beforeResolved.viewMode,
        iconSize: beforeResolved.iconSize,
        labelLines: beforeResolved.labelLines,
        sortOrder: beforeResolved.sortOrder,
      };
      let changed = false;
      for (const k of GROUP_SHARED_STYLE_KEYS) {
        if ((beforeSnap as Record<string, unknown>)[k] !== (sharedPatch as Record<string, unknown>)[k]) {
          changed = true;
          break;
        }
      }
      if (!changed) return g;
      previousByGroupId[g.id] = beforeSnap;
      updatedCount++;
      return {
        ...g,
        ...sharedPatch,
        updatedAt: now,
      };
    });
  });

  return { groups, updatedCount, previousByGroupId, appliedPatch };
}

export async function restoreDesktopGroupStylesBatch(
  patchesByGroupId: Record<string, DesktopGroupUpdatePatch>
): Promise<DesktopGroupWindow[]> {
  const now = new Date().toISOString();
  return updateDesktopGroups((prev) =>
    prev.map((g) => {
      const patch = patchesByGroupId[g.id];
      if (!patch) return g;
      const appearancePatch = sanitizeGroupAppearancePatch(patch);
      return {
        ...g,
        bgOpacity:
          patch.bgOpacity !== undefined && Number.isFinite(patch.bgOpacity)
            ? Math.max(0.15, Math.min(0.95, Number(patch.bgOpacity)))
            : g.bgOpacity,
        ...appearancePatch,
        updatedAt: now,
      };
    })
  );
}

/**
 * Restores a single vaulted item back to its original Desktop location (never loses files).
 * Returns the exact destination path on disk (accounting for collision renames or Public Desktop fallback).
 */
async function restoreVaultedItemToDesktop(
  item: DesktopGroupItem
): Promise<{ ok: boolean; restoredPath?: string }> {
  if (item.storageMode !== 'vaulted') return { ok: true, restoredPath: item.currentPath };
  if (!(await pathExists(item.currentPath))) return { ok: false };

  const targetDir = path.dirname(item.originalPath);
  const fileName = path.basename(item.originalPath);
  const dest = await resolveNonCollidingPath(targetDir, fileName, item.isDirectory);
  try {
    await moveEntrySafely(item.currentPath, dest);
    return { ok: true, restoredPath: dest };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // If originalPath was in Public Desktop and non-elevated restore hits EPERM/EACCES,
    // restore cleanly to User Desktop so the user immediately gets their icon back without losing it
    if (code === 'EPERM' || code === 'EACCES') {
      const userDesktop = getDesktopPaths().userDesktop;
      const fallbackDest = await resolveNonCollidingPath(userDesktop, fileName, item.isDirectory);
      await moveEntrySafely(item.currentPath, fallbackDest);
      return { ok: true, restoredPath: fallbackDest };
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
    expandOnAdd?: boolean;
  }
): Promise<{
  addedCount: number;
  skippedCount: number;
  addedItems: DesktopGroupItem[];
  groups: DesktopGroupWindow[];
}> {
  const desktopPaths = getDesktopPaths();
  const userDesktop = options?.userDesktopOverride || desktopPaths.userDesktop;
  const publicDesktop = options?.publicDesktopOverride ?? desktopPaths.publicDesktop;
  const insertAtStart = options?.insertAtStart !== false;
  const allowElevatedPublicMove = options?.allowElevatedPublicMove !== false;
  const expandOnAdd = options?.expandOnAdd !== false;
  const vaultRoot = path.join(getDesktopVaultDir(), groupId);

  let addedCount = 0;
  let skippedCount = 0;
  let addedItems: DesktopGroupItem[] = [];

  const groups = await updateDesktopGroups(async (prev) => {
    const targetGroup = prev.find((g) => g.id === groupId);
    if (!targetGroup || isGroupPasswordLocked(targetGroup) || isWidgetGroup(targetGroup)) return prev;

    const existingKeys = new Set<string>();
    for (const g of prev) {
      for (const it of g.items) {
        if (it.currentPath) {
          existingKeys.add(normalizePathKey(it.currentPath));
        }
        // Only deduplicate originalPath for in-place reference items; vaulted items have moved
        // off Desktop so a brand-new Desktop file with the same name must never be skipped.
        if (it.storageMode === 'reference' && it.originalPath) {
          existingKeys.add(normalizePathKey(it.originalPath));
        }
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
        stat = await fs.stat(resolved).catch(() => fs.lstat(resolved));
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
    addedItems = newlyAdded.map((item) => ({ ...item }));

    const now = new Date().toISOString();
    return prev.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        // Drop snaps automatically to Slot #1 (first position in grid)
        items: insertAtStart ? [...newlyAdded, ...g.items] : [...g.items, ...newlyAdded],
        collapsed: expandOnAdd ? false : g.collapsed,
        updatedAt: now,
      };
    });
  });

  return { addedCount, skippedCount, addedItems, groups };
}

/**
 * Adds Windows System Desktop Icons (This PC, Control Panel, Recycle Bin, etc.) into a group
 * and hides their duplicate copies on the bare Windows Desktop via HKCU (zero admin needed).
 */
export async function addSystemIconsToDesktopGroup(
  groupId: string,
  iconIds: SystemDesktopIconId[],
  options?: {
    lang?: AppLanguage;
    hideOnDesktop?: boolean;
    insertAtStart?: boolean;
    expandOnAdd?: boolean;
  }
): Promise<{ addedCount: number; groups: DesktopGroupWindow[] }> {
  const lang = options?.lang ?? 'tr';
  const hideOnDesktop = options?.hideOnDesktop !== false;
  const insertAtStart = options?.insertAtStart !== false;
  const expandOnAdd = options?.expandOnAdd !== false;
  const addedIds: SystemDesktopIconId[] = [];

  const groups = await updateDesktopGroups((prev) => {
    const target = prev.find((g) => g.id === groupId);
    if (!target || isGroupPasswordLocked(target) || isWidgetGroup(target)) return prev;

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
            collapsed: expandOnAdd ? false : g.collapsed,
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
 * Avoids writing state.json when nothing changed.
 */
export async function refreshDesktopGroups(): Promise<DesktopGroupWindow[]> {
  const current = await listDesktopGroups();
  const prunedIdsByGroup = new Map<string, Set<string>>();
  for (const g of current) {
    for (const item of g.items) {
      if (item.storageMode === 'system' || item.storageMode === 'vaulted') continue;
      if (!(await pathExists(item.currentPath))) {
        let set = prunedIdsByGroup.get(g.id);
        if (!set) {
          set = new Set<string>();
          prunedIdsByGroup.set(g.id, set);
        }
        set.add(item.id);
      }
    }
  }
  if (prunedIdsByGroup.size === 0) return current;

  return updateDesktopGroups((prev) => {
    const now = new Date().toISOString();
    return prev.map((g) => {
      const dead = prunedIdsByGroup.get(g.id);
      if (!dead || dead.size === 0) return g;
      const validItems = g.items.filter((it) => !dead.has(it.id));
      return validItems.length !== g.items.length
        ? { ...g, items: validItems, updatedAt: now }
        : g;
    });
  });
}

/**
 * Removes an item from a group; if it was vaulted off Desktop or a hidden Windows System Icon,
 * restores it right back to the Windows Desktop!
 * Safety guarantee: if a vaulted file is temporarily locked and still sits in the vault, the item
 * record is kept in the group so the file is NEVER orphaned.
 */
export async function removeItemFromDesktopGroup(
  groupId: string,
  itemId: string,
  options?: { syncSystemRegistry?: boolean }
): Promise<{
  restoredToDesktop: boolean;
  restoredPath?: string;
  removedItem?: DesktopGroupItem;
  failed?: boolean;
  groups: DesktopGroupWindow[];
}> {
  let restoredToDesktop = false;
  let restoredPath: string | undefined;
  let removedItem: DesktopGroupItem | undefined;
  let failed = false;
  let restoredSystemId: SystemDesktopIconId | null = null;
  const groups = await updateDesktopGroups(async (prev) => {
    const group = prev.find((g) => g.id === groupId);
    const item = group?.items.find((i) => i.id === itemId);
    if (!group || !item || isGroupPasswordLocked(group)) return prev;

    if (item.storageMode === 'vaulted') {
      try {
        const res = await restoreVaultedItemToDesktop(item);
        restoredToDesktop = res.ok;
        restoredPath = res.restoredPath;
      } catch {
        restoredToDesktop = false;
      }
      if (!restoredToDesktop && (await pathExists(item.currentPath))) {
        // File is still locked inside vault — keep item reference intact so it is never stranded
        failed = true;
        return prev;
      }
    } else if (item.storageMode === 'system' && item.systemIconId) {
      restoredSystemId = item.systemIconId;
      restoredToDesktop = true;
    } else {
      restoredPath = item.currentPath;
    }

    removedItem = { ...item };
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

  return { restoredToDesktop, restoredPath, removedItem, failed: failed || undefined, groups };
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
    if (
      !srcGroup ||
      !dstGroup ||
      isGroupPasswordLocked(srcGroup) ||
      isGroupPasswordLocked(dstGroup) ||
      isWidgetGroup(srcGroup) ||
      isWidgetGroup(dstGroup)
    ) {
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
      return prev.map((g) =>
        g.id === srcGroup.id
          ? {
              ...g,
              items: without,
              ...(g.sortOrder && g.sortOrder !== 'manual' ? { sortOrder: 'manual' as const } : {}),
              updatedAt: now,
            }
          : g
      );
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
 * Re-inserts a previously deleted desktop group snapshot (without items; caller re-adds items)
 * so Ctrl+Z on group deletion or clear-all preserves exact ID, coordinates, and appearance.
 */
export async function restoreDeletedDesktopGroupSnapshot(
  snapshot: DesktopGroupWindow
): Promise<DesktopGroupWindow[]> {
  return updateDesktopGroups((prev) => {
    if (prev.some((g) => g.id === snapshot.id)) return prev;
    if (snapshot.passwordProtected) {
      unlockedGroupIds.add(snapshot.id);
    }
    return [
      ...prev,
      {
        ...snapshot,
        items: [],
        updatedAt: new Date().toISOString(),
      },
    ];
  });
}

/**
 * Deletes a group window and ALWAYS restores all vaulted items AND hidden Windows System Icons
 * back to the user's Desktop first. If a vaulted file is locked and still exists in the vault,
 * it is preserved inside the group so no user file is ever orphaned.
 */
export async function deleteDesktopGroup(
  groupId: string,
  options?: { syncSystemRegistry?: boolean; lang?: AppLanguage }
): Promise<{
  restoredCount: number;
  failedCount: number;
  restoredEntries: Array<{ item: DesktopGroupItem; restoredPath?: string }>;
  deletedGroup?: DesktopGroupWindow;
  groups: DesktopGroupWindow[];
}> {
  let restoredCount = 0;
  let failedCount = 0;
  const restoredEntries: Array<{ item: DesktopGroupItem; restoredPath?: string }> = [];
  let deletedGroup: DesktopGroupWindow | undefined;
  const systemIdsToRestore: SystemDesktopIconId[] = [];
  const groups = await updateDesktopGroups(async (prev) => {
    const target = prev.find((g) => g.id === groupId);
    if (!target) return prev;
    if (isGroupPasswordLocked(target)) {
      throw new Error(gmt(options?.lang).cannotDeleteLocked);
    }
    const strandedItems: DesktopGroupItem[] = [];

    for (const item of target.items) {
      if (item.storageMode === 'vaulted') {
        try {
          const res = await restoreVaultedItemToDesktop(item);
          if (res.ok) {
            restoredCount++;
            restoredEntries.push({ item: { ...item }, restoredPath: res.restoredPath });
            continue;
          }
        } catch {
          // fall through to stranded check
        }
        if (await pathExists(item.currentPath)) {
          failedCount++;
          strandedItems.push(item);
        }
      } else if (item.storageMode === 'system' && item.systemIconId) {
        systemIdsToRestore.push(item.systemIconId);
        restoredCount++;
        restoredEntries.push({ item: { ...item } });
      } else {
        restoredEntries.push({ item: { ...item }, restoredPath: item.currentPath });
      }
    }

    if (strandedItems.length > 0) {
      const now = new Date().toISOString();
      return prev.map((g) =>
        g.id === groupId ? { ...g, items: strandedItems, updatedAt: now } : g
      );
    }

    deletedGroup = {
      ...target,
      items: target.items.map((it) => ({ ...it })),
      ...(target.todoItems ? { todoItems: target.todoItems.map((t) => ({ ...t })) } : {}),
      ...(target.weatherConfig ? { weatherConfig: { ...target.weatherConfig } } : {}),
    };
    unlockedGroupIds.delete(groupId);

    // Remove empty vault folder for this group
    const groupVault = path.join(getDesktopVaultDir(), groupId);
    await fs.rmdir(groupVault).catch(() => {});

    return prev.filter((g) => g.id !== groupId);
  });

  if (systemIdsToRestore.length > 0 && options?.syncSystemRegistry !== false) {
    await setSystemDesktopIconsHidden(systemIdsToRestore, false);
  }

  return { restoredCount, failedCount, restoredEntries, deletedGroup, groups };
}

/**
 * Restores EVERY vaulted item AND hidden Windows System Icon across all groups back to Desktop.
 */
export async function restoreAllVaultedDesktopItems(options?: {
  clearGroups?: boolean;
  syncSystemRegistry?: boolean;
  /** When true, preserves ALL password-protected groups (even currently unlocked ones) so private items never leak onto Desktop */
  preservePrivateGroups?: boolean;
}): Promise<{
  restoredCount: number;
  failedCount: number;
  restoredEntries: Array<{ groupId: string; item: DesktopGroupItem; restoredPath?: string }>;
  clearedGroups: DesktopGroupWindow[];
  groups: DesktopGroupWindow[];
}> {
  let restoredCount = 0;
  let failedCount = 0;
  const restoredEntries: Array<{ groupId: string; item: DesktopGroupItem; restoredPath?: string }> = [];
  const clearedGroups: DesktopGroupWindow[] = [];
  const systemIdsToRestore: SystemDesktopIconId[] = [];
  const groups = await updateDesktopGroups(async (prev) => {
    const nextGroups: DesktopGroupWindow[] = [];
    for (const g of prev) {
      if (isGroupPasswordLocked(g) || (options?.preservePrivateGroups && g.passwordProtected)) {
        nextGroups.push(g);
        continue;
      }
      const remainingItems: DesktopGroupItem[] = [];
      for (const item of g.items) {
        if (item.storageMode === 'vaulted') {
          try {
            const res = await restoreVaultedItemToDesktop(item);
            if (res.ok) {
              restoredCount++;
              restoredEntries.push({ groupId: g.id, item: { ...item }, restoredPath: res.restoredPath });
              continue;
            }
          } catch {
            // fall through to stranded check
          }
          if (await pathExists(item.currentPath)) {
            failedCount++;
            remainingItems.push(item);
          }
          continue;
        } else if (item.storageMode === 'system' && item.systemIconId) {
          systemIdsToRestore.push(item.systemIconId);
          restoredCount++;
          restoredEntries.push({ groupId: g.id, item: { ...item } });
          continue;
        }
        if (options?.clearGroups) {
          restoredEntries.push({ groupId: g.id, item: { ...item }, restoredPath: item.currentPath });
        } else {
          remainingItems.push(item);
        }
      }
      const groupVault = path.join(getDesktopVaultDir(), g.id);
      await fs.rmdir(groupVault).catch(() => {});

      if (options?.clearGroups && remainingItems.length === 0) {
        clearedGroups.push({
          ...g,
          items: g.items.map((it) => ({ ...it })),
          ...(g.todoItems ? { todoItems: g.todoItems.map((t) => ({ ...t })) } : {}),
          ...(g.weatherConfig ? { weatherConfig: { ...g.weatherConfig } } : {}),
        });
      } else {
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

  return { restoredCount, failedCount, restoredEntries, clearedGroups, groups };
}

interface PopulatableGroupSlot {
  group: DesktopGroupWindow;
  matchGroups: SemanticDesktopGroup[];
  isFallback?: boolean;
  pinnedItemKeys?: string[];
}

function matchPopulatableSlot(
  sem: SemanticDesktopGroup,
  fileSlots: PopulatableGroupSlot[],
  appFallbackSlot: PopulatableGroupSlot,
  fallbackSlot: PopulatableGroupSlot
): PopulatableGroupSlot {
  const direct = fileSlots.find((s) => s.matchGroups.includes(sem));
  if (direct) return direct;

  // Title keyword heuristic for custom-named profile groups whose matchGroups were left empty
  let titleMatched: PopulatableGroupSlot | null = null;
  let bestTitleScore = 0;
  for (const s of fileSlots) {
    let score = 0;
    for (const rule of GROUP_TITLE_MATCHERS) {
      if (rule.pattern.test(s.group.title) && rule.groups.includes(sem)) {
        score += 10;
      }
    }
    if (score > bestTitleScore) {
      bestTitleScore = score;
      titleMatched = s;
    }
  }
  if (titleMatched) return titleMatched;

  // Uncategorized apps/shortcuts ('other') prefer an application group instead of a Docs/Folders fallback
  return sem === 'other' ? appFallbackSlot : fallbackSlot;
}

async function populateDesktopItemsIntoGroups(params: {
  slots: PopulatableGroupSlot[];
  lang: AppLanguage;
  userDesktopOverride?: string;
  systemIconsOverride?: SystemDesktopIconId[];
}): Promise<number> {
  const fileSlots = params.slots.filter((s) => !isWidgetGroup(s.group));
  if (fileSlots.length === 0) return 0;

  let populatedCount = 0;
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

  const storedData = await loadUserData();
  const categoryOverrides = storedData.categoryOverrides ?? {};

  // Build exact pinned-item lookup (from saved custom profile slots) so manually placed icons return home
  const pinnedSlotByKey = new Map<string, PopulatableGroupSlot>();
  for (const slot of fileSlots) {
    for (const rawKey of slot.pinnedItemKeys ?? []) {
      const k = rawKey.trim().toLowerCase();
      if (k && !pinnedSlotByKey.has(k)) {
        pinnedSlotByKey.set(k, slot);
      }
    }
  }

  const rawEntries: Array<{ name: string; fullPath: string; isDirectory: boolean }> = [];
  const lnkPaths: string[] = [];
  const urlPaths: string[] = [];

  for (const dir of scanDirs) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const lower = entry.name.toLowerCase();
        if (IGNORED_DESKTOP_NAMES.has(lower) || IGNORED_DESKTOP_TEMP_RE.test(entry.name)) {
          continue;
        }
        const fullPath = path.join(dir, entry.name);
        let isDir = entry.isDirectory();
        if (!isDir && entry.isSymbolicLink()) {
          const st = await fs.stat(fullPath).catch(() => null);
          if (st?.isDirectory()) isDir = true;
        }
        rawEntries.push({ name: entry.name, fullPath, isDirectory: isDir });
        if (!isDir) {
          const ext = path.extname(entry.name).toLowerCase();
          if (ext === '.lnk') lnkPaths.push(fullPath);
          else if (ext === '.url') urlPaths.push(fullPath);
        }
      }
    } catch {
      // non-fatal if directory unreadable
    }
  }

  // Batch-resolve .lnk and .url shortcut targets so desktop apps & games categorize accurately
  const lnkTargets =
    lnkPaths.length > 0 ? await resolveShortcutTargetsBatch(lnkPaths) : new Map<string, string>();
  const urlTargets = new Map<string, string>();
  await Promise.all(
    urlPaths.map(async (p) => {
      const target = await readUrlShortcutTarget(p);
      if (target) urlTargets.set(p, target);
    })
  );

  const buckets = new Map<string, string[]>();
  const fallbackSlot =
    fileSlots.find((s) => s.isFallback) ??
    fileSlots.find((s) => FALLBACK_GROUP_TITLE_RE.test(s.group.title)) ??
    fileSlots[fileSlots.length - 1];
  const appFallbackSlot =
    fileSlots.find(
      (s) =>
        s.matchGroups.includes('other') ||
        s.matchGroups.includes('utilities') ||
        s.matchGroups.includes('browsers')
    ) ?? fallbackSlot;

  for (const entry of rawEntries) {
    const pinnedSlot = pinnedSlotByKey.get(entry.name.toLowerCase());
    let matchedSlot: PopulatableGroupSlot;
    if (pinnedSlot) {
      matchedSlot = pinnedSlot;
    } else {
      const shortcutTarget = lnkTargets.get(entry.fullPath) ?? urlTargets.get(entry.fullPath);
      const sem = classifyDesktopIcon({
        name: entry.name,
        parsingPath: entry.fullPath,
        isDirectory: entry.isDirectory,
        shortcutTarget,
        categoryOverrides,
      });
      matchedSlot = matchPopulatableSlot(sem, fileSlots, appFallbackSlot, fallbackSlot);
    }
    const targetId = matchedSlot.group.id;
    const list = buckets.get(targetId) ?? [];
    list.push(entry.fullPath);
    buckets.set(targetId, list);
  }

  // First add all items without per-group UAC prompts; collect any Public Desktop items for 1 single UAC batch
  for (const [gId, paths] of buckets.entries()) {
    const res = await addItemsToDesktopGroup(gId, paths, {
      userDesktopOverride: userDesktop,
      publicDesktopOverride: params.userDesktopOverride ? '' : desktopPaths.publicDesktop,
      insertAtStart: false,
      allowElevatedPublicMove: false,
      expandOnAdd: false,
    });
    populatedCount += res.addedCount;
  }

  // If any Public Desktop shortcuts remained in reference mode due to EPERM/EACCES, offer 1 single UAC batch move
  if (!params.userDesktopOverride && desktopPaths.publicDesktop) {
    const pubDir = desktopPaths.publicDesktop;
    const currentGroups = await listDesktopGroups();
    const pendingPairs: Array<{ groupId: string; itemId: string; src: string; dest: string }> = [];
    for (const g of currentGroups) {
      if (isWidgetGroup(g)) continue;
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
    const defaultSysSlot =
      fileSlots.find((s) => s.matchGroups.includes('system')) ?? fallbackSlot;
    const sysByGroup = new Map<string, SystemDesktopIconId[]>();
    for (const sysId of visibleSystemIcons) {
      const slot = pinnedSlotByKey.get(`system:${sysId.toLowerCase()}`) ?? defaultSysSlot;
      if (!slot) continue;
      const list = sysByGroup.get(slot.group.id) ?? [];
      list.push(sysId);
      sysByGroup.set(slot.group.id, list);
    }
    const allHiddenSys: SystemDesktopIconId[] = [];
    for (const [gId, ids] of sysByGroup.entries()) {
      const sysRes = await addSystemIconsToDesktopGroup(gId, ids, {
        lang: params.lang,
        hideOnDesktop: false,
        insertAtStart: false,
        expandOnAdd: false,
      });
      if (sysRes.addedCount > 0) {
        populatedCount += sysRes.addedCount;
        allHiddenSys.push(...ids);
      }
    }
    if (allHiddenSys.length > 0 && !params.userDesktopOverride) {
      await setSystemDesktopIconsHidden(allHiddenSys, true);
    }
  }

  return populatedCount;
}

export function buildGroupProfileSlotsFromGroups(
  groups: DesktopGroupWindow[],
  workArea: { width: number; height: number }
): DesktopGroupProfileSlot[] {
  const safeW = Math.max(400, workArea.width || 1920);
  const safeH = Math.max(300, workArea.height || 1032);
  return groups
    .filter((g) => !g.passwordProtected)
    .map((g) => {
      const kind = g.kind ?? 'files';
      const pinnedItemKeys =
        kind === 'files'
          ? Array.from(
              new Set(
                g.items
                  .map((it) => buildDesktopItemProfileKey(it))
                  .filter((k): k is string => Boolean(k))
              )
            ).slice(0, 200)
          : undefined;
      return {
        title: g.title,
        kind,
        color: g.color,
        bgOpacity: g.bgOpacity,
        ...extractAppearanceForProfile(g),
        ...(g.locked ? { locked: true } : {}),
        ...(g.collapsed ? { collapsed: true } : {}),
        xPct: Math.round(((g.anchorX ?? g.x) / safeW) * 1000) / 10,
        yPct: Math.round(((g.anchorY ?? g.y) / safeH) * 1000) / 10,
        wPct: Math.round((g.width / safeW) * 1000) / 10,
        hPct: Math.round((g.height / safeH) * 1000) / 10,
        matchGroups: Array.isArray(g.matchGroups) ? [...g.matchGroups] : [],
        isFallback: g.isFallback ? true : undefined,
        ...(pinnedItemKeys && pinnedItemKeys.length > 0 ? { pinnedItemKeys } : {}),
        ...(kind === 'weather' && g.weatherConfig ? { weatherConfig: { ...g.weatherConfig } } : {}),
      };
    });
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

  // Restore non-private vaulted items & hidden system icons while keeping all private groups safe
  await restoreAllVaultedDesktopItems({
    clearGroups: true,
    syncSystemRegistry: !params.userDesktopOverride,
    preservePrivateGroups: true,
  });

  const preservedPrivate = (await listDesktopGroups()).filter((g) => Boolean(g.passwordProtected));
  const preservedFileCount = preservedPrivate.filter((g) => !isWidgetGroup(g)).length;
  const allowedNewSlots = Math.max(0, MAX_DESKTOP_GROUPS - preservedFileCount);

  const now = new Date().toISOString();
  const slotPairs: PopulatableGroupSlot[] = tpl.groups.slice(0, allowedNewSlots).map((g, idx) => {
    const gx = Math.round((g.xPct / 100) * params.workArea.width);
    const gy = Math.round((g.yPct / 100) * params.workArea.height);
    const group: DesktopGroupWindow = {
      id: `dgrp-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      title: getGroupTemplateSlotTitle(g, params.lang ?? 'tr'),
      kind: 'files',
      x: gx,
      y: gy,
      anchorX: gx,
      anchorY: gy,
      width: Math.max(220, Math.round((g.wPct / 100) * params.workArea.width)),
      height: Math.max(160, Math.round((g.hPct / 100) * params.workArea.height)),
      color: g.color,
      bgOpacity: g.bgOpacity,
      blurEnabled: true,
      locked: false,
      collapsed: false,
      matchGroups: [...g.matchGroups],
      isFallback: g.isFallback ? true : undefined,
      items: [],
      createdAt: now,
      updatedAt: now,
    };
    return { group, matchGroups: g.matchGroups, isFallback: g.isFallback };
  });

  const createdGroups = slotPairs.map((s) => s.group);

  await updateDesktopGroups(() =>
    resolveDesktopGroupReflow(
      [...preservedPrivate, ...createdGroups],
      { width: params.workArea.width, height: params.workArea.height }
    )
  );

  let populatedCount = 0;
  if (params.autoPopulateDesktop && tpl.id !== 'blank-starter' && slotPairs.length > 0) {
    populatedCount = await populateDesktopItemsIntoGroups({
      slots: slotPairs,
      lang: params.lang,
      userDesktopOverride: params.userDesktopOverride,
      systemIconsOverride: params.systemIconsOverride,
    });
  }

  const finalGroups = await listDesktopGroups();
  return { groups: finalGroups, populatedCount };
}

/**
 * Applies a user-created custom Desktop Group Profile (file groups + optional widget groups).
 */
export async function applyDesktopGroupProfile(params: {
  profile: NamedDesktopGroupProfile;
  workArea: { x: number; y: number; width: number; height: number };
  lang: AppLanguage;
  autoPopulateDesktop?: boolean;
  userDesktopOverride?: string;
  systemIconsOverride?: SystemDesktopIconId[];
}): Promise<{
  groups: DesktopGroupWindow[];
  populatedCount: number;
}> {
  await restoreAllVaultedDesktopItems({
    clearGroups: true,
    syncSystemRegistry: !params.userDesktopOverride,
    preservePrivateGroups: true,
  });

  const preservedPrivate = (await listDesktopGroups()).filter((g) => Boolean(g.passwordProtected));
  let fileSlotsUsed = preservedPrivate.filter((g) => !isWidgetGroup(g)).length;
  let todoUsed = preservedPrivate.filter((g) => g.kind === 'todo').length;
  let weatherUsed = preservedPrivate.filter((g) => g.kind === 'weather').length;

  const now = new Date().toISOString();
  const slotPairs: PopulatableGroupSlot[] = [];

  params.profile.groups.forEach((slot, idx) => {
    const kind: DesktopGroupKind =
      slot.kind === 'todo' || slot.kind === 'weather' ? slot.kind : 'files';
    if (kind === 'todo') {
      if (todoUsed >= MAX_TODO_GROUPS) return;
      todoUsed++;
    } else if (kind === 'weather') {
      if (weatherUsed >= MAX_WEATHER_GROUPS) return;
      weatherUsed++;
    } else {
      if (fileSlotsUsed >= MAX_DESKTOP_GROUPS) return;
      fileSlotsUsed++;
    }

    const gx = Math.round((slot.xPct / 100) * params.workArea.width);
    const gy = Math.round((slot.yPct / 100) * params.workArea.height);
    const group: DesktopGroupWindow = {
      id: `dgrp-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      title: slot.title,
      kind,
      x: gx,
      y: gy,
      anchorX: gx,
      anchorY: gy,
      width: Math.max(220, Math.round((slot.wPct / 100) * params.workArea.width)),
      height: Math.max(160, Math.round((slot.hPct / 100) * params.workArea.height)),
      color: slot.color,
      bgOpacity: slot.bgOpacity,
      ...sanitizeGroupAppearancePatch(slot),
      blurEnabled: slot.blurEnabled !== false,
      locked: Boolean(slot.locked),
      collapsed: Boolean(slot.collapsed),
      matchGroups: kind === 'files' ? [...slot.matchGroups] : undefined,
      isFallback: kind === 'files' && slot.isFallback ? true : undefined,
      items: [],
      ...(kind === 'todo' ? { todoItems: [] } : {}),
      ...(kind === 'weather'
        ? {
            weatherConfig: slot.weatherConfig
              ? {
                  ...slot.weatherConfig,
                  mode:
                    slot.weatherConfig.mode === 'auto' && slot.weatherConfig.autoLocationConsent === true
                      ? ('auto' as const)
                      : ('manual' as const),
                  autoLocationConsent:
                    slot.weatherConfig.mode === 'auto' && slot.weatherConfig.autoLocationConsent === true,
                }
              : { mode: 'manual' as const, autoLocationConsent: false, city: '', unit: 'c' as const },
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    };
    slotPairs.push({
      group,
      matchGroups: slot.matchGroups,
      isFallback: slot.isFallback,
      pinnedItemKeys: kind === 'files' ? slot.pinnedItemKeys : undefined,
    });
  });

  const createdGroups = slotPairs.map((s) => s.group);
  await updateDesktopGroups(() =>
    resolveDesktopGroupReflow(
      [...preservedPrivate, ...createdGroups],
      { width: params.workArea.width, height: params.workArea.height }
    )
  );

  let populatedCount = 0;
  if (params.autoPopulateDesktop && slotPairs.some((s) => !isWidgetGroup(s.group))) {
    populatedCount = await populateDesktopItemsIntoGroups({
      slots: slotPairs,
      lang: params.lang,
      userDesktopOverride: params.userDesktopOverride,
      systemIconsOverride: params.systemIconsOverride,
    });
  }

  const finalGroups = await listDesktopGroups();
  return { groups: finalGroups, populatedCount };
}
