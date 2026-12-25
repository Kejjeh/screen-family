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
    setAttribute(k, v) { if (k === "value" || k === "type") this[k] = v; }, addEventListener(type, fn) { on[type] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    insertBefore(c) { this.children.unshift(c); return c; },
    replaceChildren(...c) { this.children = c; },
    querySelectorAll(sel) { return all(this).filter(c => c.tagName === sel); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }, contains: () => false,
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

const PRICES = { "/stream-planner/prices.json": { as_of: "2026-12-01", services: [{ name: "Aflix", mine: true }, { name: "Bflix" }] } };

// `extra` adds files to the ones every test has; anything else is a 404.
// `saved` is the services setting this browser holds; `held`
// arrives when `until` resolves (never, by default).
async function hub(hash, extra, saved, held, until = new Promise(() => {})) {
  const files = Object.assign({}, FILES, extra);
  const byId = {}, winOn = {}, docOn = {};
  let release;
  const gate = new Promise(r => { release = r; });
  const page = { closed: 0 };
  const listen = (map) => (type, fn) => { (map[type] = map[type] || []).push(fn); };
  const location = { hash: hash || "", pathname: "/screen-family/", origin: "https://x.test" };
  const document = {
    title: "Screen family", body: el("body"), createElement: el, createTextNode: (t) => ({ text: t }),
    getElementById: (id) => (byId[id] = byId[id] || el(id)), querySelector: () => null, addEventListener: listen(docOn),
  };
  const make = document.createElement;
  document.createElement = (tag) => Object.assign(make(tag), { focus() { document.activeElement = this; } });
  const window = { location, addEventListener: listen(winOn), scrollTo() {}, FamilyCard: { mount() {}, close() { page.closed++; } } };
  document.defaultView = window;
  const history = { state: null, replaceState(state, _, h) { this.state = state; location.hash = h; } };
  const box = vm.createContext({
    window, document, location, FamilyCard: window.FamilyCard, console: { warn() {} },
    URLSearchParams, history,
    buildProfile: () => ({}), scoreCandidate: () => ({ score: 0.5 }),
    localStorage: { getItem: (k) => (k === "family.myServices" && saved ? JSON.stringify(saved) : null), setItem() {}, removeItem() {} },
    fetch: async (url) => { await gate; if (url === held) await until; return url in files ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 }; },
  });
  for (const f of ["family.js", "hub-core.js", "hub.js"]) vm.runInContext(src(f), box);
  const loading = winOn.DOMContentLoaded[0]();
  return Object.assign(page, {
    document,
    loaded: () => { release(); return loading; },
    hash: () => location.hash, history,
    go(h) { location.hash = h; for (const fn of winOn.hashchange) fn(); },
    // A click on a card link to `h`, on this page unless `extra` says otherwise.
    click(h, extra) {
      const a = { pathname: location.pathname, hash: h };
      for (const fn of docOn.click) fn(Object.assign({ button: 0, target: { closest: () => a } }, extra));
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

test("one slow source doesn't hide what the others did, and an empty heartbeat isn't loading", async () => {
  const p = await hub("", Object.assign({ "/tv-and-movies-site/heartbeat.json": null }, PRICES), null, "/tv-and-movies-site/radar.json");
  p.loaded();
  await new Promise(r => setTimeout(r, 20));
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
  view.querySelectorAll("select")[1].on.change();
  assert.equal(names().length, 50, "a new filter starts at the top");
  assert.equal(p.history.state, null, "and forgets how far the old list went");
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
  const p = await hub("#browse", null, null, radar);
  p.loaded();
  await new Promise(r => setTimeout(r, 20));
  assert.match(text(p.document.getElementById("browse-view")), /1 title, best first/);
  let arrive;
  const q = await hub("#browse", { [radar]: { items: [] } }, null, radar, new Promise(r => { arrive = r; }));
  const done = q.loaded();
  await new Promise(r => setTimeout(r, 20));
  const row = q.document.getElementById("browse-view").querySelector("li");
  arrive();
  await done;
  assert.equal(q.document.getElementById("browse-view").querySelector("li"), row);
});
