import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SystemTelemetry } from '../../shared/types';
import { getKnownWindowsPaths } from './windowsPaths';

export async function getSystemTelemetry(): Promise<SystemTelemetry> {
  const home = os.homedir();
  const quickPaths = getKnownWindowsPaths();
  let diskFreeBytes = 0;
  let diskTotalBytes = 0;

  try {
    const driveRoot = path.parse(home).root || 'C:\\';
    const stat = await fs.statfs(driveRoot);
    diskFreeBytes = Number(stat.bavail) * Number(stat.bsize);
    diskTotalBytes = Number(stat.blocks) * Number(stat.bsize);
  } catch {
    // fallback zeros if unavailable
  }

  return {
    hostname: os.hostname(),
    username: os.userInfo().username,
    osVersion: `${os.type()} ${os.release()}`,
    uptimeSeconds: Math.floor(os.uptime()),
    totalMemBytes: os.totalmem(),
    freeMemBytes: os.freemem(),
    diskFreeBytes,
    diskTotalBytes,
    quickPaths,
  };
}
