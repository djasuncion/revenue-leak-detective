import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseSet } from '../src/data/parse.ts';
import type { Run } from '../src/data/run.ts';
import { hashText } from './lib/hash.ts';
import { promptHash, readPrompt, schemaText } from './lib/request.ts';
import { FREEZE_FILE, frozenHashes, sameHashes } from './lib/score.ts';
import { readInputs, runFile, type SetId } from './lib/sets.ts';

const MODEL = 'claude-opus-5-5';

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values } = parseArgs({ options: { set: { type: 'string' }, force: { type: 'boolean' } } });
if (values.set !== 'dev' && values.set !== 'holdout') stop('Use --set dev or --set holdout.');
const id: SetId = values.set;
const hidden = id === 'holdout';
const started = join(dirname(runFile(id)), 'started.txt');

if (hidden) {
  if (!existsSync(FREEZE_FILE)) stop('Freeze first: npm run freeze');
  const frozen = JSON.parse(readFileSync(FREEZE_FILE, 'utf8')) as Record<string, string>;
  if (!sameHashes(frozen, frozenHashes('.'))) stop('A frozen file changed.');
  if (existsSync(started) || existsSync(runFile(id))) stop('The holdout run was already started. It happens once.');
} else if (existsSync(runFile(id)) && !values.force) {
  stop('A dev run exists. Use --force to replace it.');
}

const inputs = readInputs(id);
const parsed = parseSet(inputs);
if (!parsed.ok) stop(`The ${id} data breaks the contract (${parsed.problems.length} problems).`);
const { data } = parsed;
const prompt = readPrompt();

// The Windows shim is a .cmd file that breaks JSON arguments, so call the program it points to.
const CLAUDE = process.platform === 'win32'
  ? join(spawnSync('npm root -g', { encoding: 'utf8', shell: true }).stdout.trim(), '@anthropic-ai/claude-code/bin/claude.exe')
  : 'claude';
const cliVersion = spawnSync(CLAUDE, ['--version'], { encoding: 'utf8' }).stdout?.trim();
if (!cliVersion) stop('Claude Code was not found.');

mkdirSync(dirname(runFile(id)), { recursive: true });
if (hidden) writeFileSync(started, `${new Date().toISOString()}\n`);
const emptyDir = mkdtempSync(join(tmpdir(), 'rld-'));

type Reply = { facts: unknown[]; model: string };

function askOnce(clientId: string): Reply | string {
  const files = Object.keys(data.docs)
    .filter((f) => f === `chats/${clientId}.md` || new RegExp(`^contracts/${clientId}(-a\\d+)?\\.md$`).test(f));
  const body = files.map((f) => `<document file="${f}">\n${data.docs[f]}\n</document>`).join('\n\n');
  const run = spawnSync(CLAUDE, ['-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence',
    '--model', MODEL, '--output-format', 'json', '--json-schema', schemaText], {
    cwd: emptyDir,
    input: `${prompt}\n\nClient: ${clientId}\n\n${body}\n`,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 15 * 60 * 1000,
  });
  const detail = hidden ? '' : `: ${(run.stderr ?? '').slice(0, 300)}`;
  if (run.error || run.status !== 0) return `claude failed (status ${run.status})${detail}`;
  try {
    const reply = JSON.parse(run.stdout) as { is_error?: boolean; structured_output?: { facts?: unknown[] }; modelUsage?: object };
    if (reply.is_error || !reply.structured_output?.facts) return 'no structured output';
    return { facts: reply.structured_output.facts, model: Object.keys(reply.modelUsage ?? {}).join(', ') || MODEL };
  } catch {
    return 'output was not JSON';
  }
}

const calls: Run['calls'] = [];
const models = new Set<string>();
let failure = '';
for (const { clientId } of data.clients) {
  let reply = askOnce(clientId);
  if (typeof reply === 'string') {
    console.error(`retrying once: ${reply}`);
    reply = askOnce(clientId);
  }
  if (typeof reply === 'string') {
    failure = reply;
    break;
  }
  models.add(reply.model);
  calls.push({ clientId, facts: reply.facts });
  console.log(hidden ? `call ${calls.length} of ${data.clients.length} done` : `${clientId}: ${reply.facts.length} facts`);
}
rmSync(emptyDir, { recursive: true, force: true });
if (failure) stop(`Stopped: ${failure}`);

const run: Run = {
  setId: id,
  date: new Date().toISOString(),
  cliVersion,
  model: [...models].join(', '),
  promptHash: promptHash(),
  inputHashes: Object.fromEntries(Object.keys(data.docs).sort().map((f) => [f, hashText(inputs[f]!)])),
  calls,
};
writeFileSync(runFile(id), `${JSON.stringify(run, null, 1)}\n`);
console.log(`Wrote ${runFile(id)}`);
