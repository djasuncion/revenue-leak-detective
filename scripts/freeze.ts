import { writeFileSync } from 'node:fs';
import { FREEZE_FILE, frozenHashes } from './lib/score.ts';

const hashes = frozenHashes('.');
writeFileSync(FREEZE_FILE, `${JSON.stringify(hashes, null, 2)}\n`);
console.log(`Froze ${Object.keys(hashes).length} files.`);
