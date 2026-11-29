# Decisions

One line each, newest last: `YYYY-MM-DD: decision. Why.`

2026-11-29: Next.js on Vercel. Owner's choice. Hobby terms permission for a portfolio is not confirmed; see SPEC Open question 1.
2026-11-29: Pass marks 13 of 15 found, at most 2 false alarms, amount error at most 2%. Owner chose "Balanced".
2026-11-29: A separate Claude session writes the holdout. Owner's choice, to keep the builder from its answers.
2026-11-29: Case-file visual style. Owner's choice.
2026-11-29: the owner approved docs/SPEC.md with the recommended options, by running the approval script themselves. For the final score only, once code and prompts are frozen, holdout input files may be sent to Claude once, never the expected answers, with no tuning afterward.
2026-11-29: Build started after commit 77b9b0d. The coordinator session reported that the owner ran the approval script; git cannot show who ran it, so REPORT.md lists it for the owner to confirm.
2026-11-29: Shared rules win over the spec on holdout authorship (fresh subagent in a worktree, checked by a second) and hosting (owner step after the build). SPEC text left as approved.
2026-11-29: Holdout is merged unread in its own pull request after bootstrap, instead of the first pull request, so both can proceed in parallel.
2026-11-29: Open questions: Vercel terms listed as unconfirmed; 2% amount error covers found leaks only; holdout hidden by process only.
2026-11-29: shadcn init failed twice (missing module, then npm EALLOWSCRIPTS). npm's script protection left unchanged; components will be added by hand from shadcn patterns at the site step. TypeScript 5 and ESLint 9 chosen for Next.js 16 compatibility.
2026-11-29: typecheck runs next typegen first, because next-env.d.ts is not committed.
2026-11-29: Chat files may hold blank lines and # headings. The spec is silent and they carry no messages.
2026-11-29: Duplicate time lines are judged on all billed time for the client, code and month, since chargeable time has that scope. A reviewer read the rule as matching lines only; with 15 h logged and lines of 10, 10 and 5 h that reading would miss a real duplicate.
2026-11-29: Waiver month names need the year from the message or quoted date, after review.
2026-11-29: Extraction schema sent as draft-07 without the $schema key, because the CLI rejects the 2020-12 key. On Windows the script calls claude.exe directly, because the .cmd shim mangles JSON arguments.
2026-11-29: First dev extraction scored 15/15 with no tuning. Dev documents were written by the same model family, so this says little about real documents.
2026-11-29: After review, score also requires the prompt hash, all document hashes and one call per client; extraction prints no model output for holdout and can only start once.
2026-11-29: Fonts are Libre Franklin and Courier Prime (OFL), from @fontsource dev dependencies, so nothing loads from another host. shadcn's CLI was blocked (EALLOWSCRIPTS), so the UI uses native elements and Tailwind.
2026-11-29: The built-site leak check runs in npm run score, because only score may read the holdout. E2e uses PW_CHANNEL=chrome locally. On narrow screens an opened finding scrolls into view.
2026-11-29: Site review fixes: month-by-month time steps, price history and arithmetic shown, searched invoices shown when nothing was billed, totals open only counted findings, leak check opens the holdout only at its stage and looks for answer field names (finding keys are left out, because the page computes them itself).
2026-11-29: The every-step e2e test now waits for the clicked finding before counting its steps; it had a race.
2026-11-29: Logs in the system temp folder are shared by all showcase terminals and one was overwritten; this session now logs to its own scratchpad.
