# Revenue Leak Detective: report

All companies, people and amounts are invented demo data. An amount here is **possibly unbilled**, never money owed.

## The problem and what was built

A service firm can do work and not bill it: hours over a retainer, an old rate, a missed price increase, an extra approved in chat. Comparing contracts, timesheets, invoices and chats by hand is slow, so past invoices are rarely checked.

The demo covers one invented agency, five clients and one quarter:

- Claude Code reads each client's contracts and chat and returns billing terms, each with an exact quote. This runs locally. The site replays the saved run.
- Plain code rejects any fact whose quote or figures it cannot find, then does all matching and arithmetic. For each finding, every line of the working opens its invoice rows, timesheet rows or highlighted quote in one click.
- A person marks each finding. Possible overbilling is totalled separately and never subtracted.

The code cannot judge meaning. Whether an extra was approved, an increase is conditional or hours carry over is read by the AI and labeled that way beside the quote. A quote that holds two amounts also passes even if the AI picked the wrong one.

## Result

V1 is built. It passes its pass marks on the dev set and on the **first and only** hidden-set run. It is not deployed: connecting Vercel is an owner step.

| Pass mark | Required | Dev set | Hidden set |
|---|---|---|---|
| Planted leaks found | at least 13 of 15 | 15 of 15 | 14 of 15 |
| False alarms | at most 2 | 0 | 1 |
| Amount error on found leaks | at most 2% | 0.00% | 0.00% |
| Facts passing the quote check | every fact used | 25 accepted, 0 rejected | 35 accepted, 0 rejected |
| Planted amount | | PHP 140,350.00 | PHP 177,457.50 |
| Missed amount | | PHP 0.00 | PHP 4,000.00 |

**Do not read the dev score as evidence of accuracy.** The builder wrote the dev documents, the engine and the prompt, and the first extraction scored 15 of 15 with no tuning. The hidden score is the more useful one, with the limits below.

## Misses and false alarms

The hidden set had **one missed leak (PHP 4,000.00)** and **one false alarm**. Which items they were, and why, is not known: the builder never opened the set, and the scorer prints counts only for it. Nothing was changed or rerun after the score. Looking into them is reasonable now, but any fix needs a new hidden set before a new score means anything.

The 0.00% amount error covers found leaks only. It does not count the missed PHP 4,000.00 or the amount of the false alarm.

## How independent the hidden set was

- A fresh subagent of this build wrote it in its own worktree from the spec, and a second one checked it against the spec: 15 of 15 leaks and amounts reproduced, no other findings. No person has read it.
- Claude models wrote the hidden set and did the extraction. Real documents are longer and messier, so expect worse results on them.
- It is in a public repository. The builder was kept from it by process, not by access control.
- Two things reached the builder from those subagents. The author listed general ambiguities in the spec, one of which (whether chat files may hold blank or heading lines) led to a parser change. The checker's report gave the number of leaks of each kind, that one chat holds the instruction-like text, and the general type of the one free-choice trap. The checker's report arrived after the prompt had produced its dev run, and the prompt did not change afterward.
- The extraction ran once, from 16:32 to 16:33 on 2026-11-29: five calls, one per client, with only contracts and chats. `expected.json` was never sent.

## Scores: commands and output

Run on 2026-11-29, Windows 11, Node 26.7.0, on the commit that records the hidden run. CI runs the same two commands on Ubuntu with Node 24.

```
> npm run score
dev: PASS
  found 15/15, missed 0, false alarms 0, could not check 0
  amount error on found leaks 0.00% (PHP 0.00 of PHP 140350.00 planted), missed amount PHP 0.00
  facts accepted 25, rejected 0
holdout: PASS
  found 14/15, missed 1, false alarms 1, could not check 0
  amount error on found leaks 0.00% (PHP 0.00 of PHP 177457.50 planted), missed amount PHP 4000.00
  facts accepted 35, rejected 0
built site: 0 answer or holdout strings found
```

`npm run verify` passed: lint, typecheck, 118 tests in 5 files, static build. Engine coverage: lines 100% (246/246), branches 98.9% (270/273).

`PW_CHANNEL=chrome npm run e2e` passed: 18 Playwright tests in installed Chrome, including every step of all 15 dev findings, marks across a reload, blocked storage, keyboard use, a 360 px screen, no console errors, no requests to other hosts, and axe with no serious or critical issues. CI does not run these. Screenshots at 1440 px and 360 px were also looked at.

Extraction: `claude -p` with `claude-opus-5-5` requested, Claude Code 2.1.332, no tools, no customizations, empty working directory. Commands: `npm run extract -- --set dev`, then once `npm run extract -- --set holdout`.

## What reviews caught

Fresh reviewers read each part. The ones that mattered:

- Engine: conflicting terms in the month before were counted as zero carried hours, and a waiver's month name was accepted for any year. Fixed.
- Engine, declined: a suggestion to judge duplicate time lines against matching lines only. The reason is in `DECISIONS.md`.
- Scorer: a saved run was not tied to the current prompt or to every document. Fixed.
- Site: a retainer finding showed two months of hours under a one-month total, some figures could not be reached from any source, a total could open findings it no longer counted, and a malformed link broke the page. Fixed.
- Hidden-set safety: a malformed answer file could have been quoted in an error message. Fixed before the freeze.

Testing in the browser also found a phone layout that overflowed and an opened finding that appeared below the whole list.

## Blocked or skipped

- **Vercel:** not connected, so there is no public URL. Its Hobby terms, read on 2026-11-29, limit it to personal or non-commercial use. Whether this project qualifies is **not confirmed**. It is personal, non-commercial practice that may be shown in a YouTube video. Those terms also allow AI training on Hobby content unless opted out.
- **shadcn/ui:** setup failed twice (a missing module, then npm's script protection). The protection was left unchanged. The UI uses native elements and Tailwind.
- **Permission check:** besides one command a reviewer had denied (it replaced it with checks limited to allowed paths), two commands of the builder were denied and not worked around. The first would have marked the spec approved from a go-ahead relayed by another session. The second would have listed running processes, to look for leftovers of a stopped task.
- **One unexplained hang:** a chained check ran past 500 seconds and was stopped. A first end-to-end run afterward failed 3 tests in a way that matched an out-of-date build. Later clean runs passed. The cause was not established.
- **A race in one browser test:** the test that opens every step could count the previous finding's steps. It failed once near the end, and could also have passed while skipping steps. It now waits for the clicked finding, and all 90 runs of the suite repeated five times passed.
- **Shared temp folder:** the showcase sessions share it, and another one wrote into a log of this build, which showed a wrong test count. Logs were then moved to a private folder.

## Differences from the spec

- The spec was approved by commit `77b9b0d`.
- Under the shared rules, a subagent wrote the hidden set instead of a separate session, and hosting became an owner step after the build.
- The hidden set merged in its own pull request, not in the first one.
- The spec asks for per-item hidden-set results in this report. They are left out: the shared rules let only the scorer read the set, and it prints counts only.
- `typecheck` runs `next typegen` first. The built-site leak check runs inside `npm run score`, because only the scorer may read the hidden set. It looks for answer text, answer field names and hidden document lines, not finding keys, which the page computes itself.

Every other choice is in [DECISIONS.md](DECISIONS.md).

## What a person should check

1. **Spec approval.** The coordinator session reported that the owner ran the script that made commit `77b9b0d`. Git cannot show who ran it, so please confirm. The same message said the owner had not read the spec line by line.
2. **The hidden set's answers.** No person has read them.
3. **Invented names.** They were checked by inspection only, not searched online.
4. **The look and wording** of the site, on your own screen and phone. In the dev data, possible overbilling (PHP 74,400.00) is larger than the unbilled headline (PHP 65,950.00), mostly because of one planted PHP 60,000.00 duplicate. Decide whether that suits the video.
5. **Vercel:** read the terms, then import the repository (no environment variables) and opt out of AI training if wanted. Then check the live page, including the browser console.
