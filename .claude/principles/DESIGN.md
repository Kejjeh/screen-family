# Design principles

How the hub and the shared pieces should look and behave. The tokens are in `docs/family.css`.

Lines marked **(inferred)** were read from the code, not from anything the owner wrote. Owner: correct or delete them.

## Principles

1. **Every site reads as one family.** Same bar, same badges, same card. Use the `--fam-*` tokens, not new colours.
2. **One accent.** Near-black ground, one lime. Lime marks where you are, a score or something to act on. **(inferred)**
3. **Red only means old or failed:** data on the freshness strip, or an error on a card. **(inferred)**
4. **Tonight comes first.** The best picks and what is out are at the top. Settings and the finder follow. **(inferred)**
5. **Say it in words.** "Couldn't load the planner's services", not a blank or a dash.
6. **Badge labels are 24 characters at most.** The build refuses a longer one.
7. **A click on a title in the page opens its card.** Ctrl, Cmd, Shift and middle click still open the title page. The Find box in the family bar goes straight to the title page.
8. **A change shows at once.** Ticking a service redraws every part of the page that depends on it.
9. **A failed save says so** and puts the old rating back.

## Keyboard and screen readers

- `/` opens Find from anywhere but a form field. Escape in its text field closes it.
- Ticking a service keeps the focus on its box, and "Show more" moves it to the first new title. A closed card returns it to what opened it.
- Rating buttons use `aria-pressed`. Save messages, the hub's own search results and the browse count are announced.
- A tagged element that isn't a link or button gets a tab stop and a role.

## Phones

- The family bar scrolls sideways and Find opens as a panel across the screen, under 760 px.
- Nothing works by hover alone. **(inferred)**

## Always

- Classic scripts, no framework, no imports, no build step. Decisions go in `hub-core.js`, which has no DOM and no fetch.
- Bump the `?v=` on a script or stylesheet you change, or browsers may keep the old one. **(inferred)**
- `family.js`, `family.css`, `family-card.js` and `family-card.css` are copied byte-identical into the members. Change them here, then everywhere, in one round.
