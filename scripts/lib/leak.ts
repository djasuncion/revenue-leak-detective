import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readInputs, setDir, type SetId } from './sets.ts';

const MIN_LENGTH = 40;
// Field names that appear only in an answer file.
const ANSWER_FIELDS = ['amountCentavos', 'looksLike'];

function builtText(dir: string): string {
  return readdirSync(dir, { withFileTypes: true }).map((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return builtText(path);
    return /\.(html|js|css|txt|json)$/.test(entry.name) ? readFileSync(path, 'utf8') : '';
  }).join('\n');
}

function reasons(id: SetId, root: string): string[] {
  const path = join(root, setDir(id), 'expected.json');
  if (!existsSync(path)) return [];
  try {
    const expected = JSON.parse(readFileSync(path, 'utf8')) as { leaks: { why: string }[]; traps: { why: string }[] };
    return [...expected.leaks, ...expected.traps].map((x) => x.why).filter((why) => why.length >= 20);
  } catch {
    // A parser message could quote the file, so it is not passed on.
    throw new Error(`the ${id} answer file could not be read`);
  }
}

const lines = (files: Record<string, string>) => Object.values(files).flatMap((text) => text.split(/\r?\n/));

/** The holdout is opened only at its stage. */
function holdoutOpen(root: string): boolean {
  const path = join(root, 'eval/stage.json');
  return existsSync(path) && (JSON.parse(readFileSync(path, 'utf8')) as { stage?: string }).stage === 'holdout';
}

/** Counts answer text and holdout input lines found in the built site. Never returns the text itself. */
export function leakedStrings(root: string, out = 'out'): number {
  const built = builtText(join(root, out)).replace(/\\+"/g, '"');
  const secret = [...ANSWER_FIELDS, ...reasons('dev', root)];
  if (holdoutOpen(root)) {
    const dev = new Set(lines(readInputs('dev', root)));
    const holdout = lines(readInputs('holdout', root)).filter((l) => l.length >= MIN_LENGTH && !dev.has(l));
    secret.push(...reasons('holdout', root), ...holdout);
  }
  return [...new Set(secret)].filter((text) => built.includes(text)).length;
}
