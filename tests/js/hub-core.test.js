"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../../docs/hub-core.js");

const SERVICES = H.servicesFromPrices({ services: [
  { name: "Netflix", mine: false }, { name: "Apple TV", mine: true },
  { name: "Peacock", mine: false, aliases: ["Peacock Premium+"] }, { name: "" },
] });
const T = (id, name, providers, extra) => Object.assign({ tmdb_id: id, kind: "movie", name, providers, seen: false, status: "ok" }, extra || {});
const SCORED = [
  { title: T(1, "A", ["Netflix"]), score: 0.9 },
  { title: T(2, "B", ["Apple TV"]), score: 0.8 },
  { title: T(3, "C", ["Peacock Premium+", "Netflix"]), score: 0.7 },
  { title: T(4, "D", []), score: 0.95 },
  { title: T(5, "E", ["Apple TV", "Netflix"]), score: 0.5 },
];

test("servicesFromPrices keeps named services with their aliases", () => {
  assert.deepEqual(SERVICES.map(s => s.name), ["Netflix", "Apple TV", "Peacock"]);
  assert.deepEqual(SERVICES[2].match, ["Peacock", "Peacock Premium+"]);
  assert.deepEqual(H.servicesFromPrices(null), []);
});

test("effectiveServices: the family setting wins, else the planner's mine flags", () => {
  assert.deepEqual(H.effectiveServices(null, SERVICES), { names: ["Apple TV"], match: ["Apple TV"], source: "planner" });
  const saved = { names: ["Peacock"], match: ["Peacock", "Peacock Premium+"] };
  assert.equal(H.effectiveServices(saved, SERVICES).source, "family");
  assert.deepEqual(H.effectiveServices({ names: [], match: [] }, SERVICES).names, []);
});

test("tonightPicks: only titles on your services, best first, with where", () => {
  const mine = H.effectiveServices({ names: ["Apple TV", "Peacock"], match: ["Apple TV", "Peacock", "Peacock Premium+"] }, SERVICES);
  const picks = H.tonightPicks(SCORED, mine, SERVICES, 5);
  assert.deepEqual(picks.map(x => x.title.name), ["B", "C", "E"]);
  assert.deepEqual(picks[1].on, ["Peacock"]);
  assert.equal(H.tonightPicks(SCORED, mine, SERVICES, 1).length, 1);
});

test("servicesNudge: missing count among the top N and the service carrying most", () => {
  const mine = H.effectiveServices(null, SERVICES);
  const n = H.servicesNudge(SCORED, mine, SERVICES, 4);
  assert.equal(n.total, 4);
  assert.equal(n.missing, 3);  // D (nothing), A (Netflix), C (Peacock, Netflix)
  assert.deepEqual(n.best, { name: "Netflix", count: 2 });
  const none = H.servicesNudge([SCORED[1]], mine, SERVICES, 4);
  assert.equal(none.missing, 0);
  assert.equal(none.best, null);
});

test("freshness: days old, stale past the limit, missing when absent", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const rows = H.freshness(now, [
    { name: "a", at: "2026-12-07T21:28:18Z", maxDays: 2 },
    { name: "b", at: "2026-11-01", maxDays: 8 },
    { name: "c", at: null, maxDays: 2 },
    { name: "d", at: "garbage", maxDays: 2 },
  ]);
  assert.deepEqual(rows.map(r => [r.days, r.stale, r.missing]), [[0, false, false], [37, true, false], [null, true, true], [null, true, true]]);
  assert.equal(H.ageLabel(0), "today");
  assert.equal(H.ageLabel(1), "yesterday");
  assert.equal(H.ageLabel(5), "5 days ago");
});

test("upcoming: recent and future radar items, soonest first", () => {
  const radar = { items: [
    { name: "old", date: "2026-10-01", kind: "movie", tmdb_id: 1 },
    { name: "soon", date: "2026-12-20", kind: "tv", tmdb_id: 2 },
    { name: "recent", date: "2026-12-01", kind: "movie", tmdb_id: 3 },
    { name: "nodate", kind: "movie", tmdb_id: 4 },
  ] };
  assert.deepEqual(H.upcoming(radar, "2026-12-08").map(x => x.name), ["recent", "soon"]);
  assert.deepEqual(H.upcoming(null, "2026-12-08"), []);
});

test("externalLinks: where to watch, IMDb when known, TMDb", () => {
  const l = H.externalLinks({ kind: "movie", tmdb_id: 550, imdb_id: "tt0137523" });
  assert.deepEqual(l.map(x => x.label), ["Where to watch", "IMDb", "TMDb"]);
  assert.equal(l[0].href, "https://www.themoviedb.org/movie/550/watch?locale=US");
  assert.equal(l[1].href, "https://www.imdb.com/title/tt0137523/");
  assert.deepEqual(H.externalLinks({ kind: "tv", tmdb_id: 1396, imdb_id: "javascript:x" }).map(x => x.label), ["Where to watch", "TMDb"]);
  assert.deepEqual(H.externalLinks({ kind: "person", tmdb_id: 1 }), []);
});

test("statusLabel", () => {
  assert.equal(H.statusLabel({ seen: false }), "Not seen yet");
  assert.equal(H.statusLabel({ seen: true, status: "loved" }), "You loved it");
  assert.equal(H.statusLabel({ seen: true, status: "weird" }), "Seen");
});

test("titlePeople names makers before cast, once each, and caps the cast", () => {
  const t = { people: [
    { id: 1, name: "Actor One", role: "actor" },
    { id: 2, name: "Dir", role: "director" },
    { id: 2, name: "Dir", role: "writer" },
    { id: 3, name: "Maker", role: "creator" },
    { id: 4, name: "Actor Two", role: "actor" },
    { id: 2, name: "Dir", role: "actor" },
    { id: 5, name: "Actor Three", role: "actor" },
    { id: null, name: "No id", role: "actor" },
  ] };
  const r = H.titlePeople(t, 2);
  assert.deepEqual(r.makers.map(p => p.id), [3, 2]);
  assert.deepEqual(r.cast.map(p => p.id), [1, 4]);
  assert.deepEqual(H.titlePeople({}), { makers: [], cast: [] });
  const many = { people: [1, 2, 3, 4, 5].map(id => ({ id, name: `D${id}`, role: "director" })) };
  assert.equal(H.titlePeople(many).makers.length, H.CONSTS.MAKERS_N);
});
