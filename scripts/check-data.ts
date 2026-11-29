import { parseArgs } from 'node:util';
import { parseSet } from '../src/data/parse.ts';
import { expectedProblems, readExpected, readInputs, type SetId } from './lib/sets.ts';

const { values } = parseArgs({ options: { set: { type: 'string' } } });
if (values.set !== 'dev' && values.set !== 'holdout') {
  console.error('Use --set dev or --set holdout');
  process.exit(2);
}
const id: SetId = values.set;
const parsed = parseSet(readInputs(id));
const messages = parsed.ok ? [] : parsed.problems.map((p) => `${p.file}${p.row ? ` row ${p.row}` : ''}: ${p.rule}`);
let clientCount = 5;
if (parsed.ok) clientCount = parsed.data.clients.length;
try {
  messages.push(...expectedProblems(readExpected(id), id, clientCount).map((m) => `expected.json: ${m}`));
} catch {
  messages.push('expected.json: missing or does not match the format');
}
messages.forEach((m) => console.error(m));
console.log(`${id}: ${messages.length} problem${messages.length === 1 ? '' : 's'}`);
process.exit(messages.length ? 1 : 0);
