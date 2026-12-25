"use strict";
// Drives the real hub.js through its own hashchange and click handlers, on a
// small fake page: moving between the home page and a title page must leave
// nothing of the last page behind (its card, its name in the browser tab).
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
    tagName: tag, children: [], dataset: {}, className: "", textContent: "", hidden: false,
    setAttribute() {}, addEventListener(type, fn) { on[type] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    insertBefore(c) { this.children.unshift(c); return c; },
    replaceChildren(...c) { this.children = c; },
    querySelectorAll: () => [], contains: () => false,
  };
}

const NAMES = { version: 1, titles: [["movie:550", "Alpha", 2000], ["movie:999", "Only A Name", 2001]] };
const FILES = {
  "/screen-family/names.json": NAMES,
  "/tv-and-movies-site/data.json": { titles: [{ kind: "movie", tmdb_id: 550, name: "Alpha", year: 2000, seen: false }] },
};

async function hub(hash) {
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
  const window = { location, addEventListener: listen(winOn), scrollTo() {}, FamilyCard: { mount() {}, close() { page.closed++; } } };
  document.defaultView = window;
  const box = vm.createContext({
    window, document, location, FamilyCard: window.FamilyCard, console: { warn() {} },
    buildProfile: () => ({}), scoreCandidate: () => ({ score: 0.5 }),
    fetch: async (url) => { await gate; return url in FILES ? { ok: true, json: async () => FILES[url] } : { ok: false, status: 404 }; },
  });
  for (const f of ["family.js", "hub-core.js", "hub.js"]) vm.runInContext(src(f), box);
  const loading = winOn.DOMContentLoaded[0]();
  return Object.assign(page, {
    document,
    loaded: () => { release(); return loading; },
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
