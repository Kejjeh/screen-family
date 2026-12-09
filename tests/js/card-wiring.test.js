"use strict";
// The hub opens the family card from its title and person links. The card
// needs the brain's rater, which needs the brain's Supabase client, store and
// outbox first: <script> order is the dependency graph, so pin it here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const DOCS = path.join(__dirname, "..", "..", "docs");
const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map(m => m[1]);
const at = (name) => {
  const i = scripts.findIndex(s => s.endsWith(name));
  assert.ok(i >= 0, `index.html doesn't load ${name}`);
  return i;
};

test("the brain's rater loads after the scripts it needs, and before the hub", () => {
  for (const dep of ["supabase-js-2.110.0.min.js", "supabase-config.js", "status-store.js", "write-queue.js", "status-edit.js"]) {
    assert.ok(at(dep) < at("family-rater.js"), `${dep} must load before family-rater.js`);
    assert.ok(scripts[at(dep)].startsWith("/tv-and-movies-site/"), `${dep} must come from the brain, not a copy`);
  }
  assert.ok(scripts[at("family-rater.js")].startsWith("/tv-and-movies-site/"));
  assert.ok(at("family-rater.js") < at("hub.js"));
});

test("family-card.js loads after family.js and before the hub, with its stylesheet", () => {
  assert.ok(at("family.js") < at("family-card.js"));
  assert.ok(at("family-card.js") < at("hub.js"));
  assert.match(html, /href="family-card\.css/);
});

test("every title and person link the hub builds is tagged for the card", () => {
  const js = fs.readFileSync(path.join(DOCS, "hub.js"), "utf8");
  // Title links all come from titleLink(); a bare titleUrl("hub") anchor elsewhere would skip the card.
  const anchors = [...js.matchAll(/h\("a", \{ href: Family\.titleUrl\("hub"[^}]*\}/g)].map(m => m[0]);
  assert.ok(anchors.length >= 1);
  for (const a of anchors) assert.match(a, /data-fam-title/);
  assert.match(js, /"data-fam-person"/);
});
