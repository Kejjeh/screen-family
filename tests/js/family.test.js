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
  assert.equal(F.titleUrl("hub", "movie:550"), null);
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
