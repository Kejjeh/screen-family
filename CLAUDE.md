# screen-family: agent guide

The shared spine for the owner's TV and film sites: `family.js` and a `links.json` index keyed by TMDb id, so every site links to the same title in the others.

**State: v2 built** (title page, Find box, shared services, recently opened). Read [PLAN.md](PLAN.md), then [DECISIONS.md](DECISIONS.md)
for the answers v1 took (the owner may still override them). `docs/family.js`
and `docs/family.css` are canonical: any change here must be copied
byte-identical into every member in the same round of PRs. `docs/links.json`
and `docs/names.json` are generated (`scripts/build_links.py`, nightly): never hand-edit them.

## Rules (from the owner's standing SOPs and the brain repo)

- No billed APIs without the owner's OK in the session. TMDb and iTunes Search are free.
- Never commit, print or paste a key. Keys live in a gitignored `.env`.
- Measure a third-party source before designing on it (`sop-verify-upstream`),
  and write parsers against saved real samples (`sop-parse-real-samples`).
- Fail loud: an empty fetch or a failed match never passes as a real answer (`sop-fail-loud`).
- Generated files are never hand-edited, and CI checks they're fresh.
- Tests are discovered by filename pattern, never listed by hand.
- A third-party API gets a daily drift check that opens one issue on change.
- Methodology, thresholds and money suggestions are the owner's call:
  file them as `owner-decision` issues (`sop-owner-decision`).
- Commits follow `safe-commit`; PRs follow `sop-ship-pr`; merge only on the owner's say-so.

## Before you finish

Run the `verify` skill (`node .claude/skills/verify/verify.mjs`, about 2 s, offline): it builds a made-up index, boots the real hub and uses it. Expect `VERIFY PASSED`. What to build, how it should look and what to protect: `.claude/principles/` (`PRODUCT.md`, `DESIGN.md`, `SECURITY.md`; kept out of `docs/` because Pages serves that folder).

## The family

The shared key is the TMDb id with its kind (`movie:550`, `tv:1396`). The
shared script is `family.js`, a byte-identical copy from
[screen-family](https://github.com/Kejjeh/screen-family). The hub is
[tv-and-movies-brain](https://github.com/Kejjeh/tv-and-movies-brain); read its
`CLAUDE.md` before reading its data.

## Lessons from past mistakes

When a review finds a mistake that could happen again, the fix PR adds a test for it. If a test can't catch it, the PR adds one line here instead. Keep this list short, and drop a line once a test covers it.

- "No value" can match by accident. An unrated title showed Clear as its rating because null equalled the empty word (#5). `verify` checks this one, CI doesn't.
- A new page or control isn't covered by `verify` until someone adds it there. The script passed with the browse page broken, because the two were written side by side (#15, #16). Add the steps in the PR that adds the control.
