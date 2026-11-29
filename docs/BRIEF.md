# Revenue Leak Detective: brief

Input for `/spec`. Demand and competitors have not been researched beyond a quick search on 2026-11-29.

## Wow moment
An amount possibly unbilled, where every peso clicks through to its source.

## V1
- One invented agency, one quarter, about 5 clients: contracts, timesheets, invoices and chat notes.
- AI extracts rates, included hours, price increases and extras, each with an exact quote.
- Plain code confirms each quote exists and does all matching and arithmetic.
- Finds: unbilled hours, hours over the retainer, wrong rate, missed price increase, unbilled extra, duplicate bill.
- A person marks each: bill it, already settled, not billable, or not sure. Overbilling is shown too.
- Public demo: live review and totals; the AI reading step is replayed.

## Score
About 15 planted leaks plus traps that only look like leaks. Report found, missed, false alarms and amount error.

## Limits
- An amount is possibly unbilled, never money owed or guaranteed back.
- One currency. No accounting software connections in V1.

## Cost
$0 beyond the existing Claude plan and PC. Nothing runs unless it is started.

## Finished means
Working demo, case study (`docs/REPORT.md`) with scores and misses.

## To decide in the spec
- Tech stack, and where the public demo is hosted (check that the host's terms allow portfolio use)
- Pass marks for the score
- Who creates `eval/holdout/`, so the builder does not tune on it
- Visual style
