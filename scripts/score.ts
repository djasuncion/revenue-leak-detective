import { existsSync, writeFileSync } from 'node:fs';
import { leakedStrings } from './lib/leak.ts';
import { evaluate } from './lib/score.ts';

const { code, lines, scores } = evaluate('.');
lines.forEach((line) => console.log(line));
const holdout = scores.find((s) => s.setId === 'holdout');
if (holdout && process.argv.includes('--write')) {
  const { missed, falseAlarms, ...rest } = holdout;
  const summary = { ...rest, missed: missed.length, falseAlarms: falseAlarms.length };
  writeFileSync('data/runs/holdout-score.json', `${JSON.stringify(summary, null, 2)}\n`);
}
let leaked = 0;
if (existsSync('out')) {
  leaked = leakedStrings('.');
  console.log(`built site: ${leaked} answer or holdout strings found`);
} else console.log('built site: not checked, run npm run build first');
process.exit(leaked ? 1 : code);
