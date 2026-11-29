# Plan: V1 (draft)

Source: `docs/SPEC.md`, which is **not approved yet**. No application code, holdout or push until the owner approves it. After that, each item is one branch and pull request, in this order.

1. Bootstrap: Next.js static export, shadcn, scripts, `verify`, `score` at stage `setup`
2. Engine: money, schemas, CSV, quote check
3. Engine: finding rules and tests, coverage at least 90%
4. Dev data and data checker; a fresh subagent writes the holdout in its own worktree and a second one checks it
5. Scorer, stages, freeze check
6. Extraction script and prompt, tuned on dev until the marks pass
7. Site: totals, findings, evidence, marks, replay, checks
8. End-to-end and axe tests, built-file leak test, real browser check
9. Freeze, then one holdout run
10. Report, README, handoff

Risks: extraction misses on dev (tune the prompt on dev only); holdout breaks the data contract (log, do not repair); `verify` needing a browser or network (keep both out of it).
