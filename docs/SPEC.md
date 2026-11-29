# Spec: Revenue Leak Detective (V1)

Status: Draft (awaiting owner approval)

Based on [BRIEF.md](BRIEF.md). Owner choices on 2026-11-29: Next.js on Vercel, balanced pass marks, holdout from a separate Claude session, case-file style. Everything else here is a proposal that the owner accepts by approving this spec.

## Objective

Show a service firm's owner or finance lead the work that may not have been billed in one quarter. Every peso opens its calculation, invoice and timesheet rows, and exact contract or chat quotes. The portfolio audience is potential clients.

Success: without an account or instructions, a visitor can see the total, open the evidence for a finding and mark it.

Wording: use "possibly unbilled" and "possibly overbilled". Never say owed, recovered or guaranteed. The page says the company, people and data are invented.

## V1 behavior

1. Claude Code reads contracts and chats locally and returns structured facts with exact quotes. The output is saved and committed.
2. Plain code validates facts, locates quotes, matches records, calculates findings and scores them. It makes no AI calls.
3. The public site shows the dev set. The AI reading step is a labeled replay of the saved run. Matching and totals run live in the browser.
4. A person marks each finding. Totals update immediately and marks persist in that browser only.

Assumptions: PHP only, amounts before VAT, English documents, one agency per set, Q3 2026 (July to September), Asia/Manila dates, desktop first but usable at 360 px wide.

## Tech stack

- Next.js 16 (App Router, `output: 'export'`), React 19, strict TypeScript, Tailwind 4, shadcn/ui, ESLint
- Zod 4 for input and AI-output validation, a CSV parser, Vitest 5, Playwright with axe
- Use the newest mutually compatible versions, even if that means an older TypeScript or ESLint major, and log the choice. `package-lock.json` pins them.
- Node 24 is the target (`engines: ">=24"`), matching CI. The local machine runs 26, so use nothing newer than 24 supports.
- No server, database, analytics, cookies, API routes or environment variables
- Set up shadcn before UI work: `npx shadcn@latest init`. The shadcn MCP server (`npx shadcn@latest mcp init --client claude`, restart, check `/mcp`) is optional and the build must not depend on it.

**Host:** Vercel, chosen by the owner. Its terms, read on 2026-11-29 (`vercel.com/legal/terms`, section 4, updated 2026-10-19), limit Hobby to "personal or non-commercial use". The pages read do not say whether a portfolio meant to attract clients counts, so permission is **not confirmed** (Open question 1). Static files keep the site portable. The terms also allow AI training on Hobby content unless opted out in Team settings.

## Data contract

The dev and holdout authors both follow this section and the finding rules. Both sets have the same files:

```
set.json         {setId, agency, demoData: true, quarterStart, quarterEnd, invoicesThrough}
clients.json     [{clientId, name}]
contracts/*.md   <clientId>.md, amendments <clientId>-a1.md, <clientId>-a2.md, ...
chats/*.md       <clientId>.md
timesheets.csv   entryId,clientId,date,person,chargeCode,jobCode,hours,billable,description
invoices.csv     lineId,invoiceNo,clientId,invoiceDate,serviceMonth,kind,chargeCode,jobCode,description,quantity,unitPrice,amount,creditsLineId
expected.json    answers, format under Score
```

- UTF-8; CRLF is read as LF. CSV is RFC 4180 with a header. IDs are unique within a set. CSV and JSON dates are ISO.
- `clientId` is 3 capital letters. Timesheets fall inside the quarter. Invoices for that work may be dated through `invoicesThrough`.
- `serviceMonth` is `YYYY-MM`. `chargeCode` is capitals. `RET` means the monthly retainer fee and time logged to it; `OVER` is retainer overage on an invoice. Other codes (such as `DESIGN`) are hourly. Contracts name each code beside its role or fee.
- `jobCode` is `X-<clientId>-NN`, used only for fixed-price extras. Time on a job leaves `chargeCode` empty and is never billed hourly.
- `kind` is `hours`, `retainer`, `overage`, `extra` or `credit`. Retainer and extra quantity is 1. `amount` = quantity × unitPrice. A credit reverses one whole line: same quantity, negative unitPrice and amount, `creditsLineId` set.
- Hours are multiples of 0.25. `billable` is `yes` or `no`.
- Text formats: money `PHP 1,234.50` (centavos optional), dates `1 August 2026`, time `20 hours`, percent `8%`. A chat message is one line: `[2026-07-14 09:32] Name (Agency): text` or `(Client)`.
- Rates and increases start on the first day of a month. A client has at most one retainer. The message or amendment that approves, declines, cancels or includes an extra names its job code.

## AI reading step

`npm run extract -- --set dev|holdout` makes one call per client. Each prompt holds that client's contracts and chats and nothing else from the set. The script never opens `expected.json`. It runs from an empty temporary directory, with the prompt on stdin:

```
claude -p --safe-mode --tools "" --strict-mcp-config --no-session-persistence --model claude-opus-5-5 --output-format json --json-schema <schema>
```

One retry is allowed for a process error or invalid JSON, never for a poor answer. Document text is data; instructions inside it must not change the task. The result is saved to `data/runs/dev/extraction.json` or `eval/runs/holdout/extraction.json` with date, CLI version, reported model, prompt and input hashes, and the raw facts. It is never hand-edited.

Every fact has `id`, `clientId`, `type` and `evidence: [{file, quote}]`:

| Type | Fields |
|---|---|
| `rate` | chargeCode, amount, effectiveFrom |
| `retainer` | monthlyFee, includedHours, rollover (`none` or `next_month`), overageRate, effectiveFrom |
| `increase` | chargeCode (`RET` for the fee, `OVER` for the overage rate), newAmount or percent, effectiveFrom, conditional |
| `notice` | chargeCode and effectiveFrom of the conditional increase it triggers |
| `cap` | chargeCode, maxHours per month |
| `extra` | jobCode, status (`approved`, `declined`, `cancelled`, `included`), amount when approved, date |
| `waiver` | target (`increase`, `charge` or `job`), chargeCode or jobCode, fromMonth, toMonth. Covers agreed free work and items settled another way |

### Quote check

1. The quote is a non-empty exact substring of the named file and occurs exactly once. There is no fuzzy matching. Code computes its line and character offsets.
2. A chat quote stays within one message. A contract quote does not cross a blank line.
3. Every amount, percent, hour count, charge code, job code and contract effective date in the fact is found in its quotes, parsed from the formats above. `conditional`, `rollover`, `status` and waiver `target` are AI judgments and are labeled so beside the quote.
4. An extra's date is its message date or a date quoted from an amendment. Waiver months appear in its quotes as a date or month name, or equal the message's month.
5. A fact that fails is rejected, never used in arithmetic, and listed with its reason.

A needed fact that is missing, or conflicting facts for the same item and date, give a **could not check** row with no amount. It is never treated as zero.

## Finding rules

Money is integer centavos and time is integer minutes. Round half up to the centavo once per calculation. Apply in this order:

1. **Credits.** Remove each credit and the line it reverses.
2. **Effective price.** Take the latest `rate` or `retainer` starting on or before the month, then apply, in date order, increases that start after that base and on or before the month. A percent applies to the price just before it. A conditional increase needs a matching `notice`. A waived increase is skipped in its waived months and applies after them.
3. **`duplicate_bill` (over).** Lines match on client, kind, chargeCode, jobCode, service month, quantity and unitPrice. For retainer and extra lines, every match after the first (by invoice date, then lineId) is a duplicate. For hours and overage lines, a later match is a duplicate only while the group's billed time exceeds its chargeable time by at least that line's quantity. Amount: the line's amount. Remove duplicates before the next rules.
4. **`missed_increase` (under).** The unit price is below the effective price and equals the price just before an increase that now applies. Amount: difference × quantity, one finding per line.
5. **`wrong_rate` (under or over).** Any other unit price different from the effective price on an hours, retainer or overage line. Amount: absolute difference × quantity, one finding per line.
6. **`unbilled_hours` (under).** By client, month and hourly code: billable logged time, limited by any cap, less billed time, when positive, at the effective price.
7. **`over_retainer` (under).** Billable `RET` time beyond available time, less billed overage time, when positive, at the effective `OVER` price. Available time is included time plus, with `next_month` rollover, the previous month's unused included time. Carried time lasts one month, and nothing carries into the quarter's first month.
8. **`unbilled_extra` (under).** The job's latest status is `approved` and its billed total by `invoicesThrough` is below the approved amount. Amount: the shortfall.

Chargeable time in rule 3 is the billable time before subtracting billed time in rule 6 or 7. A `charge` waiver suppresses rules 6 and 7 for its code and months (`RET` for overage). A `job` waiver suppresses rule 8.

Billed time above logged time other than duplicates, extras billed above the approved amount, and missing retainer invoices are out of scope, and authors must not plant them. Unknown codes and malformed rows stop the run and name the file and row. One peso counts in at most one finding. Under and over are never netted.

## Score

`expected.json`:

```json
{
  "setId": "dev",
  "leaks": [{ "id": "L01", "kind": "unbilled_hours", "direction": "under", "key": "ABC|2026-07|DESIGN", "amountCentavos": 450000, "why": "..." }],
  "traps": [{ "id": "T01", "key": "ABC|2026-08|RET", "looksLike": "over_retainer", "why": "rollover covers it" }]
}
```

Keys: `unbilled_hours` and `over_retainer` use `client|month|chargeCode` (`RET` for over_retainer). `unbilled_extra` uses `client|jobCode`. Line findings use `client|lineId`.

Each set has 5 clients, exactly 15 leaks and exactly 10 traps:

- Two or more leaks of each of the 6 kinds, with a `wrong_rate` in each direction.
- One or more traps of each: rollover, cap, extra cancelled later, included extra, waived increase, conditional increase without notice, credited duplicate, legitimate split billing, late invoice. The tenth is the author's choice.
- At least 3 leaks and 2 traps depend on ordinary chat wording that does not name a finding type.
- Ordinary billing with no problem, and one document with text that tries to instruct an AI reader.

Definitions:

- **Found:** a finding with the same kind, direction and key as a leak. **Missed:** a leak not found.
- **False alarm:** every other finding, on a trap or not. Could-not-check rows are reported separately and never count as found.
- **Amount error:** sum of |found − expected| over found leaks, divided by all planted centavos. Missed pesos are reported separately.

**Pass marks, for dev and holdout each:** at least 13 of 15 found, at most 2 false alarms, amount error at most 2%, and every fact used or displayed as evidence passes the quote check.

`npm run score` is deterministic and recomputes everything from committed extractions, because CI has no Claude. It prints counts for each set and per-item results for dev. Holdout per-item results go in the report after the one run. `eval/stage.json` only moves forward:

- `setup`: data files checked, prints "not scored". For the first pull requests only.
- `dev`: dev extraction required and gated. Holdout is not opened.
- `holdout`: both required and gated.

A file missing at its stage fails. Tests cover each stage.

### Holdout protocol

1. Before the build, the owner starts a fresh Claude session. It may read this spec and the project and shared rules, but not `data/dev/` or application code. It writes a different invented agency to `eval/holdout/`, computes amounts from the rules above with a throwaway script, checks for secrets and real names, and commits to local branch `chore/holdout`, made from `docs/spec`. It does not push. The owner spot-checks the answers.
2. The builder's first branch starts from `chore/holdout`, so its first pull request adds the spec, holdout, `package.json` and lockfile together. The builder and its reviewers view that folder only with `git diff --stat`.
3. The builder writes the dev inputs and answers. Build and tune on `data/dev/` until its marks pass. Then write `eval/freeze.json`: LF-normalized hashes of the prompt, schemas, extraction script, engine, scorer and holdout inputs and answers. Merge it. A script makes the hashes, so nobody reads the holdout.
4. Run holdout extraction **once**. Only holdout contracts and chats enter that frozen prompt, after the freeze. `expected.json` never enters any prompt, and no builder or reviewer prompt holds holdout content. This step needs the owner's approval (Open question 4). Then set the stage to `holdout`, score, and commit the raw result.
5. Score fails if a frozen file changed. The first result is published in `REPORT.md` whatever it is. If it misses a mark, do not tune, rerun or relax anything: leave that pull request open and stop for the owner. A later fix needs a new holdout.
6. If the holdout breaks the data contract, log the validator message and stop that part. The builder does not repair it.

Disclose in the report: Claude models wrote both the holdout and the extraction, so results on real, messier documents may be worse.

## Site

One page. A finding is addressable by URL hash (`#f=<findingId>`).

- **Total:** possibly unbilled, large; possibly overbilled, separate. Each opens the findings behind it.
- **Findings:** kind, client, month, amount, mark. Filter by client, kind, direction and mark.
- **Evidence:** finding on one side, source on the other. The arithmetic is shown line by line, and each operand opens its source: the invoice row, timesheet rows, or the document scrolled to the highlighted quote.
- **Marks:** Bill it, Already settled, Not billable, Not sure. On overbilling, "Bill it" is shown as "Correct it". New findings are unmarked. Already settled and Not billable leave the headline total; the others stay. A subtotal is shown for each mark. Undo and reset are available; reset confirms inside the page.
- **Replay:** steps through the saved AI reading, labeled "Replay of a saved run" with the model and date from the run file.
- **Checks:** rejected facts, could-not-check rows and, once it exists, the holdout score from a generated file.
- Marks are kept in `localStorage` by finding id and data hash. If storage is blocked the page still works and says marks will not be saved.

**Style: case file.** Warm paper, ink text, highlighter on quoted passages, one red accent, tabular figures, thin rules. Evidence is the decoration: no mascots, fake stamps, gradients or glass. Retheme shadcn so it does not look default. Fonts are self-hosted with a license that allows publication. Light theme only. Highlights have a non-color cue, and reduced motion is respected.

## Commands

```
npm run dev          next dev -p 4108
npm run lint         eslint .
npm run typecheck    tsc --noEmit
npm run test         vitest run
npm run build        next build (writes out/)
npm run verify       lint, typecheck, test, build
npm run score        score committed runs
npm run extract -- --set dev|holdout      local only, uses Claude Code
npm run check:data -- --set dev|holdout   prints file, row and rule, never values
npm run e2e          Playwright and axe against out/ on port 4208
```

`verify` and `score` work on Ubuntu with Node 24 after `npm ci`, with no Claude, browser or network.

## Project structure

```
src/app/         page, layout, theme
src/components/  UI (ui/ holds shadcn)
src/engine/      pure rules, money, quote check: no I/O, React or Node APIs
src/data/        schemas and loading
scripts/         extract, score, check-data
prompts/         extraction prompt
data/dev/        tuning inputs and answers
data/runs/dev/   saved dev extraction
eval/holdout/    holdout inputs and answers
eval/runs/       saved holdout extraction
tests/, e2e/     Vitest, Playwright
docs/            BRIEF, SPEC, DECISIONS, REPORT
```

## Code style

```ts
export type Centavos = number & { readonly __unit: 'centavos' };

export function priceForMinutes(rate: Centavos, minutes: number): Centavos {
  return Math.floor((rate * minutes + 30) / 60) as Centavos;
}
```

Small pure functions, named exports, kebab-case file names, no `any`, no floating-point pesos. Comments only where the reason is not obvious. Every calculated amount carries its source references.

## Testing strategy

- Vitest, test first, on small fixtures in `tests/`, never on holdout. Each finding rule has a positive, boundary and trap case. Cover rounding, rollover, caps, credits, duplicates, waivers, conditional increases and rules that interact.
- Quote check: altered, repeated, cross-message, wrong-file and wrong-number quotes, and injected instructions.
- Scorer: perfect, miss, false alarm, wrong direction, wrong amount, missing file, changed frozen file.
- Invariants on dev: every finding has a source, totals equal the sum of findings, and no peso is counted twice.
- Playwright: open findings from the total, follow operands, mark, reload, undo, reset, blocked storage, keyboard only, 360 px. axe reports no serious or critical issue. Also check in a real browser.
- Engine line and branch coverage is at least 90%.

## Boundaries

- **Always:** follow `F:/dev/showcase/AGENTS.md`, validate inputs, run `verify` and `score` before a merge, log choices in `DECISIONS.md`, update `CHANGELOG.md`.
- **Ask first** (unattended: do not do it; log and continue): runtime dependencies beyond this stack; changes to the data contract, finding rules or pass marks; any new hosted service.
- **Never:** tune on or print holdout answers; edit saved AI output, tests or answers to pass; edit `.github/workflows/`; send data anywhere except Claude Code locally; use real companies or people; connect the Vercel account.

## Success criteria

1. `npm run verify` and `npm run score` pass on `main` in CI.
2. Dev and the first holdout run meet the pass marks. `REPORT.md` shows commands, dates, output, misses and false alarms.
3. From a finding, every displayed peso reaches its source in at most 2 clicks. An e2e test covers all dev findings.
4. Every displayed AI fact passes the quote check, and every rejected fact is listed with its reason.
5. Marks change totals as specified and survive a reload.
6. `npm run e2e` passes on `out/`, with no console errors or requests to other hosts.
7. A test on the built files finds no `expected.json` content and no holdout content other than the aggregate score.
8. README, CHANGELOG and `docs/REPORT.md` (case study) are complete.
9. The demo works in a real browser on its Vercel URL. If the owner has not connected Vercel, this is reported as blocked.

## Owner steps

1. Resolve the open questions, then change the line at the top to `Status: Approved`.
2. Run the holdout session and spot-check its answers.
3. Import the repo in Vercel (no environment variables) and opt out of AI training.

## Out of scope (deferred)

- Accounting and timesheet connections: brief limit.
- Other currencies, VAT, discounts, milestones and mid-month rate changes: each adds rule and answer ambiguity.
- Billed time above logged time, overbilled extras and missing retainer invoices: outside the six kinds.
- Uploads, live AI in the demo, accounts and shared marks: need a backend or API key.
- PDFs, scans, other languages, dark theme, exports and messages: not needed for the wow moment.

## Open questions

1. **Vercel terms:** accept the unconfirmed Hobby terms, or choose another host? A paid plan would break the $0 limit. The site is static, so switching changes only deployment.
2. **Amount error:** the 2% covers found leaks only, because counting a missed leak in full would usually fail the mark even at 14 of 15. Is that what you meant?
3. **Hidden holdout:** it is committed to a public repo, so the builder is kept from it by process, not access control. Is that enough?
4. **Shared rule:** `F:/dev/showcase/AGENTS.md` says never put `eval/holdout/` in a prompt, but the AI cannot be scored on documents it never reads. Do you approve the single exception in holdout step 4 (contracts and chats only, once, after the freeze)? Without it, an unattended run must stop there.
