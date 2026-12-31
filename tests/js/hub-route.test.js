"use strict";
// Drives the real hub.js through its own hashchange and click handlers, on a
// small fake page: moving between the home page and a title page must leave
// nothing of the last page behind (its card, its name in the browser tab), and
// the page must never call data that is still loading, or that failed, an answer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const DOCS = path.join(__dirname, "..", "..", "docs");
const src = (name) => fs.readFileSync(path.join(DOCS, name), "utf8");

function el(tag) {
  const on = {};
  return {
    tagName: tag, children: [], dataset: {}, className: "", textContent: "", hidden: false, on,
    setAttribute(k, v) { if (["value", "type", "href"].includes(k)) this[k] = v; }, addEventListener(type, fn) { on[type] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    insertBefore(c) { this.children.unshift(c); return c; },
    replaceChildren(...c) { this.children = c; },
    top: 0, getBoundingClientRect() { return { top: this.top, bottom: this.top + 20 }; },
    get firstChild() { return this.children[0] || null; },
    querySelectorAll(sel) { return all(this).filter(c => sel.split(", ").includes(c.tagName)); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    contains(e) { return e === this || all(this).includes(e); },
  };
}

// Every element and text node inside a fake element, in page order.
const all = (e) => (e.children || []).flatMap(c => [c, ...all(c)]);
const text = (e) => all(e).map(c => c.text || c.textContent || "").join("");

const NAMES = { version: 1, titles: [["movie:550", "Alpha", 2000], ["movie:999", "Only A Name", 2001]] };
const FILES = {
  "/screen-family/names.json": NAMES,
  "/tv-and-movies-site/data.json": { titles: [{ kind: "movie", tmdb_id: 550, name: "Alpha", year: 2000, seen: false }] },
};

const settle = () => new Promise(r => setTimeout(r, 20));
const PRICES = { "/stream-planner/prices.json": { as_of: "2026-12-01", services: [{ name: "Aflix", mine: true }, { name: "Bflix" }] } };

// `extra` adds files to the ones every test has; anything else is a 404.
// `saved` is the services setting this browser holds, or {recent: [...]}; files in `held`
// stay on their way until p.arrive(url).
// `state` is what the history entry remembers (a reload or Back); the page is `height` tall.
async function hub(hash, extra, saved, held = [], state = null, height = Infinity) {
  const files = Object.assign({}, FILES, extra);
  const byId = {}, winOn = {}, docOn = {};
  let release;
  const gate = new Promise(r => { release = r; });
  const page = { height, scrollTo(y) { window.scrollY = y; }, y: () => window.scrollY, fire(type) { for (const fn of winOn[type] || []) fn(); }, closed: 0, scrolled: 0, cards: [], openCard: null };
  const waits = Object.fromEntries(held.map(url => { let go; const p = new Promise(r => { go = r; }); return [url, { p, go }]; }));
  const listen = (map) => (type, fn) => { (map[type] = map[type] || []).push(fn); };
  const location = { hash: hash || "", pathname: "/screen-family/", origin: "https://x.test" };
  const document = {
    title: "Screen family", body: el("body"), createElement: el, createTextNode: (t) => ({ text: t }),
    querySelector: (sel) => (/famcard/.test(sel) ? page.openCard : null), addEventListener: listen(docOn),
  };
  const make = document.createElement;
  // The parts of index.html are the elements with an id; what's in none of them is off the page.
  const wire = (e) => {
    const part = () => Object.values(byId).find(p => p.contains(e)) || null;
    Object.defineProperty(e, "isConnected", { get: () => !!part() });
    return Object.assign(e, { closest: part, focus() { document.activeElement = this; } });
  };
  document.createElement = (tag) => wire(make(tag));
  document.getElementById = (id) => (byId[id] = byId[id] || wire(make(id)));
  const window = { location, addEventListener: listen(winOn), innerHeight: 800, scrollY: 0, scrollTo(x, y) { window.scrollY = Math.min(y, page.height); }, scrollBy(x, y) { page.scrolled += y; }, FamilyCard: { mount() {}, close() { page.closed++; }, open(key) { page.cards.push(key); } } };
  document.defaultView = window;
  const history = { state, replaceState(s, _, h) { this.state = s; if (h !== undefined) location.hash = h; } };
  const box = vm.createContext({
    window, document, location, FamilyCard: window.FamilyCard, console: { warn() {} },
    URLSearchParams, history, setTimeout, clearTimeout,
    buildProfile: () => ({}), scoreCandidate: () => ({ score: 0.5 }),
    localStorage: { getItem: (k) => (saved && k === (saved.recent ? "family.recent" : "family.myServices") ? JSON.stringify(saved.recent || saved) : null), setItem() {}, removeItem() {} },
    fetch: async (url) => { await gate; if (waits[url]) await waits[url].p; return url in files ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 }; },
  });
  for (const f of ["family.js", "hub-core.js", "hub.js"]) vm.runInContext(src(f), box);
  const loading = winOn.DOMContentLoaded[0]();
  return Object.assign(page, {
    document,
    loaded: () => { release(); return loading; },
    // Lets every file but the held ones arrive, or one held file.
    some: () => { release(); return settle(); },
    arrive: (url) => { waits[url].go(); return settle(); },
    hash: () => location.hash, history,
    go(h) { location.hash = h; for (const fn of winOn.hashchange) fn(); },
    clickOn(target) { for (const fn of docOn.click) fn({ button: 0, target }); },
    // A click on a card link to `h`, on this page unless `extra` says otherwise.
    click(h, extra) {
      const a = { pathname: location.pathname, hash: h };
      for (const fn of docOn.click) fn(Object.assign({ button: 0, target: { closest: (sel) => (sel === "dialog a[href]" ? a : null) } }, extra));
    },
  });
}

test("the browser tab names the page that's showing, and the hub again at home", async () => {
  const p = await hub();
  await p.loaded();
  assert.equal(p.document.title, "Screen family");
  p.go("#title=movie:550");
  assert.equal(p.document.title, "Alpha · Screen family");
  p.go("#title=movie:999");   // the index has its name, the brain doesn't have it
  assert.equal(p.document.title, "Only A Name · Screen family");
  p.go("");
  assert.equal(p.document.title, "Screen family");
});

test("going to another page closes the card", async () => {
  const p = await hub();
  await p.loaded();
  p.go("#title=movie:550");
  assert.equal(p.closed, 1);
});

test("a card opened while the data loads stays open when it arrives", async () => {
  const p = await hub("#title=movie:550");
  await p.loaded();
  assert.equal(p.document.title, "Alpha · Screen family");
  assert.equal(p.closed, 0);
});

test("the card's link to the page already showing closes the card; a new-tab click doesn't", async () => {
  const p = await hub("#title=movie:550");
  await p.loaded();
  p.click("#title=movie:550", { ctrlKey: true });
  p.click("#title=movie:999");   // the hashchange that follows closes this one
  assert.equal(p.closed, 0);
  p.click("#title=movie:550");
  assert.equal(p.closed, 1);
});

test("while the data loads the freshness strip says so, and only a failure says it didn't load", async () => {
  const p = await hub("", PRICES);
  const strip = p.document.getElementById("freshness");
  const stale = () => all(strip).filter(c => /stale/.test(c.className)).length;
  assert.equal(text(strip).match(/loading…/g).length, 4);
  assert.doesNotMatch(text(strip), /didn't load/);
  assert.equal(stale(), 0);
  await p.loaded();
  assert.doesNotMatch(text(strip), /loading…/);
  assert.match(text(strip), /Brain nightly run didn't load/);   // its file is a 404 here
  assert.match(text(strip), /Planner prices (today|yesterday|\d+ days ago)/);
});

test("without the planner's services a title page says so, never \"Not on any\"", async () => {
  const view = (p) => text(p.document.getElementById("title-view"));
  const down = await hub("#title=movie:550");
  await down.loaded();
  assert.doesNotMatch(view(down), /Not on any/);
  assert.match(view(down), /Couldn't load the planner's services: .*404/);
  const up = await hub("#title=movie:550", PRICES);
  await up.loaded();
  assert.match(view(up), /Not on any/);
});

test("tonight needs no streaming service, and opens each title in Stremio", async () => {
  const titles = [["movie", 1, "tt0000001"], ["tv", 2, "tt0000002"], ["movie", 3, null]].map(([kind, tmdb_id, imdb_id]) => ({ kind, tmdb_id, imdb_id, name: `T${tmdb_id}`, seen: false, providers: [] }));
  const p = await hub("", { "/tv-and-movies-site/data.json": { titles } });   // the planner is down
  await p.loaded();
  const links = p.document.getElementById("tonight").querySelectorAll("a").map(text);
  assert.deepEqual(links, ["Browse all 3 unseen", "T1", "Stremio", "T2", "Stremio", "T3"]);
  p.go("#title=tv:2");
  assert.match(text(p.document.getElementById("title-view")), /Open in Stremio/);
  p.go("#title=movie:3");
  assert.doesNotMatch(text(p.document.getElementById("title-view")), /Stremio/);
});

test("ticking a service keeps the keyboard on its box", async () => {
  const p = await hub("", PRICES);
  await p.loaded();
  const box = (name) => p.document.getElementById("services").querySelectorAll("input").find(i => i.value === name);
  const old = box("Bflix");
  old.focus();
  old.on.change({ target: old });
  assert.notEqual(box("Bflix"), old, "the boxes are drawn again");
  assert.equal(p.document.activeElement, box("Bflix"));
});

test("the strip dates the index by its last check, and an old one says what that means", async () => {
  const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const strip = async (times) => {
    const p = await hub("", { "/screen-family/links.json": Object.assign({ version: 1, titles: {} }, times) });
    await p.loaded();
    const row = all(p.document.getElementById("freshness")).find(c => /Family index/.test(text(c)));
    return [text(row), /stale/.test(row.className)];
  };
  // Nothing new for 40 days, but checked last night: not old.
  assert.deepEqual(await strip({ generated_at: daysAgo(40), checked_at: daysAgo(1.1) }), ["Family index checked yesterday", false]);
  assert.deepEqual(await strip({ generated_at: daysAgo(40), checked_at: daysAgo(2.9) }), ["Family index checked 2 days ago", false]);
  assert.deepEqual(await strip({ generated_at: daysAgo(40), checked_at: daysAgo(5.1) }), ["Family index checked 5 days ago, so newer titles may be missing", true]);
  // An index from before checked_at existed.
  assert.deepEqual(await strip({ generated_at: daysAgo(1.1) }), ["Family index yesterday", false]);
  assert.deepEqual(await strip({}), ["Family index didn't load", true]);
});

test("one slow source doesn't hide what the others did, and an empty heartbeat isn't loading", async () => {
  const p = await hub("", Object.assign({ "/tv-and-movies-site/heartbeat.json": null }, PRICES), null, ["/tv-and-movies-site/radar.json"]);
  await p.some();
  const strip = text(p.document.getElementById("freshness"));
  assert.match(strip, /Brain nightly run didn't load/);
  assert.match(strip, /Planner prices (today|yesterday|\d+ days ago)/);
  assert.doesNotMatch(strip, /loading…/);
});

test("your saved services still answer when the planner is down", async () => {
  const view = async (match) => {
    const p = await hub("#title=movie:551", { "/tv-and-movies-site/data.json": { titles: [{ kind: "movie", tmdb_id: 551, name: "Beta", seen: false, providers: ["Bflix Plus"] }] } }, { names: match.slice(0, 1), match });
    await p.loaded();
    return text(p.document.getElementById("title-view"));
  };
  assert.match(await view(["Aflix"]), /Your servicesNot on any/);
  assert.match(await view(["Bflix", "Bflix Plus"]), /Your servicesBflix Plus/);
});

test("the hub lists what's just out apart from what's coming up, and no empty heading", async () => {
  const radar = (...dates) => Object.assign({ "/tv-and-movies-site/radar.json": { items: dates.map(d => ({ name: `on ${d}`, date: d, kind: "movie", tmdb_id: 550 })) } }, PRICES);
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, "0")).join("-"); };
  const tonight = async (...dates) => { const p = await hub("", radar(...dates)); await p.loaded(); return text(p.document.getElementById("tonight")); };
  const both = await tonight(day(-4), day(-3), day(-2), day(-1), day(30));
  assert.match(both, new RegExp(`Just out.*on ${day(-1)}.*on ${day(-4)}.*Coming up.*on ${day(30)}`));
  const future = await tonight(day(30));
  assert.match(future, /Coming up/);
  assert.doesNotMatch(future, /Just out/);
});

const BRAIN = "/tv-and-movies-site/data.json";

test("everything but the picks is in use before the brain's big file arrives", async () => {
  const sites = { "sites.json": { order: ["planner"], sites: { planner: { name: "The planner", status: "live", home: "/stream-planner/", blurb: "" } } } };
  const p = await hub("", Object.assign({}, sites, PRICES), null, [BRAIN]);
  const part = (id) => p.document.getElementById(id);
  part("finder").disabled = true;
  await p.some();
  assert.match(text(part("sites")), /The planner/);
  assert.equal(part("services").querySelectorAll("input").length, 2);
  assert.equal(part("finder").disabled, false);
  assert.match(text(part("tonight")), /Loading the brain's picks/);
  const box = part("services").querySelectorAll("input")[1];
  box.focus();
  await p.arrive(BRAIN);
  assert.doesNotMatch(text(part("tonight")), /Loading/);
  assert.equal(part("services").querySelectorAll("input")[1], box, "the boxes in use aren't drawn again");
  assert.equal(p.document.activeElement, box);
});

test("tonight's picks don't wait for any file but the brain's", async () => {
  const others = ["/tv-and-movies-site/radar.json", "/stream-planner/prices.json", "/screen-family/links.json", "sites.json"];
  const p = await hub("", null, null, others);
  await p.some();
  assert.match(text(p.document.getElementById("tonight")), /Alpha/);
});

test("a part drawn again gives the keyboard back to the same link", async () => {
  const radar = "/tv-and-movies-site/radar.json";
  const p = await hub("", Object.assign({
    [BRAIN]: { titles: [1, 2].map(id => ({ kind: "movie", tmdb_id: id, name: `T${id}`, seen: false, providers: ["Aflix"] })) },
    [radar]: { items: [] },
  }, PRICES), null, [radar]);
  await p.some();
  const links = () => p.document.getElementById("tonight").querySelectorAll("a").filter(a => /title=/.test(a.href));
  const old = links()[1];
  old.focus();
  await p.arrive(radar);
  assert.notEqual(links()[1], old);
  assert.equal(p.document.activeElement, links()[1]);
});

test("a recent title whose name arrives late keeps the keyboard", async () => {
  const NAMED = "/screen-family/names.json";
  const p = await hub("", null, { recent: [{ key: "movie:550", at: "2026-12-01T00:00:00Z" }] }, [BRAIN, NAMED]);
  await p.some();
  const link = () => p.document.getElementById("recent").querySelectorAll("a")[0];
  const old = link();
  assert.equal(text(old), "movie:550");
  old.focus();
  await p.arrive(NAMED);
  assert.equal(text(link()), "Alpha");
  assert.equal(p.document.activeElement, link());
});

test("a search typed before links.json arrives gains its badges", async () => {
  const LINKS = "/screen-family/links.json";
  const p = await hub("", { [LINKS]: { version: 1, titles: { "movie:550": { planner: "On Aflix" } } } }, null, [LINKS]);
  await p.some();
  p.document.getElementById("finder").value = "alpha";
  p.document.getElementById("finder").on.input();
  const results = () => text(p.document.getElementById("results"));
  assert.match(results(), /Alpha/);
  assert.doesNotMatch(results(), /On Aflix/);
  const link = () => p.document.getElementById("results").querySelectorAll("a")[0];
  const old = link();
  old.focus();
  await p.arrive(LINKS);
  assert.match(results(), /On Aflix/);
  assert.notEqual(link(), old);
  assert.equal(p.document.activeElement, link(), "and the keyboard stays on the same result");
});

test("search results gain their badges even when links.json lands on a title page", async () => {
  const LINKS = "/screen-family/links.json";
  const p = await hub("", { [LINKS]: { version: 1, titles: { "movie:550": { planner: "On Aflix" } } } }, null, [LINKS]);
  await p.some();
  p.document.getElementById("finder").value = "alpha";
  p.document.getElementById("finder").on.input();
  p.go("#title=movie:550");
  await p.arrive(LINKS);
  p.go("");
  assert.match(text(p.document.getElementById("results")), /On Aflix/);
});

test("a card open when the brain arrives is drawn again, unless someone is using it", async () => {
  // `use` runs with the open card's body before the brain arrives.
  const cards = async (use) => {
    const p = await hub("", null, null, [BRAIN]);
    await p.some();
    const body = { isConnected: true, getBoundingClientRect: () => ({ top: 0, bottom: 20 }), contains: (e) => e === body, closest: (sel) => (sel === "dialog" ? p.openCard : body) };
    p.openCard = { dataset: { key: "movie:550" }, querySelector: () => body };
    use(p, body);
    await p.arrive(BRAIN);
    return p.cards;
  };
  assert.deepEqual(await cards(() => {}), ["movie:550"]);
  assert.deepEqual(await cards((p, body) => p.clickOn(body)), [], "a click in it: a rating, or More");
  assert.deepEqual(await cards((p, body) => { p.document.activeElement = body; }), [], "the keyboard in it");
  assert.deepEqual(await cards((p) => { p.openCard.scrollTop = 40; }), [], "read further down");
  assert.deepEqual(await cards((p, body) => { p.clickOn(body); p.openCard.dataset.key = "person:1"; }), ["person:1"], "the click moved on to another card");
  assert.deepEqual(await cards((p, body) => { p.clickOn(body); p.clickOn({ closest: () => null }); }), ["movie:550"], "closed and opened again");
  const q = await hub();
  await q.loaded();
  assert.deepEqual(q.cards, [], "a closed card isn't opened");
});

test("a search being typed stays put on the screen when the picks appear above it", async () => {
  const p = await hub("", PRICES, null, [BRAIN]);
  await p.some();
  const finder = p.document.getElementById("finder"), tonight = p.document.getElementById("tonight");
  Object.defineProperty(finder, "top", { get: () => 100 + tonight.children.length });
  finder.focus();
  p.scrollTo(200);
  const before = finder.top;
  await p.arrive(BRAIN);
  assert.ok(finder.top > before);
  assert.equal(p.scrolled, finder.top - before);
});

test("picks appearing never scroll a page at its top, or one scrolled away from the search", async () => {
  for (const [top, scrollY] of [[300, 0], [-500, 1000], [900, 200]]) {   // in view; above and below an 800 px window
    const p = await hub("", PRICES, null, [BRAIN]);
    await p.some();
    const finder = p.document.getElementById("finder"), tonight = p.document.getElementById("tonight");
    Object.defineProperty(finder, "top", { get: () => top + tonight.children.length });
    finder.focus();
    p.scrollTo(scrollY);
    await p.arrive(BRAIN);
    assert.equal(p.scrolled, 0);
  }
});

test("browse: filters come from the link, change it, and only open titles that match", async () => {
  const titles = Array.from({ length: 60 }, (_, i) => ({
    kind: i % 2 ? "tv" : "movie", tmdb_id: i + 1, name: `T${i + 1}`, year: 1990 + i % 20, seen: false,
    genres: i < 4 ? ["Drama", "Crime"] : ["Drama"], runtime_min: 90,
  })).concat({ kind: "movie", tmdb_id: 99, name: "Seen it", year: 1991, seen: true, genres: ["Crime"] });
  const p = await hub("#browse&genre=Crime", { "/tv-and-movies-site/data.json": { titles } });
  const view = p.document.getElementById("browse-view");
  assert.match(text(view), /Loading every title/);
  await p.loaded();
  const names = () => view.querySelectorAll("a").map(text).filter(x => /^T|^Seen/.test(x));
  assert.equal(p.document.title, "Browse · Screen family");
  assert.equal(view.hidden, false);
  assert.equal(p.document.getElementById("home").hidden, true);
  assert.deepEqual(names(), ["T1", "T2", "T3", "T4"]);
  const [kind, genre] = view.querySelectorAll("select");
  assert.equal(genre.value, "Crime");
  kind.value = "movie"; kind.on.change();
  assert.deepEqual(names(), ["T1", "T3"]);
  assert.match(text(view.querySelector("li")), /T1.*Crime, Drama/, "the genre filtered on comes first");
  assert.equal(p.hash(), "#browse&kind=movie&genre=Crime");
  kind.value = ""; kind.on.change();
  genre.value = ""; genre.on.change();
  assert.equal(p.hash(), "#browse");
  assert.equal(names().length, 50);
  assert.match(text(view), /60 titles/);
  const more = view.querySelectorAll("button")[0];
  assert.equal(more.textContent, "Show 10 more");
  more.on.click();
  assert.equal(names().length, 60);
  assert.equal(more.hidden, true);
  assert.equal(text(p.document.activeElement), names()[50], "the keyboard goes to the first new title");
  p.go("#title=movie:1");
  p.go("#browse");   // Back, to the entry that remembers how far the list went
  assert.equal(names().length, 60);
  genre.value = "";
  p.scrollTo(300);
  view.querySelectorAll("select")[1].on.change();
  assert.equal(names().length, 50, "a new filter starts at the top");
  assert.deepEqual({ ...p.history.state }, { y: 300 }, "the entry forgets how far the old list went, but not the place on the page");
  p.go("");
  assert.equal(view.hidden, true);
  assert.equal(p.document.title, "Screen family");
});

test("browse says why it's empty when the brain's data didn't load", async () => {
  const p = await hub("#browse", { "/tv-and-movies-site/data.json": null });
  await p.loaded();
  assert.match(text(p.document.getElementById("browse-view")), /Couldn't load the brain/);
});

test("browse needs only the brain's file, and a slower one doesn't redraw a list in use", async () => {
  const radar = "/tv-and-movies-site/radar.json";
  const p = await hub("#browse", { [radar]: { items: [] } }, null, [radar]);
  await p.some();
  const view = p.document.getElementById("browse-view");
  assert.match(text(view), /1 title, best first/);
  const row = view.querySelector("li");
  await p.arrive(radar);
  assert.equal(view.querySelector("li"), row);
});

test("a reload returns to where you were, once late files make the page long enough", async () => {
  const p = await hub("", null, null, [BRAIN], { y: 900 }, 300);
  assert.equal(p.y(), 300, "as far as the short page goes");
  await p.some();
  assert.equal(p.y(), 300);
  p.height = 5000;
  await p.arrive(BRAIN);
  assert.equal(p.y(), 900);
  p.height = 9000;
  p.scrollTo(40);   // they moved on; nothing pulls them back
  p.go("");
  assert.equal(p.y(), 900, "Back to this entry goes to its place again");
});

test("someone who starts scrolling during a reload keeps their own place", async () => {
  const p = await hub("", null, null, [BRAIN], { y: 900 }, 300);
  p.fire("wheel");
  p.height = 5000;
  await p.arrive(BRAIN);
  assert.equal(p.y(), 300);
});

test("a new filter during a reload gives up the place the old list had", async () => {
  const radar = "/tv-and-movies-site/radar.json";
  const p = await hub("#browse", { [radar]: { items: [] } }, null, [radar], { y: 900, shown: 100 }, 300);
  await p.some();   // the brain is in, so the filters are; one file is still on its way
  assert.equal(p.y(), 300, "as far as the short page goes");
  const kind = p.document.getElementById("browse-view").querySelectorAll("select")[0];
  kind.value = "movie"; kind.on.change();
  assert.deepEqual({ ...p.history.state }, { y: 300 }, "the entry holds the place they are at now");
  p.height = 5000;
  await p.arrive(radar);
  assert.equal(p.y(), 300, "the last file doesn't pull the new list to the old one's place");
});

test("the place is remembered in the history entry, next to how far a list went, and a new page starts at its top", async () => {
  const p = await hub("#browse", null, null, [], { shown: 100 });
  await p.loaded();
  p.scrollTo(240);
  p.clickOn({ closest: () => null });
  assert.deepEqual({ ...p.history.state }, { shown: 100, y: 240 });   // a copy: the page makes its objects in its own realm
  p.history.state = null;   // a link makes a new entry
  p.go("#title=movie:550");
  assert.equal(p.y(), 0);
});
