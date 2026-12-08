/**
 * Reads momentum.config.json (your personal settings, gitignored) from the project root, for Node code:
 * vite.config.js and the career-ops sync. Returns {} when the file is missing, and warns (without printing the
 * file) when it isn't valid JSON, so src/config.js DEFAULTS apply.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_FILE = join(ROOT, 'momentum.config.json');

export function loadConfigFile(file = CONFIG_FILE) {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    console.warn(`! ${file} is not valid JSON: using the default settings.`);
    return {};
  }
}
