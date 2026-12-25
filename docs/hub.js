/* hub.js: the family's home page, and one page per title (#title=kind:id).
 *
 * Home: how fresh each site's data is, tonight's best picks on your services,
 * the titles you opened recently, every site in the family, the services you
 * pay for (one setting for every family site) and a finder.
 * Title page: everything the family knows about one title.
 *
 * Decisions live in hub-core.js; scores come from the brain's own scorer,
 * loaded from the brain site (same origin), never a copy. Every element is
 * built with textContent (see h()).
 */
(function () {
  "use strict";

  const BRAIN = "/tv-and-movies-site/";
  const PLANNER = "/stream-planner/";
  const MAX_RESULTS = 12;
  const S = {
    sites: null, links: null, names: null, prices: null, services: [], data: null,
    scored: [], byKey: new Map(), radar: null, heartbeat: null, errors: {},
    cardTitles: new Map(), // key -> data.json title, for the card's summary
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "onclick") el.addEventListener("click", v);
      else if (k === "onchange") el.addEventListener("change", v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
    return el;
  }

  async function getJson(url) {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  async function attempt(name, fn) {
    try { return await fn(); } catch (e) { S.errors[name] = e.message || String(e); return null; }
    finally { arrived(name); }   // one slow source mustn't hold up what the others feed
  }

  // Whether a source is still on its way: it has neither arrived nor failed.
  const loading = (name, value) => !value && !S.errors[name];

  // Why the planner's services aren't here, for the places that need them.
  const noServices = () => (S.errors.prices ? `Couldn't load the planner's services: ${S.errors.prices}.` : "Loading the planner's services…");

  const pct = (s) => String(Math.round(s * 100));
  const keyOf = (t) => Family.titleKey(t.kind, t.tmdb_id);
  const kindWord = (k) => (k === "tv" ? "show" : "film");
  const mine = () => HubCore.effectiveServices(Family.getMyServices(), S.services);

  // A title link opens the family card; Ctrl/Cmd/middle-click still goes to
  // the title page (family-card.js leaves those clicks alone).
  function titleLink(key, text) {
    return h("a", { href: Family.titleUrl("hub", key), "data-fam-title": key }, text);
  }

  function personLink(p) {
    return h("a", { href: `https://www.themoviedb.org/person/${p.id}`, "data-fam-person": String(p.id), "data-fam-name": p.name }, p.name);
  }

  // The card and its rater come from the family (family-card.js, here) and
  // the brain (family-rater.js and the outbox it writes through, same origin).
  // Without them the links still navigate, and the reason is in the console.
  function mountCard() {
    if (!window.FamilyCard) { console.warn("family-card.js didn't load: title and person links navigate instead of opening a card."); return; }
    let rater;
    if (!window.FamilyRater) console.warn("The brain's family-rater.js didn't load, so the card can't rate.");
    else rater = FamilyRater.standalone().catch((e) => { console.warn("The brain's rater didn't start, so the card can't rate:", e); throw e; });
    FamilyCard.mount(document, {
      rater, tmdbKey: window.TMDB_API_KEY || null, titles: S.cardTitles,
      scoreOf: (t) => { const x = S.byKey.get(Family.titleKey(t.kind, t.tmdb_id)); return x ? x.score : null; },
    });
  }

  function closeCard() {
    if (window.FamilyCard) FamilyCard.close();
  }

  // The card's "Title page" link, clicked on that same title page, changes no
  // hash, so no hashchange closes the card. Ctrl/Cmd/Shift-click opens a new
  // tab and leaves this one alone.
  function closeCardOnSamePage(e) {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target && e.target.closest ? e.target.closest("dialog a[href]") : null;
    if (a && a.pathname === location.pathname && a.hash && a.hash === location.hash) closeCard();
  }

  // ---- loading ----

  async function loadBrain() {
    const data = await getJson(BRAIN + "data.json");
    if (!Array.isArray(data.titles) || data.titles.length === 0) throw new Error("the brain's data.json has no titles");
    S.data = data;
    for (const t of data.titles) { S.byKey.set(keyOf(t), { title: t, score: null }); S.cardTitles.set(keyOf(t), t); }
    if (typeof buildProfile !== "function" || typeof scoreCandidate !== "function") {
      throw new Error("the brain's scorer didn't load, so there are no scores");
    }
    const seen = data.titles.filter(t => t.seen);
    const profile = buildProfile(seen, data.status_affinity);
    const params = { weights: data.weights, role_weights: data.role_weights, status_multipliers: data.status_multipliers, narratives: data.narratives };
    S.scored = data.titles.filter(t => !t.seen).map(t => ({ title: t, score: scoreCandidate(t, profile, [], params).score }));
    for (const x of S.scored) S.byKey.set(keyOf(x.title), x);
  }

  async function load() {
    Family.mountFamilyBar(document, "hub");
    mountCard();
    // Only a move to another page closes the card: the route() after loading
    // must not close one opened while the data was still on its way.
    window.addEventListener("hashchange", () => { closeCard(); route(); });
    document.addEventListener("click", closeCardOnSamePage);
    document.addEventListener("click", noteCardUse, true);
    route();
    await Promise.all([
      attempt("sites", async () => { S.sites = await getJson("sites.json"); }),
      attempt("links", async () => { S.links = await Family.loadLinks(); if (!S.links) throw new Error("links.json didn't load"); }),
      attempt("names", async () => { S.names = await Family.loadNames(); if (!S.names) throw new Error("names.json didn't load"); }),
      attempt("prices", async () => {
        S.prices = await getJson(PLANNER + "prices.json");
        S.services = HubCore.servicesFromPrices(S.prices);
        if (!S.services.length) throw new Error("the planner's prices.json lists no services");
      }),
      attempt("brain", loadBrain),
      attempt("radar", async () => { S.radar = await getJson(BRAIN + "radar.json"); }),
      attempt("heartbeat", async () => { S.heartbeat = await getJson(BRAIN + "heartbeat.json"); if (!S.heartbeat) throw new Error("the brain's heartbeat.json is empty"); }),
    ]);
  }

  // Draws again only what a source feeds, once it has loaded or failed. The
  // brain's data.json is 20 times the size of everything else, so on a slow
  // connection the rest of the page is in use long before it lands.
  function arrived(name) {
    if (name === "brain") refreshCard();
    keepPlace(() => {
      if (name === "links" && S.links) search();   // results already on the page gain their badges
      const key = Family.titleFromHash(location.hash);
      if (key) {
        if (["brain", "names", "prices", "links"].includes(name)) renderTitle(key);
        return;
      }
      renderFreshness();
      if (["brain", "prices", "radar"].includes(name)) renderTonight();
      if (["brain", "names"].includes(name) && !S.recentNamed) renderRecent();
      if (name === "sites") renderSites();
      if (name === "prices") renderServices();
      if (name === "names") renderFinder();
    });
  }

  // Runs draw(), which builds parts of the page again, without disturbing
  // whoever is using it. A link, button or box that had the keyboard gets it
  // back when it was drawn again. If the page was scrolled to it, it also stays
  // where it was on the screen when the page above it grows. A page at its top
  // never scrolls (browsers' own scroll anchoring has the same rule): what's
  // new there, tonight's picks, is what they're waiting for.
  function keepPlace(draw) {
    const was = document.activeElement;
    if (!was || was === document.body) { draw(); return; }
    const part = was.closest("[id]");
    const at = was.getBoundingClientRect(), scrolled = window.scrollY;
    draw();
    const now = was.isConnected ? was : part && [...part.querySelectorAll("a, button, input")]
      .find(x => x.tagName === was.tagName && x.href === was.href && x.value === was.value && (x.href || x.textContent === was.textContent));
    if (!now) return;
    if (now !== was) now.focus({ preventScroll: true });
    if (scrolled <= 0 || at.bottom <= 0 || at.top >= window.innerHeight) return;   // at the top, or scrolled away from it
    const moved = now.getBoundingClientRect().top - at.top;
    if (moved) window.scrollBy(0, moved);
  }

  // A card opened before the brain's data arrived doesn't know the title yet.
  // Opening the key it already shows draws it again. That would undo what
  // someone is doing in the card (a rating being saved, a biography opened
  // up, reading further down), so a card in use is left until it's opened again.
  function refreshCard() {
    const card = document.querySelector("dialog.famcard[open]");
    if (!card || !window.FamilyCard) return;
    const { key } = card.dataset;
    if (S.cardInUse === key || card.scrollTop > 0 || card.querySelector(".famcard-body").contains(document.activeElement)) return;
    FamilyCard.open(key);
  }

  // Remembers which card was last clicked in. A click elsewhere (one that
  // opens a card, or closes it) forgets it. Runs before the card's own
  // handlers, so a click that moves on to another card counts for the old one.
  function noteCardUse(e) {
    const body = e.target && e.target.closest ? e.target.closest(".famcard-body") : null;
    S.cardInUse = body ? body.closest("dialog").dataset.key : null;
  }

  function route() {
    const key = Family.titleFromHash(location.hash);
    const home = document.getElementById("home");
    const view = document.getElementById("title-view");
    if (key) {
      home.hidden = true;
      view.hidden = false;
      renderTitle(key);
      window.scrollTo(0, 0);
    } else {
      view.hidden = true;
      home.hidden = false;
      document.title = HubCore.pageTitle(null);
      renderHome();
    }
  }

  // ---- home ----

  function renderHome() {
    renderFreshness();
    renderTonight();
    renderRecent();
    renderSites();
    renderServices();
    renderFinder();
  }

  function renderFreshness() {
    const el = document.getElementById("freshness");
    const now = new Date();
    const rows = HubCore.freshness(now, [
      { name: "Brain nightly run", at: S.heartbeat && S.heartbeat.last_run, maxDays: 2, loading: loading("heartbeat", S.heartbeat) },
      { name: "Brain data", at: S.data && S.data.generated_at, maxDays: 8, loading: loading("brain", S.data) },
      { name: "Family index", at: S.links && S.links.generated_at, maxDays: 2, loading: loading("links", S.links) },
      { name: "Planner prices", at: S.prices && S.prices.as_of, maxDays: 45, loading: loading("prices", S.prices) },
    ]);
    el.replaceChildren(h("span", { class: "fam-dim" }, "Data: "), ...rows.map(r =>
      h("span", { class: "hub-fresh" + (r.stale ? " stale" : ""), title: r.at ? r.at.toLocaleString() : r.loading ? "Loading" : "Didn't load" },
        `${r.name} ${r.loading ? "loading…" : r.missing ? "didn't load" : HubCore.ageLabel(r.days)}`)));
  }

  // A heading and its radar items, or nothing when there are none.
  function radarSection(heading, items) {
    if (!items.length) return [];
    return [h("h3", {}, heading), h("ul", { class: "hub-coming" }, items.map(x => {
      const key = Family.titleKey(x.kind, x.tmdb_id);
      return h("li", {}, h("span", { class: "fam-dim" }, `${x.date} `), key ? titleLink(key, x.name) : x.name,
        Array.isArray(x.why) && x.why[0] ? h("span", { class: "fam-dim" }, ` · ${x.why[0]}`) : null);
    }))];
  }

  function renderTonight() {
    const el = document.getElementById("tonight");
    if (!S.data) {
      el.replaceChildren(h("p", { class: "fam-dim" }, S.errors.brain ? `Couldn't load the brain: ${S.errors.brain}.` : "Loading the brain's picks…"));
      return;
    }
    if (!S.scored.length) { el.replaceChildren(h("p", { class: "fam-dim" }, S.errors.brain || "No unseen titles to pick from.")); return; }
    const my = mine();
    const head = h("h2", {}, "Tonight on your services");
    if (!S.services.length) {
      el.replaceChildren(head, h("p", { class: "fam-dim" }, noServices()));
      return;
    }
    if (!my.names.length) {
      el.replaceChildren(head, h("p", { class: "fam-dim" }, "You haven't said which services you pay for. Pick them under Your services below."));
      return;
    }
    const picks = HubCore.tonightPicks(S.scored, my, S.services);
    const list = h("ol", { class: "hub-picks" }, picks.map(x => h("li", { class: "fam-card" },
      h("span", { class: "fam-score" }, pct(x.score)), " ",
      titleLink(keyOf(x.title), x.title.name),
      h("span", { class: "fam-dim" }, ` ${x.title.year || ""} · ${kindWord(x.title.kind)} · on ${x.on.join(", ")}`))));
    const nudge = HubCore.servicesNudge(S.scored, my, S.services);
    const kids = [head, h("p", { class: "fam-dim" }, `Your best unseen picks on ${my.names.join(", ")}, by the brain's score.`)];
    kids.push(picks.length ? list : h("p", { class: "fam-dim" }, "Nothing unseen streams on your services right now."));
    if (nudge.missing > 0) {
      const p = h("p", { class: "hub-nudge" }, `${nudge.missing} of your top ${nudge.total} unseen picks aren't on your services.`);
      if (nudge.best) p.append(` ${nudge.best.name} carries ${nudge.best.count} of them. `, h("a", { href: PLANNER }, "Compare services in the planner"));
      kids.push(p);
    }
    const { out, coming } = HubCore.radarLists(S.radar, HubCore.localDay(new Date()));
    kids.push(...radarSection("Just out", out), ...radarSection("Coming up", coming));
    el.replaceChildren(...kids);
  }

  function nameOf(key) {
    const x = S.byKey.get(key);
    if (x) return { name: x.title.name, year: x.title.year };
    const row = S.names && S.names.titles.find(r => r[0] === key);
    return row ? { name: row[1], year: row[2] } : null;
  }

  function renderRecent() {
    const el = document.getElementById("recent");
    const recent = Family.recentTitles().slice(0, 10);
    S.recentNamed = recent.every(r => nameOf(r.key));
    if (!recent.length) { el.replaceChildren(); el.hidden = true; return; }
    el.hidden = false;
    const clear = h("button", { type: "button", class: "fam-chip hub-small", onclick: () => { Family.clearRecent(); renderRecent(); } }, "Clear");
    el.replaceChildren(
      h("div", { class: "hub-row" }, h("h2", {}, "Recently opened"), clear),
      h("ul", { class: "hub-recent" }, recent.map(r => {
        const n = nameOf(r.key);
        return h("li", {}, titleLink(r.key, n ? n.name : r.key), n && n.year ? h("span", { class: "fam-dim" }, ` ${n.year}`) : null);
      })),
      h("p", { class: "fam-dim hub-small" }, "Titles you opened on any family site. Kept in this browser only."));
  }

  function renderSites() {
    const list = document.getElementById("sites");
    if (!S.sites) {
      list.replaceChildren(h("li", { class: "fam-dim" }, S.errors.sites ? `Couldn't load the site list: ${S.errors.sites}` : "Loading…"));
      return;
    }
    list.replaceChildren();
    for (const key of S.sites.order) {
      if (key === "hub") continue;
      const s = S.sites.sites[key];
      const live = s.status === "live";
      list.appendChild(h("li", { class: "fam-card hub-site" + (live ? "" : " planned") },
        h("h2", {}, live ? h("a", { href: s.home }, s.name) : s.name),
        h("p", {}, s.blurb),
        live ? null : h("span", { class: "hub-soon" }, "Planned")));
    }
  }

  function renderServices() {
    const el = document.getElementById("services");
    const head = h("h2", {}, "Your services");
    if (!S.services.length) {
      el.replaceChildren(head, h("p", { class: "fam-dim" }, noServices()));
      return;
    }
    const my = mine();
    const box = h("div", { class: "hub-services" }, S.services.map(s => h("label", { class: "hub-service" },
      h("input", {
        type: "checkbox", value: s.name, checked: my.names.includes(s.name),
        onchange: () => {
          const picked = [...box.querySelectorAll("input:checked")].map(i => i.value);
          const match = S.services.filter(x => picked.includes(x.name)).flatMap(x => x.match);
          Family.setMyServices(picked, match);
          keepPlace(renderHome);
        },
      }), ` ${s.name}`)));
    const note = my.source === "family"
      ? "Saved in this browser for every family site: the brain's filters, Tonight and the planner use it."
      : "Not set yet, so the family uses the planner's list. Tick what you pay for and every family site will use it.";
    const reset = my.source === "family"
      ? h("button", { type: "button", class: "fam-chip hub-small", onclick: () => { Family.setMyServices(null); renderHome(); } }, "Use the planner's list")
      : null;
    el.replaceChildren(head, box, h("p", { class: "fam-dim hub-small" }, note, " ", reset));
  }

  function renderFinder() {
    const input = document.getElementById("finder");
    const note = document.getElementById("finder-note");
    if (!S.names) { note.textContent = S.errors.names ? `The family's title list didn't load (${S.errors.names}), so the finder is off.` : "Loading the index…"; return; }
    note.textContent = `${S.names.titles.length} titles indexed.`;
    input.disabled = false;
    if (input.dataset.wired) return;
    input.dataset.wired = "1";
    input.addEventListener("input", search);
  }

  function search() {
    const { value } = document.getElementById("finder");
    const results = document.getElementById("results");
    results.replaceChildren();
    if (!S.names || Family.normalise(value).length < 2) return;
    const hits = Family.searchNames(S.names, value, MAX_RESULTS);
    for (const x of hits) {
      const li = h("li", { class: "fam-card" },
        titleLink(x.key, x.name), h("span", { class: "fam-dim" }, ` ${x.year || ""} · ${kindWord(Family.parseKey(x.key).kind)}`));
      const row = Family.renderBadgeRow(document, Family.badgesFor(S.links, x.key, "hub"));
      if (row) { row.firstChild.textContent = "On:"; li.appendChild(row); }
      results.appendChild(li);
    }
    if (!hits.length) results.appendChild(h("li", { class: "fam-dim" }, "No title in the family matches that."));
  }

  // ---- one title ----

  function renderTitle(key) {
    const el = document.getElementById("title-view");
    const back = h("p", {}, h("a", { href: location.pathname }, "← Screen family home"));
    const x = S.byKey.get(key);
    if (!x) {
      const n = nameOf(key);
      const still = loading("brain", S.data);
      document.title = HubCore.pageTitle(n ? n.name : key);
      el.replaceChildren(back, h("div", { class: "fam-card" },
        h("h1", { class: "hub-title" }, n ? n.name : key),
        h("p", { class: "fam-dim" }, still ? "Loading what the family knows…"
          : S.errors.brain ? `Couldn't load the brain: ${S.errors.brain}.`
          : "The brain doesn't know this title, so the family has nothing on it yet.")));
      return;
    }
    const t = x.title;
    document.title = HubCore.pageTitle(t.name);
    const my = mine();
    const on = HubCore.servicesOn(t, my, S.services);
    const tracked = S.services.filter(s => s.match.some(m => (t.providers || []).includes(m))).map(s => s.name);
    const other = (t.providers || []).filter(p => !S.services.some(s => s.match.includes(p)));
    const named = HubCore.titlePeople(t);
    const peopleRow = (label, list) => list.length
      ? h("div", {}, h("dt", {}, label), h("dd", {}, list.flatMap((p, i) => [i ? ", " : null, personLink(p)])))
      : null;
    const facts = h("dl", { class: "hub-facts" },
      h("div", {}, h("dt", {}, "Brain"), h("dd", {}, x.score === null ? HubCore.statusLabel(t) : h("span", {}, h("span", { class: "fam-score" }, pct(x.score)), ` · ${HubCore.statusLabel(t)}`))),
      t.imdb_rating ? h("div", {}, h("dt", {}, "IMDb"), h("dd", {}, String(t.imdb_rating))) : null,
      t.runtime_min ? h("div", {}, h("dt", {}, "Runtime"), h("dd", {}, `${t.runtime_min} min`)) : null,
      h("div", {}, h("dt", {}, "Your services"), h("dd", {}, on.length ? on.join(", ") : S.services.length || my.source === "family" ? "Not on any" : noServices())),
      h("div", {}, h("dt", {}, "Streams on"), h("dd", {}, tracked.concat(other).join(", ") || "No service listed")),
      peopleRow(named.makers.every(p => p.role === "director") ? "Directed by" : "Made by", named.makers),
      peopleRow("Starring", named.cast));
    const rate = h("button", { type: "button", class: "fam-chip", "data-fam-title": key }, "Rate it · details");
    const by = HubCore.byline(t);
    const sites = Family.familyNav("hub").filter(s => s.site !== "hub").map(s => {
      const href = Family.titleUrl(s.site, key);
      const label = S.links && S.links.titles[key] ? S.links.titles[key][s.site] : null;
      return href ? h("li", {}, h("a", { href }, h("b", {}, s.name)), label ? h("span", { class: "fam-dim" }, ` ${label}`) : null) : null;
    }).filter(Boolean);
    const share = h("button", {
      type: "button", class: "fam-chip hub-small",
      onclick: async (e) => {
        const url = location.origin + Family.titleUrl("hub", key);
        try { await navigator.clipboard.writeText(url); e.target.textContent = "Link copied"; } catch (_) { e.target.textContent = url; }
      },
    }, "Copy link");
    el.replaceChildren(back, h("article", { class: "fam-card hub-title-card" },
      h("h1", { class: "hub-title" }, t.name),
      h("p", { class: "fam-dim" }, [t.year, kindWord(t.kind), (t.genres || []).slice(0, 3).join(", "), by.length ? `by ${by.join(", ")}` : null].filter(Boolean).join(" · ")),
      facts,
      h("h2", {}, "Open it on"),
      h("ul", { class: "hub-open" }, sites),
      h("h2", {}, "Elsewhere on the web"),
      h("ul", { class: "hub-open" }, HubCore.externalLinks(t).map(l => h("li", {}, h("a", { href: l.href, rel: "noopener", target: "_blank" }, l.label)))),
      h("p", {}, rate, " ", share)));
  }

  window.addEventListener("DOMContentLoaded", load);
})();
