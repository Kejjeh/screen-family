# screen-family: plan

Status: **v2 built (2026-12-08); this is the v1 plan.** The open questions below were answered
with defaults the owner can override; see [DECISIONS.md](DECISIONS.md).

## Goal

Make the owner's TV and film sites one family: when a title appears on one
site, its card shows where else that title is ("Elsewhere: On Max · $4.99 to
rent · Film Forum Thu"), and each link opens the same title on the other site.

This copies the NYC food family that already works (nyc-deals, nyc-eats,
nyc-restaurants, omakase): one shared key, one index file, one small script
copied into every site.

| NYC food family | Screen family |
|---|---|
| Google `place_id` | TMDb id plus kind: `movie:550`, `tv:1396` |
| `docs/family.js`, copied byte-identical into each site | `family.js`, copied the same way |
| `nyc-deals/links.json`, the index | `links.json`, built here (see open question 1) |
| `site#place=<id>` opens that restaurant | `site#title=movie:550` opens that title |

## Members (planned)

| Key | Repo | What it says about a title |
|---|---|---|
| `brain` | tv-and-movies-brain / tv-and-movies-site | your score, seen or not |
| `planner` | stream-planner | nothing since 2026-12-29, so no badge; a title page on the hub still links to it |
| `prices` | film-price-watch | current buy/rent price, recent drop |
| `bigscreen` | big-screen | next screening near you |

## What gets built

1. **`family.js`** (pure, browser global + CommonJS, like the food version):
   - `titleFromHash(hash)`: reads `#title=movie:550` and refuses anything else.
   - `badgesFor(links, titleKey, selfKeys)`: one badge per other site, in index order.
   - `loadLinks(fetch)`: never throws; a site that can't load the index works as before.
   - `badgeRow(badges)`: the "Elsewhere:" row.
   - Badges are labels side by side, **never a combined score** (same rule as the food family).
2. **`links.json` schema**: `{sites: {key: {name, url with {title}}}, titles: {"movie:550": {key: label}}}`, versioned.
3. **`build_links.py`**: reads each member's published per-title export and writes `links.json`. It fails loud when a member's export is missing or malformed, and never writes a partial index as if it were complete.
4. **Copy check**: a CI test in every member repo that its `family.js` is byte-identical to this repo's. It is the same job `nyc-food-shared-file-sync` does by hand.
5. **Hash handling**: each member opens the title named by `#title=` on load.

## Constraints

- Everything is static on `kejjeh.github.io`, so the fetch is same-origin.
- No server, no build step, and no imports in pages (the brain's rule).
- Only public TMDb ids in URLs. No personal data in `links.json` beyond what a member already publishes.

## Open questions (for the grilling)

1. Does `links.json` live and get built here (its own Pages site), or inside the brain repo, as nyc-deals hosts the food index?
2. Is the key `kind:id` (as planned) or plain TMDb id? Films and shows share id numbers, so plain ids collide.
3. Who builds the index, and when: a nightly job here that reads each member's export, or each member pushing its own slice?
4. Badge labels: what does each site say in under ~20 characters?
5. Does the brain site get the badge row on For you cards in the first version, or only the new sites?

## Done looks like

- `family.js` and its tests exist here, and the copy check passes in at least two members.
- `links.json` builds from real member exports.
- A brain card for a title that's also on the planner shows a working badge into it. (Until 2026-12-29: the planner has no badges now.)

## Before building

- Read `tv-and-movies-brain`'s `CLAUDE.md` (rules, generated files, `?v=` cache-bust).
- Read NYC Eats `docs/family.js` and nyc-deals ADR 0003 for the pattern being copied.
