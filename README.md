# Revenue Leak Detective

Finds work a service firm did but may not have billed, with the source for each item.

**Status:** V1 is being built. No results yet.

## Problem
Service firms miss billable extras, use old rates and forget price increases, and rarely check past invoices.

## Solution
Compare contracts, timesheets and invoices, then list possible missed billing with proof for a person to review.

## Tech stack

| Part | Choice |
|---|---|
| App | Next.js static export, React, TypeScript, Tailwind |
| Checks | Vitest, Playwright, ESLint |

## Versioning policy
[Semantic Versioning](https://semver.org/), with changes in [CHANGELOG.md](CHANGELOG.md).

## Project Guidelines for AI Contributors
Follow [AGENTS.md](AGENTS.md). Scope and architecture limits are in [docs/BRIEF.md](docs/BRIEF.md). Primary goal: An amount possibly unbilled, where every peso clicks through to its source.
