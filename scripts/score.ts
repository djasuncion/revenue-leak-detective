import { readFileSync } from 'node:fs';

const { stage } = JSON.parse(readFileSync('eval/stage.json', 'utf8')) as { stage: unknown };
if (stage !== 'setup') {
  console.error(`Stage "${String(stage)}" needs the scorer, which is not built yet.`);
  process.exit(1);
}
console.log('Stage setup: not scored.');
