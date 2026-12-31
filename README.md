# screen-family

The shared spine for the owner's TV and film sites: `family.js` and a `links.json` index keyed by TMDb id, so every site links to the same title in the others.

**Status: v2 built** (2026-12-08), browse page and Stremio links added 2026-12-25. The plan is in [PLAN.md](PLAN.md); the
answers v1 took to its open questions are in [DECISIONS.md](DECISIONS.md).

Site: <https://kejjeh.github.io/screen-family/> (Pages from `main` `/docs`).

## What's here

| File | What it is |
|---|---|
| `docs/family.js` | Canonical shared script: title keys, `#title=` links, Elsewhere badges, the family bar. Members copy it byte-identical. |
| `docs/family.css` | Canonical shared look (`--fam-*` tokens, family bar, badges). Copied the same way. |
| `docs/family-card.js` + `docs/family-card.css` | The pop-up card for a title or a person (summary, TMDb description, rate buttons). Any element with `data-fam-title="movie:550"` or `data-fam-person="287"` opens it. Copied byte-identical like `family.js`. |
| `docs/sites.json` | The site registry: names, homes, per-title URLs, live or planned. |
| `docs/links.json` | Generated nightly by `scripts/build_links.py`. `checked_at` is its last good check, `generated_at` the last time a title changed. Never hand-edit. |
| `docs/index.html` | The hub: every site, and a finder that shows where a title is across the family. |

```bash
npm test             # family.js (node --test, files found by pattern)
python -m pytest     # build_links.py
python scripts/build_links.py --brain <data.json path or URL>
```

## Adding a site to the family

1. Add it to `docs/sites.json` and to `SITES`/`ORDER` in `docs/family.js` (a test keeps them equal), status `planned`.
2. Have the site publish `family-slice.json`: `{"version": 1, "site": "<key>", "titles": {"movie:550": "<label, max 24 chars>"}}`.
3. Add `--slice <key>=<url>` to `build-links.yml`, flip the status to `live`, and copy the new `family.js` into every member.

## The family

Part of a family of TV and film sites around
[tv-and-movies-brain](https://github.com/Kejjeh/tv-and-movies-brain), joined by
TMDb id the way the NYC food sites are joined by Google place_id.

| Repo | Role |
|---|---|
| [tv-and-movies-brain](https://github.com/Kejjeh/tv-and-movies-brain) | the hub: your taste model and scores |
| [screen-family](https://github.com/Kejjeh/screen-family) | shared `family.js` + `links.json` |
| [stream-planner](https://github.com/Kejjeh/stream-planner) | which service to pay for |
| [film-price-watch](https://github.com/Kejjeh/film-price-watch) | buy/rent price drops |
| [big-screen](https://github.com/Kejjeh/big-screen) | NYC screenings |
