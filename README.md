# screen-family

The shared spine for the owner's TV and film sites: `family.js` and a `links.json` index keyed by TMDb id, so every site links to the same title in the others.

**Status: plan only.** Nothing is built yet. The plan is in [PLAN.md](PLAN.md);
its open questions get settled with the owner (`/grill-with-docs`) before any
build session starts. Build order: 1 of 4: build first; the other sites depend on it.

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
