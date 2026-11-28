// The shell commands a phone may run (shared/shell-allowlist.json). The worker checks the same file again.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../../shared/shell-allowlist.json', import.meta.url));
const commands: string[] = JSON.parse(readFileSync(file, 'utf8')).commands;

export function normalizeCommand(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function isAllowedShell(text: string): boolean {
  return commands.includes(normalizeCommand(text));
}

export const SHELL_ALLOWLIST: readonly string[] = commands;
