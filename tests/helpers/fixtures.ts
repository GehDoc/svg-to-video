import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures'
);

export function getFixturePath(fileName: string): string {
  const resolved = path.resolve(FIXTURES_DIR, fileName);
  if (!resolved.startsWith(`${FIXTURES_DIR}${path.sep}`)) {
    throw new Error(`Fixture path escapes tests/fixtures: ${fileName}`);
  }
  return resolved;
}

export function readTextFixture(fileName: string): string {
  return fs.readFileSync(getFixturePath(fileName), 'utf8');
}

export function readJsonFixture<T = Record<string, unknown>>(
  fileName: string
): T {
  return JSON.parse(readTextFixture(fileName)) as T;
}
