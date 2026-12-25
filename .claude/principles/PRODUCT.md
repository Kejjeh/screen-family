# Product principles

What this repo is for and how to choose when two good options conflict. `PLAN.md` has the goal, `DECISIONS.md` has the settled answers and their reasons.

These files sit here and not in `docs/` because GitHub Pages serves `docs/`.

Lines marked **(inferred)** were read from the code, not from anything the owner wrote. Owner: correct or delete them.

## Who it is for

One person, choosing what to watch and moving between their own film and TV sites. The hub answers three questions:

1. What should I watch, tonight or from everything I haven't seen?
2. Where else in the family is this title?
3. Can I trust today's data?

## Principles

1. **One title, one key.** `movie:550`, `tv:1396`. Films and shows share numbers, so the kind is never dropped.
2. **Labels side by side, never a combined score.** Each site says its own thing about a title.
3. **Borrow, don't copy.** Scores and ratings come from the brain's own scripts. The hub never scores a title itself.
4. **An answer, a wait and a failure look different.** "Loading", "didn't load" and "not on any" are three messages. Never show one as another.
5. **No partial index.** The nightly build writes nothing when a source is missing or malformed.
6. **A member site works without us.** If the index fails to load, the badges go and the site carries on.
7. **An empty list is a real answer.** "I pay for no service" is not the same as "never set".
8. **A planned site gets no link** until it is live.
9. **It costs nothing to run.** Static files, free sources, no server, no build step for the page.

## The owner's calls

File these as `owner-decision` issues. The current values are in `HubCore.CONSTS`, `FamilyCard.CONSTS` and `DECISIONS.md`.

- How many picks, how far back "Just out" goes, how old is stale.
- Badge wording and the rating words.
- Which sites are in the family, and when a planned one goes live.
- Anything that costs money.

## Out of scope

- Accounts, or use by anyone but the owner. **(inferred)**
- Playing or downloading video. The hub links to Stremio, which plays it. **(inferred)**
