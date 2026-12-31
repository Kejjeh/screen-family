# Decisions for v1

The owner chose to build now with default answers to PLAN.md's open
questions (2026-12-08), each one to be overridden in review if wrong.

| # | Open question | v1 answer | Why |
|---|---|---|---|
| 1 | Where does `links.json` live? | Here, at `docs/links.json`, served from this repo's Pages site (`/screen-family/links.json`). | The family's spine lives in one place; no member has to host the others' data. |
| 2 | Key `kind:id` or plain id? | `kind:id` (`movie:550`). | Films and shows share id numbers. |
| 3 | Who builds the index, when? | A nightly job here (`build-links.yml`, 11:30 UTC, after the brain's 08:00 reconcile) reads each member's *published* data over HTTPS. | Members need no tokens or pushes; a broken member export turns this job red instead of shipping a partial index. |
| 4 | Badge labels | Brain: "You loved it" / "Seen" / "Not seen yet". Planner: none since 2026-12-29 (see Stremio below); it was "On Netflix +2". Prices and Big screen: their own `family-slice.json` when built. Max 24 characters, enforced. | Short, factual, no scores combined. |
| 5 | Brain cards in v1? | Yes: the family bar on every brain page and Elsewhere badges on For you and Search cards (separate brain PR). | That's where the owner looks most. |

## Also decided

- **Hosting:** the owner chose to make the member repos public (2026-12-08) and
  turn on Pages from `main` `/docs`. Sites then live at `kejjeh.github.io/<repo>/`,
  the same origin as the brain site, so every fetch is same-origin.
- **Site registry:** `docs/sites.json` (names, homes, per-title URL templates,
  live/planned). `family.js` carries the same list as constants, and a test
  keeps the two equal. A planned site gets no nav link or badge until its
  status is `live`.
- **Shared look:** `docs/family.css` holds the brain's cinema palette as
  `--fam-*` tokens plus the family bar, badges and `.fam-*` blocks. It is
  copied byte-identical like `family.js`.
- **Copy check:** each member's CI fetches this repo's `docs/family.js` and
  `docs/family.css` and fails when its copy differs.

## v2 (2026-12-08): the family as one site

Built from the ranked feature list (top 13) without a grilling; each default
below can be overridden.

- **Title page on the hub.** `sites.json` gives the hub a `title_url`
  (`/screen-family/#title={title}`). The page shows the brain's score and
  status, IMDb rating, runtime, your services and every service it streams
  on, links into each live site, and where-to-watch (TMDb's JustWatch page),
  IMDb and TMDb links. Scores come from the brain's own scorer, loaded from
  the brain site like the planner does.
- **Find box in the family bar.** `family.js` adds it to every site; `/`
  opens it. It searches `docs/names.json` (key, name, year), which
  `build_links.py` now writes next to `links.json` (about 70 KB, so search
  never loads the brain's data.json). Results open the hub title page.
- **Your services, once for the family.** `localStorage["family.myServices"]`
  holds `{names, match}` (`match` adds the planner's aliases). Set on the hub;
  the brain and the planner read it with `Family.getMyServices()`. Not set =
  each site's old default (the planner's `mine` flags, the brain's
  `MY_SERVICES`). An empty list is a real answer.
- **Recently opened.** Any page whose URL carries `#title=` is remembered in
  `localStorage["family.recent"]` (last 20, this browser only); the hub lists
  the last 10 with a Clear button.
- **Tonight on the hub:** your 5 best unseen titles, wherever they stream (on
  your services only, until 2026-12-25), and the brain's radar: "Just out" (today and 14 days back, newest
  first) and "Coming up" (soonest first), up to 4 each. Claude
  picked the split on 2026-12-25 (issue 11), so recent releases can't push out
  the ones still to come; the owner can override it. Numbers in
  `HubCore.CONSTS`.
- **Freshness strip:** brain nightly run (stale after 2 days), brain data
  (8), family index (2), planner prices (45).

## Browse on the hub (2026-12-25)

- **`#browse` lists every unseen title**, best first by the brain's score,
  50 at a time. Filters: film or show, genre, length (an episode's, for a
  show) and decade. They live in the URL, so a link keeps them.
- **TMDb's paired show genres count as each one** ("Sci-Fi & Fantasy" is
  Science Fiction and Fantasy), so one genre filter covers films and shows.
- **A title with no known length** is left out of a length filter, and the
  page says how many were.

## Stremio (2026-12-25)

The owner uses Stremio for everything and doesn't track streaming services, so:

- **Tonight picks from every unseen title.** The count of picks missing from
  your services, and the pointer to compare services, are gone from the hub.
- **"Open in Stremio" on every title page, and a Stremio link on every row** of
  Tonight and the browse page. It needs the title's IMDb id, which nearly all
  have. A film opens on its streams, a show on its episodes. The Stremio app
  has to be installed on that device.
- **No streaming labels in the index (2026-12-29).** `build_links.py` no longer
  reads the planner, so the nightly build can't fail on it. A site without a
  label gets no badge, so the planner leaves the finder and the brain's cards,
  link included. A title page keeps its planner link, without "On Netflix +2".
  The workflow still passes `--planner`; the script accepts it and never reads it.
- **Every good build stamps `checked_at`** in `links.json`, so there is one
  commit a night. The strip shows it as "Family index checked yesterday", and
  past 2 days adds that newer titles may be missing.
- **Your services stays on the hub,** because the brain's filters and the
  planner read it. On the hub only a title page uses it.

## Cards on the hub (2026-12-09)

- **Every title link on the hub opens the family card** (Tonight, Just out,
  Coming up, Recently opened, the finder). A plain click opens the card;
  Ctrl/Cmd/middle-click still opens the title page.
- **The title page names its people** as card links: creators and
  showrunners, then directors, at most 3 ("Made by", or "Directed by" when there are only
  directors), then the first 6 billed cast ("Starring", `HubCore.CONSTS.CAST_N`).
  A "Rate it · details" button opens the title's own card.
- **Rating** goes through the brain's rater and outbox, loaded from
  `/tv-and-movies-site/` (same origin, so the brain's sign-in carries over);
  the hub keeps no copy. Without them the links navigate as before.
## v3 (2026-12-09): title and person cards

The owner asked for a card wherever a title or a person's name can be clicked,
with a summary, a description and a way to rate, and to start rating people.
Plan: `/mnt/project-files/plans/cards-plan.md` in the project. Defaults:

- **One card for the family**, `docs/family-card.js` + `.css`, copied
  byte-identical into members. Sites only tag elements
  (`data-fam-title="movie:550"`, `data-fam-person="287"`) and call
  `FamilyCard.mount(document, {tmdbKey, rater, titles, scoreOf})`.
- **Descriptions come from TMDb in the browser**, one request per card
  (details + credits), cached for the page, using the brain's public v3 key.
  Nothing is stored. A failed fetch says so in the card.
- **Title summary:** your rating (or seen / not seen / not in the brain),
  brain score 0-100 when the site passes `scoreOf`, IMDb rating, up to three
  services. Then the tagline, the overview, director / creator / writer /
  two producers, and the first 6 billed cast, each opening their own card.
- **Person summary:** how many of their titles are in the brain, seen and
  loved; your 5 best unseen titles with them (brain score, else IMDb); the
  first 3 sentences of the TMDb biography with "More"; 8 TMDb credits with
  the most votes.
- **Rating scale for people:** the same five words as titles (Loved, Liked,
  OK, Disliked, Hated) plus Clear, one rating per person, not per role.
- **Writes** go through a `rater` the site passes in (the brain's
  `web/family-rater.js` and its outbox). This file never talks to Supabase.
  Without a rater, or signed out, the buttons are disabled with a link to
  the brain.
- **Back** inside the card walks back through the cards opened from it;
  Escape or the backdrop closes it. Ctrl/Cmd/Shift/middle-click on a tagged
  link still navigates.
