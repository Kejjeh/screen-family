---
name: verify
description: Prove that a change to the screen-family hub works in the running page, end to end. Use after any change to docs/ (page, scripts, styles, sites.json) or scripts/build_links.py, before opening or merging a PR, when reviewing someone else's PR, and whenever you are about to say that the hub or a shared script works.
---

# Verify the hub

The tests in `tests/` check functions, and drive `hub.js` on a small fake page that accepts any element id. So a renamed element, a script that doesn't load or a rating button that lies can pass them. This loads the real page.

## 1. Use the page offline (about 2 seconds)

```bash
node .claude/skills/verify/verify.mjs
```

It runs the real `build_links.py` on eleven titles, ten of them invented, in a scratch folder. Then it boots `docs/index.html` with every script it names, on an invented evening in March 2031. It reads Tonight and the freshness strip, searches, ticks a service, filters the browse page, opens title pages, title and person cards, rates, and goes back. A second visit is signed out with the brain and the planner down. Any console error or warning fails the step it happened in.

Pass: the last line is `VERIFY PASSED`. Exit 2 means jsdom or Python is missing; the message says what to install. If jsdom itself refuses to start, Node is too old for it: use a current long-term release.

When it fails, decide which of the two is wrong before editing either:

- **The page:** fix it.
- **The expectation,** because behaviour was meant to change: work the new answer out by hand from the lists in `world.mjs`. Never copy what the page printed.

If your change adds a control or an address, add it to `world.mjs` and `verify.mjs` in the same PR. An address the world doesn't know fails the run and is named.

## 2. Run the module tests

`npm test` and `python -m pytest`

## 3. What step 1 cannot see

- **Layout.** There is no CSS here. For a visible change, serve `docs/` under `/screen-family/` and open it in whatever real browser this session has, at 1440 and 375 wide. If there is none, say layout wasn't checked, and look at the live site once the change is merged. Never merge in order to look.
- **The brain's own scripts** (scorer, rater, sign-in). The page loads them from the brain site; here they are stand-ins with the same names. If the brain renames one, this still passes.
- **Pictures.** jsdom doesn't ask for them, so a wrong poster address passes here. `npm test` checks the address.
- **The member sites.** `family.js`, `family.css` and the card files are copied into each of them. A change here isn't done until their copies match.

## 4. Report

Say which steps ran, on which commit, and paste the last lines of step 1. Name anything you didn't check. A step you skipped is not a pass.

What to build, how it should look and what to protect: `.claude/principles/`.
