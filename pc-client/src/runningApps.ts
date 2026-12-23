import path from 'path';
import { execFile } from 'child_process';
import type { DiscoveredApp } from './types';

const PROCESS_LIST_TIMEOUT_MS = 3000;
const PROCESS_LIST_MAX_BYTES = 4 * 1024 * 1024;
const MAX_RUNNING_IDS = 500;

export type ProcessLister = (platform: NodeJS.Platform) => Promise<string[]>;

export const normalizeProcessName = (value: string): string =>
  path
    .basename(value.trim().replace(/\\/g, '/'))
    .replace(/\.(exe|lnk|app|desktop)$/i, '')
    .toLowerCase();

const runFile = (command: string, args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: PROCESS_LIST_TIMEOUT_MS, maxBuffer: PROCESS_LIST_MAX_BYTES, windowsHide: true },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
  });

// Process names only: no arguments or paths ever leave this function, so
// command lines (which can hold secrets) are never read or sent.
export const parseProcessList = (platform: NodeJS.Platform, output: string): string[] => {
  const lines = output.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (platform === 'win32') {
    // tasklist /fo csv /nh -> "Image Name","PID",...
    return lines
      .map((line) => /^"([^"]+)"/.exec(line)?.[1])
      .filter((name): name is string => !!name)
      .map(normalizeProcessName);
  }
  return lines.map(normalizeProcessName);
};

export const listProcessNames: ProcessLister = async (platform) => {
  if (platform === 'win32') {
    return parseProcessList(platform, await runFile('tasklist', ['/fo', 'csv', '/nh']));
  }
  return parseProcessList(platform, await runFile('ps', ['-axo', 'comm=']));
};

export const candidateNames = (app: DiscoveredApp): string[] => {
  const fromTarget = normalizeProcessName(app.target);
  const fromName = app.name.toLowerCase().replace(/\s+/g, '');
  return [fromTarget, fromName].filter((name) => name.length >= 2);
};

export const matchRunningApps = (apps: DiscoveredApp[], processNames: string[]): string[] => {
  const running = new Set(processNames);
  const ids: string[] = [];
  for (const app of apps) {
    if (candidateNames(app).some((name) => running.has(name))) {
      ids.push(app.id);
      if (ids.length >= MAX_RUNNING_IDS) break;
    }
  }
  return ids;
};

export const findRunningAppIds = async (
  apps: DiscoveredApp[],
  platform: NodeJS.Platform = process.platform,
  lister: ProcessLister = listProcessNames
): Promise<string[]> => matchRunningApps(apps, await lister(platform));
