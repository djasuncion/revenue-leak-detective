# Revenue Leak Detective

Finds work a service firm did but may not have billed, with the source for each item.

**Status:** V1 built, not deployed. All data is invented. On its one hidden-set run it found 14 of 15 planted leaks with 1 false alarm. Details and limits are in [docs/REPORT.md](docs/REPORT.md).

**Purpose:** personal practice in using AI and building apps with it. It is non-commercial and not for sale. It may be shown in a YouTube video.

## Problem
Service firms miss billable extras, use old rates and forget price increases, and rarely check past invoices.

## Solution
Compare contracts, timesheets and invoices, then list possible missed billing with proof for a person to review.

## Run it

Needs Node 24 or newer.

```
npm ci
npm run dev       # http://localhost:4108
npm run verify    # lint, typecheck, tests, build
npm run score     # scores the saved AI runs, no AI needed
npm run build && npm run e2e   # browser tests; needs Playwright's Chromium, or set PW_CHANNEL=chrome
```

`npm run extract -- --set dev --force` repeats the AI reading step with a local Claude Code login. A changed run must pass `npm run score` again. The hidden-set run happens once and cannot be repeated.

## Tech stack

| Part | Choice |
|---|---|
| App | Next.js static export, React, TypeScript, Tailwind |
| Data checks | Zod, Papa Parse |
| AI reading step | Claude Code, run locally; the site replays the saved run |
| Checks | Vitest, Playwright, ESLint |

## Versioning policy
[Semantic Versioning](https://semver.org/), with changes in [CHANGELOG.md](CHANGELOG.md).

## Project Guidelines for AI Contributors
Follow [AGENTS.md](AGENTS.md). Scope and architecture limits are in [docs/BRIEF.md](docs/BRIEF.md). Primary goal: An amount possibly unbilled, where every peso clicks through to its source.
