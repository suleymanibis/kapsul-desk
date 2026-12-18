/**
 * Kapsül Cleaning Engine Facade (Declarative Command-Based Cleaning Engine)
 *
 * Architecture:
 *  - cleaner/cleanerTypes.ts        Declarative schema (search/command/regex/rules)
 *  - cleaner/cleanerSafety.ts       Protected path/registry guardrails, whitelist & process detector
 *  - cleaner/cleanerActions.ts      Discovery (Preview/Dry-Run) + Command Executors (Delete/Shred/Truncate/SQLite VACUUM/JSON/INI/Winreg/Reboot)
 *  - cleaner/cleanerDefinitions.ts  Built-in Windows declarative cleaners + custom JSON cleaner loader
 *  - cleaner/cleanerWorker.ts       Preview & Execute orchestrator with progress & cancellation
 */

import type {
  JunkCategoryId,
  JunkCleanMode,
  JunkCleanProgress,
  JunkCleanResult,
  JunkScanResult,
} from '../../shared/types';
import {
  cancelCleanerWorker,
  executeCleanerSelection,
  isCleanerWorkerBusy,
  previewAllCleaners,
} from './cleaner/cleanerWorker';

export {
  isProtectedPath,
  isProtectedRegistryPath,
  isSafeSteamRedistPath,
  matchesWhitelist,
  detectRunningProcesses,
} from './cleaner/cleanerSafety';

export {
  inspectSqliteFreeSpace,
  executeSqliteVacuum,
  inspectJsonPrune,
  executeJsonPrune,
  pruneIniContent,
  inspectIniPrune,
  executeIniPrune,
  executeTruncateFile,
  executeShredFile,
  discoverActionCommands,
} from './cleaner/cleanerActions';

export { loadCustomCleanerRules, buildCleanerDefinitions } from './cleaner/cleanerDefinitions';
export { previewAllCleaners, executeCleanerSelection, isCleanerWorkerBusy, CLEANER_ENGINE_VERSION } from './cleaner/cleanerWorker';

export function cancelJunkClean(): void {
  cancelCleanerWorker();
}

export async function scanJunkFiles(options?: {
  whitelistPatterns?: string[];
}): Promise<JunkScanResult> {
  return previewAllCleaners(options);
}

export async function cleanSelectedJunk(params: {
  categoryIds: JunkCategoryId[];
  mode: JunkCleanMode;
  excludedPaths?: string[];
  whitelistPatterns?: string[];
  deferLockedToReboot?: boolean;
  trashItemFn: (targetPath: string) => Promise<void>;
  onProgress?: (progress: JunkCleanProgress) => void;
}): Promise<JunkCleanResult> {
  return executeCleanerSelection(params);
}
