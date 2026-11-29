import { existsSync, readFileSync } from 'node:fs';
import { App } from '@/components/app';
import type { HoldoutScore } from '@/components/reading';
import { runSchema } from '@/data/run';
import { readInputs, runFile } from '../../scripts/lib/sets';

const HOLDOUT_SCORE = 'data/runs/holdout-score.json';

export default function Page() {
  const run = runSchema.parse(JSON.parse(readFileSync(runFile('dev'), 'utf8')));
  const holdout = existsSync(HOLDOUT_SCORE) ? (JSON.parse(readFileSync(HOLDOUT_SCORE, 'utf8')) as HoldoutScore) : null;
  return <App files={readInputs('dev')} run={run} holdout={holdout} />;
}
