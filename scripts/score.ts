import { writeFileSync } from 'node:fs';
import { evaluate } from './lib/score.ts';

const { code, lines, scores } = evaluate('.');
lines.forEach((line) => console.log(line));
const holdout = scores.find((s) => s.setId === 'holdout');
if (holdout && process.argv.includes('--write')) {
  const { missed, falseAlarms, ...rest } = holdout;
  const summary = { ...rest, missed: missed.length, falseAlarms: falseAlarms.length };
  writeFileSync('data/runs/holdout-score.json', `${JSON.stringify(summary, null, 2)}\n`);
}
process.exit(code);
