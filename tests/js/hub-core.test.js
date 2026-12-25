"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

test("tonightPicks: the best titles of the whole list, wherever they stream", () => {
  assert.deepEqual(H.tonightPicks(SCORED, 3).map(x => x.title.name), ["D", "A", "B"]);   // D streams nowhere
  assert.equal(H.tonightPicks(SCORED.concat(SCORED)).length, H.CONSTS.TONIGHT_N);
  assert.deepEqual(H.tonightPicks([]), []);
});

test("servicesOn: which of your services a title streams on, by any of their names", () => {
  const mine = H.effectiveServices({ names: ["Apple TV", "Peacock"], match: ["Apple TV", "Peacock", "Peacock Premium+"] }, SERVICES);
  assert.deepEqual(SCORED.map(x => H.servicesOn(x.title, mine, SERVICES)), [[], ["Apple TV"], ["Peacock"], [], ["Apple TV"]]);
});

test("stremioUrl: a film on its streams, a show on its episodes, nothing without a real IMDb id", () => {
  assert.equal(H.stremioUrl({ kind: "movie", imdb_id: "tt0137523" }), "stremio:///detail/movie/tt0137523/tt0137523");
  assert.equal(H.stremioUrl({ kind: "tv", imdb_id: "tt0903747" }), "stremio:///detail/series/tt0903747");
  for (const imdb_id of [undefined, null, "", "tt1", "tt0137523/x", "javascript:x"]) assert.equal(H.stremioUrl({ kind: "movie", imdb_id }), null, String(imdb_id));
  assert.equal(H.stremioUrl({ kind: "person", imdb_id: "tt0137523" }), null);
  assert.equal(H.stremioUrl(null), null);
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

test("radarLists: just out newest first, coming up soonest first, each with its own room", () => {
  const item = (date) => ({ name: date, date, kind: "movie", tmdb_id: 1 });
  const dates = ["2026-12-20", "2026-11-23", "2026-12-08", "2026-12-01", "2026-11-24", "2026-12-09", "2026-12-05", "2026-12-03", "2027-01-02"];
  const radar = { items: dates.map(item).concat({ name: "nodate" }, null) };
  const names = (l) => l.map(x => x.name);
  const { out, coming } = H.radarLists(radar, "2026-12-08");
  assert.deepEqual(names(out), ["2026-12-08", "2026-12-05", "2026-12-03", "2026-12-01"]);   // today is out
  assert.deepEqual(names(coming), ["2026-12-09", "2026-12-20", "2027-01-02"]);
  assert.deepEqual(names(H.radarLists(radar, "2026-12-08", 9).out).slice(-1), ["2026-11-24"], "14 days back, no more");
  assert.deepEqual(H.radarLists(null, "2026-12-08"), { out: [], coming: [] });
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

test("byline names each creator or director once, in order, at most two", () => {
  const t = { people: [
    { id: 1, name: "Pat Maker", role: "creator" },
    { id: 9, name: "Actor", role: "actor" },
    { id: 1, name: "Pat Maker", role: "director" },
    { id: 2, name: "Dir Two", role: "director" },
    { id: 3, name: "Dir Three", role: "director" },
  ] };
  assert.deepEqual(H.byline(t), ["Pat Maker", "Dir Two"]);
  assert.deepEqual(H.byline(t, 5), ["Pat Maker", "Dir Two", "Dir Three"]);
  // Two people who share a name are still two people.
  assert.deepEqual(H.byline({ people: [{ id: 1, name: "Sam", role: "director" }, { id: 2, name: "Sam", role: "director" }] }), ["Sam", "Sam"]);
  assert.deepEqual(H.byline({}), []);
  assert.deepEqual(H.byline(null), []);
});

test("pageTitle: the title's name, or the hub's own name (as index.html has it)", () => {
  assert.equal(H.pageTitle("Fight Club"), "Fight Club · Screen family");
  const html = fs.readFileSync(path.join(__dirname, "../../docs/index.html"), "utf8");
  assert.equal(H.pageTitle(null), /<title>([^<]*)<\/title>/.exec(html)[1]);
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

test("parseBrowse and browseHash: the link carries the filters, and drops what can't be right", () => {
  const f = { kind: "tv", genre: "Science Fiction", length: "over", decade: "1990" };
  assert.deepEqual(H.parseBrowse(H.browseHash(f)), f);
  assert.equal(H.browseHash({}), "#browse");
  assert.deepEqual(H.parseBrowse("#browse"), {});
  assert.deepEqual(H.parseBrowse("#browse&kind=toString&length=7&decade=1995&genre="), {});
  for (const h of ["", "#", "#title=movie:550", "#browser", null]) assert.equal(H.parseBrowse(h), null, String(h));
});

test("browse: every filter at once, best first, and titles of unknown length are counted, not hidden", () => {
  const t = (name, x) => ({ title: Object.assign({ name, kind: "movie", year: 1994, genres: ["Crime"], runtime_min: 100 }, x.t), score: x.s });
  const scored = [
    t("B", { s: 0.2 }), t("A", { s: 0.9 }), t("long", { s: 1, t: { runtime_min: 121 } }), t("show", { s: 1, t: { kind: "tv" } }),
    t("later", { s: 1, t: { year: 2000 } }), t("other", { s: 1, t: { genres: ["Drama"] } }), t("unknown", { s: 1, t: { runtime_min: null } }),
    t("no year", { s: 1, t: { year: null } }),
  ];
  const names = (f) => H.browse(scored, f).items.map(x => x.title.name);
  assert.deepEqual(names({ kind: "movie", genre: "Crime", length: "100", decade: "1990" }), ["A", "B"]);
  assert.equal(H.browse(scored, { kind: "movie", genre: "Crime", length: "100", decade: "1990" }).noLength, 1);
  assert.deepEqual(names({ length: "over" }), ["long"]);
  assert.equal(names({}).length, 8);
  assert.equal(H.browse(scored, {}).noLength, 0);
});

test("browseOptions: a show's paired genres count as each one, decades newest first", () => {
  const o = H.browseOptions([
    { title: { genres: ["Sci-Fi & Fantasy", "Drama"], year: 2008 } }, { title: { genres: ["Fantasy", "Kids"], year: 1999 } }, { title: { year: null, genres: ["constructor"] } },
  ]);
  assert.deepEqual(o, { genres: ["constructor", "Drama", "Family", "Fantasy", "Science Fiction"], decades: ["2000", "1990"] });
});
