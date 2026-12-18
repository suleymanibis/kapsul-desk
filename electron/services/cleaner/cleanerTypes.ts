import type {
  JunkActionCommandKind,
  JunkCategoryGroup,
  JunkCategoryId,
  JunkCleanMode,
  JunkCleanProgress,
  JunkFileEntry,
} from '../../../shared/types';

/**
 * Declarative search strategies for cleaner actions.
 */
export type CleanerSearchMode =
  | 'file'
  | 'glob'
  | 'walk.files'
  | 'walk.all'
  | 'walk.top'
  | 'empty-dirs'
  | 'winreg'
  | 'recycle-bin';

/**
 * Single declarative action inside a CleanerRuleDefinition.
 */
export interface CleanerActionSpec {
  search: CleanerSearchMode;
  command: JunkActionCommandKind;
  /** Target file or directory path(s). Empty/undefined skips action. */
  paths?: string[];
  /** Glob pattern when search === 'glob' (e.g. "*.log", "thumbcache_*.db"). */
  globPattern?: string;
  /** Filename must match this RegExp. */
  regex?: RegExp;
  /** Filename must NOT match this RegExp. */
  nregex?: RegExp;
  /** Full normalized path must match this RegExp. */
  wholeregex?: RegExp;
  /** Full normalized path must NOT match this RegExp. */
  nwholeregex?: RegExp;
  /** Minimum age in ms before a file becomes eligible. */
  minAgeMs?: number;
  /** Maximum recursion depth for walk.* searches. */
  maxDepth?: number;
  /** Sub-breakdown label (e.g., "Chrome", "Discord", "npm"). */
  label?: string;
  /** Dot-separated keys to strip when command === 'json-prune'. */
  jsonKeys?: string[];
  /** INI section name when command === 'ini-prune'. */
  iniSection?: string;
  /** Optional INI key inside iniSection; omit to prune entire section. */
  iniKey?: string;
  /** HKCU Registry path when command === 'winreg-delete'. */
  regPath?: string;
  /** Optional specific value name inside regPath; omit to clear all values under key. */
  regValueName?: string;
  /** Allow explicit Steam _CommonRedist paths under Program Files. */
  allowSafeSteamRedist?: boolean;
}

/**
 * Declarative cleaner rule definition.
 */
export interface CleanerRuleDefinition {
  id: JunkCategoryId;
  group: JunkCategoryGroup;
  title: string;
  description: string;
  risk: 'safe' | 'review';
  defaultSelected: boolean;
  /** Process executable names (lowercase, e.g. 'chrome.exe') to check before cleaning. */
  runningProcesses?: Array<{ exe: string; displayName: string }>;
  actions: CleanerActionSpec[];
  customRuleSource?: string;
}

/**
 * Concrete preview/execution command unit generated during discovery.
 */
export interface CleanerCommandItem {
  id: string;
  categoryId: JunkCategoryId;
  command: JunkActionCommandKind;
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  isDirectory?: boolean;
  label?: string;
  detail?: string;
  allowSafeSteamRedist?: boolean;
  // Structured command payloads
  jsonKeys?: string[];
  iniSection?: string;
  iniKey?: string;
  regPath?: string;
  regValueName?: string;
  regValueCount?: number;
}

export interface CleanerCategoryPreview {
  definition: CleanerRuleDefinition;
  commands: CleanerCommandItem[];
  sampleFiles: JunkFileEntry[];
  fileCount: number;
  totalSizeBytes: number;
  accessDenied: boolean;
  runningApps: string[];
  breakdown: Array<{ label: string; sizeBytes: number; fileCount: number }>;
  engineCommands: JunkActionCommandKind[];
}

export interface CleanerExecutionOptions {
  categoryIds: JunkCategoryId[];
  mode: JunkCleanMode;
  excludedPaths?: string[];
  whitelistPatterns?: string[];
  deferLockedToReboot?: boolean;
  trashItemFn: (targetPath: string) => Promise<void>;
  onProgress?: (progress: JunkCleanProgress) => void;
}

/**
 * User-authored JSON cleaner rule file format (%APPDATA%/kapsul-desk/cleaners/*.json).
 */
export interface CustomCleanerJsonRule {
  targetCategoryId?: JunkCategoryId;
  label: string;
  search: 'file' | 'glob' | 'walk.files';
  command: 'delete' | 'truncate' | 'json-prune' | 'ini-prune' | 'sqlite-vacuum';
  path: string;
  regex?: string;
  nregex?: string;
  minAgeHours?: number;
  maxDepth?: number;
  jsonKeys?: string[];
  iniSection?: string;
  iniKey?: string;
}
