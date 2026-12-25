"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const F = require("../../docs/family.js");

const sitesJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../../docs/sites.json"), "utf8"));

test("SITES and ORDER match docs/sites.json", () => {
  assert.deepEqual(F.ORDER, sitesJson.order);
  for (const k of F.ORDER) {
    const s = sitesJson.sites[k];
    assert.deepEqual(F.SITES[k], { name: s.name, short: s.short, home: s.home, title_url: s.title_url, status: s.status });
  }
  assert.deepEqual(Object.keys(F.SITES).sort(), Object.keys(sitesJson.sites).sort());
});

test("titleKey / parseKey accept only kind:id", () => {
  assert.equal(F.titleKey("movie", 550), "movie:550");
  assert.equal(F.titleKey("tv", "1396"), "tv:1396");
  assert.equal(F.titleKey("person", 1), null);
  assert.equal(F.titleKey("movie", 0), null);
  assert.equal(F.titleKey("movie", "05"), null);
  assert.deepEqual(F.parseKey("tv:1396"), { kind: "tv", id: 1396 });
  assert.equal(F.parseKey("550"), null);
});

test("titleFromHash reads #title= and refuses anything else", () => {
  assert.equal(F.titleFromHash("#title=movie:550"), "movie:550");
  assert.equal(F.titleFromHash("#title=movie%3A550"), "movie:550");
  assert.equal(F.titleFromHash("#tab=x&title=tv:1396"), "tv:1396");
  assert.equal(F.titleFromHash("title=tv:1"), "tv:1");
  assert.equal(F.titleFromHash("#title=550"), null);
  assert.equal(F.titleFromHash("#title=movie:550<script>"), null);
  assert.equal(F.titleFromHash("#title=%E0%A4%A"), null);
  assert.equal(F.titleFromHash(""), null);
  assert.equal(F.titleFromHash(undefined), null);
  assert.equal(F.titleFromHash("#place=abc"), null);
});

test("titleUrl fills the site's template, or null", () => {
  assert.equal(F.titleUrl("planner", "movie:550"), "/stream-planner/#title=movie%3A550");
  assert.equal(F.titleUrl("hub", "movie:550"), "/screen-family/#title=movie%3A550");
  assert.equal(F.titleUrl("nope", "movie:550"), null);
  assert.equal(F.titleUrl("planner", "bad"), null);
});

const LINKS = {
  version: 1,
  titles: {
    "movie:550": { brain: "You loved it", planner: "On Netflix", prices: "$4.99 to rent", bigscreen: "Film Forum Thu" },
    "tv:1396": { brain: "Seen" },
  },
};

test("badgesFor: other live sites only, in family order, never self", () => {
  const b = F.badgesFor(LINKS, "movie:550", "brain");
  assert.deepEqual(b.map(x => x.site), ["planner"]);   // prices/bigscreen are planned, not live
  assert.deepEqual(b[0], { site: "planner", name: "Planner", label: "On Netflix", href: "/stream-planner/#title=movie%3A550" });
  assert.deepEqual(F.badgesFor(LINKS, "movie:550", ["planner"]).map(x => x.site), ["brain"]);
  assert.deepEqual(F.badgesFor(LINKS, "tv:1396", "brain"), []);
  assert.deepEqual(F.badgesFor(LINKS, "movie:1", "brain"), []);
  assert.deepEqual(F.badgesFor(null, "movie:550", "brain"), []);
  assert.deepEqual(F.badgesFor({ version: 2, titles: LINKS.titles }, "movie:550", "brain"), []);
  assert.deepEqual(F.badgesFor({ version: 1, titles: { "movie:550": { planner: 5 } } }, "movie:550", "brain"), []);
});

test("familyNav: live sites, current marked", () => {
  const nav = F.familyNav("planner");
  assert.deepEqual(nav.map(n => n.site), ["hub", "brain", "planner"]);
  assert.deepEqual(nav.filter(n => n.current).map(n => n.site), ["planner"]);
});

test("loadLinks never throws", async () => {
  const ok = async () => ({ ok: true, json: async () => LINKS });
  assert.deepEqual(await F.loadLinks(ok), LINKS);
  assert.equal(await F.loadLinks(async () => ({ ok: false })), null);
  assert.equal(await F.loadLinks(async () => { throw new Error("offline"); }), null);
  assert.equal(await F.loadLinks(async () => ({ ok: true, json: async () => { throw new SyntaxError("x"); } })), null);
  assert.equal(await F.loadLinks(async () => ({ ok: true, json: async () => ({ version: 1, titles: [] }) })), null);
  let seen = null;
  await F.loadLinks(async (u) => { seen = u; return { ok: false }; });
  assert.equal(seen, "/screen-family/links.json");
});

// A tiny fake DOM: enough to prove the helpers use textContent, not HTML.
function fakeDoc() {
  function el(tag) {
    return {
      tagName: tag, children: [], attrs: {}, className: "", textContent: "", href: "",
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c) { this.children.unshift(c); return c; },
      setAttribute(k, v) { this.attrs[k] = v; },
      get innerHTML() { throw new Error("innerHTML must not be used"); },
      set innerHTML(_) { throw new Error("innerHTML must not be used"); },
    };
  }
  const body = el("body");
  return {
    body,
    createElement: el,
    createTextNode: (t) => ({ text: t }),
    querySelector: (sel) => body.children.find(c => sel === "." + c.className) || null,
  };
}

test("renderBadgeRow builds text nodes; null when empty", () => {
  const doc = fakeDoc();
  assert.equal(F.renderBadgeRow(doc, []), null);
  const row = F.renderBadgeRow(doc, [{ site: "planner", name: "Planner", label: "<b>x</b>", href: "/p" }]);
  assert.equal(row.className, "family-badges");
  assert.equal(row.children[0].textContent, "Elsewhere:");
  const a = row.children[1];
  assert.equal(a.href, "/p");
  assert.equal(a.children[0].textContent, "Planner");
  assert.equal(a.children[1].text, " <b>x</b>");
});

test("mountFamilyBar inserts once at the top of body", () => {
  const doc = fakeDoc();
  const bar = F.mountFamilyBar(doc, "brain");
  assert.equal(bar.className, "family-bar");
  assert.equal(doc.body.children[0], bar);
  const current = bar.children.filter(a => a.className === "current");
  assert.deepEqual(current.map(a => a.textContent), ["Brain"]);
  assert.equal(F.mountFamilyBar(doc, "brain"), null);
  assert.equal(doc.body.children.length, 1);
});

test("mountFamilyBar adds the Find box after the site links", () => {
  const doc = fakeDoc();
  const bar = F.mountFamilyBar(doc, "planner");
  const last = bar.children[bar.children.length - 1];
  assert.equal(last.className, "family-find");
  assert.equal(last.children[0].textContent, "Find a title");
});

const NAMES = { version: 1, titles: [
  ["movie:550", "Fight Club", 1999],
  ["movie:329865", "Arrival", 2016],
  ["tv:1396", "Breaking Bad", 2008],
  ["movie:1", "The Arrival", 1996],
  ["movie:2", "Amélie", 2001],
  ["bad", "Arrival bad key", 2000],
] };

test("searchNames: prefix matches first, then shorter, accents ignored", () => {
  assert.deepEqual(F.searchNames(NAMES, "arriv").map(x => x.key), ["movie:329865", "movie:1"]);
  assert.deepEqual(F.searchNames(NAMES, "AMELIE"), [{ key: "movie:2", name: "Amélie", year: 2001 }]);
  assert.deepEqual(F.searchNames(NAMES, "a"), []);
  assert.deepEqual(F.searchNames(null, "arrival"), []);
  assert.equal(F.searchNames(NAMES, "r", 8).length, 0);
  assert.equal(F.searchNames(NAMES, "ar", 1).length, 1);
});

test("searchNames: a name with punctuation inside it is found however it's typed", () => {
  const names = { version: 1, titles: [
    ["movie:1", "The Elephant Man", 1980], ["movie:2", "Ant-Man", 2015], ["movie:3", "Spider-Man", 2002],
    ["movie:4", "Fahrenheit 9/11", 2004], ["movie:5", "Ocean's Eleven", 2001], ["movie:6", "The Rock", 1996],
    ["movie:7", "Waterloo Bridge", 1940], ["tv:8", "Conan O\u2019Brien", 1993],
  ] };
  const find = (q) => F.searchNames(names, q).map(x => x.name);
  for (const q of ["spider man", "Spider-Man", "spiderman"]) assert.deepEqual(find(q), ["Spider-Man"], q);
  for (const q of ["fahrenheit 9 11", "fahrenheit 911", "9/11"]) assert.deepEqual(find(q), ["Fahrenheit 9/11"], q);
  for (const q of ["oceans eleven", "ocean's eleven"]) assert.deepEqual(find(q), ["Ocean's Eleven"], q);
  assert.deepEqual(find("ant man"), ["Ant-Man", "The Elephant Man"]);
  for (const q of ["O'Bri", "O\u2019Bri"]) assert.deepEqual(find(q), ["Conan O\u2019Brien"], q);
  assert.deepEqual(find("her"), [], "words never run together: not The Rock");
  assert.deepEqual(find("--"), []);
});

test("loadNames never throws and checks the shape", async () => {
  assert.deepEqual(await F.loadNames(async () => ({ ok: true, json: async () => NAMES })), NAMES);
  assert.equal(await F.loadNames(async () => { throw new Error("x"); }), null);
  assert.equal(await F.loadNames(async () => ({ ok: true, json: async () => ({ version: 1, titles: {} }) })), null);
  let seen = null;
  await F.loadNames(async (u) => { seen = u; return { ok: false }; });
  assert.equal(seen, "/screen-family/names.json");
});

function memStore() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
}

test("my services: unset is null, set round-trips with aliases, null clears", () => {
  const st = memStore();
  assert.equal(F.getMyServices(st), null);
  assert.equal(F.setMyServices(["Apple TV", "Peacock"], ["Apple TV", "Peacock", "Peacock Premium+"], st), true);
  assert.deepEqual(F.getMyServices(st), { names: ["Apple TV", "Peacock"], match: ["Apple TV", "Peacock", "Peacock Premium+"] });
  assert.equal(F.onMyServices(["Peacock Premium+"], F.getMyServices(st)), true);
  assert.equal(F.onMyServices(["Netflix"], F.getMyServices(st)), false);
  assert.equal(F.setMyServices([], null, st), true);
  assert.deepEqual(F.getMyServices(st), { names: [], match: [] });   // "none" is a real answer
  assert.equal(F.setMyServices(["x", 5], null, st), false);
  assert.equal(F.setMyServices(null, null, st), true);
  assert.equal(F.getMyServices(st), null);
  st.setItem(F.SERVICES_KEY, "{broken");
  assert.equal(F.getMyServices(st), null);
  st.setItem(F.SERVICES_KEY, JSON.stringify({ names: ["A"], match: [] }));
  assert.deepEqual(F.getMyServices(st), { names: ["A"], match: ["A"] });
});

test("settings never throw when storage does", () => {
  const bad = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("x"); } };
  assert.equal(F.getMyServices(bad), null);
  assert.equal(F.setMyServices(["A"], null, bad), false);
  assert.deepEqual(F.recentTitles(bad), []);
  assert.equal(F.rememberTitle("movie:1", bad), false);
});

test("recent titles: newest first, no repeats, capped, bad keys refused", () => {
  const st = memStore();
  const t = (n) => new Date(Date.UTC(2026, 0, 1, 0, n));
  F.rememberTitle("movie:550", st, t(1));
  F.rememberTitle("tv:1396", st, t(2));
  F.rememberTitle("movie:550", st, t(3));
  assert.deepEqual(F.recentTitles(st).map(x => x.key), ["movie:550", "tv:1396"]);
  assert.equal(F.rememberTitle("movie:x", st), false);
  for (let i = 1; i <= 30; i++) F.rememberTitle(`movie:${i}`, st, t(10 + i));
  assert.equal(F.recentTitles(st).length, 20);
  assert.equal(F.recentTitles(st)[0].key, "movie:30");
  F.clearRecent(st);
  assert.deepEqual(F.recentTitles(st), []);
});
