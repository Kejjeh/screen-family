"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../../docs/family-card.js");

const fx = name => JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/tmdb", name), "utf8"));

const BRAIN = [
  { tmdb_id: 550, kind: "movie", name: "Fight Club", year: 1999, seen: true, status: "loved", imdb_rating: 8.8, providers: ["Hulu"],
    people: [{ id: 287, name: "Brad Pitt", role: "actor" }, { id: 7467, name: "David Fincher", role: "director" }] },
  { tmdb_id: 161, kind: "movie", name: "Ocean's Eleven", year: 2001, seen: false, status: "ok", imdb_rating: 7.7,
    people: [{ id: 287, name: "Brad Pitt", role: "actor" }] },
  { tmdb_id: 1422, kind: "movie", name: "The Departed", year: 2006, seen: false, status: "ok", imdb_rating: 8.5,
    people: [{ id: 287, name: "Brad Pitt", role: "producer" }] },
  { tmdb_id: 1396, kind: "tv", name: "Breaking Bad", year: 2008, seen: true, status: "liked", people: [] },
];

test("parseCardKey reads titles and people, refuses the rest", () => {
  assert.deepEqual(C.parseCardKey("movie:550"), { type: "title", kind: "movie", id: 550, key: "movie:550" });
  assert.deepEqual(C.parseCardKey("person:287"), { type: "person", id: 287, key: "person:287" });
  for (const bad of ["550", "movie:0", "film:1", "person:", "person:01", "tv:1396 ", null]) assert.equal(C.parseCardKey(bad), null, String(bad));
  assert.equal(C.personKey(287), "person:287");
  assert.equal(C.personKey("x"), null);
});

test("tmdbUrl asks for credits with the details, one request per card", () => {
  assert.match(C.tmdbUrl(C.parseCardKey("movie:550"), "K"), /\/movie\/550\?append_to_response=credits&api_key=K$/);
  assert.match(C.tmdbUrl(C.parseCardKey("tv:1396"), "K"), /\/tv\/1396\?append_to_response=aggregate_credits&api_key=K$/);
  assert.match(C.tmdbUrl(C.parseCardKey("person:287"), "K"), /\/person\/287\?append_to_response=combined_credits&api_key=K$/);
});

test("titleView on a real film: director and writer first, cast in billing order", () => {
  const v = C.titleView(fx("movie_550.json"), "movie", null);
  assert.equal(v.name, "Fight Club");
  assert.equal(v.year, 1999);
  assert.equal(v.runtime, 139);
  assert.deepEqual(v.genres, ["Drama", "Thriller"]);
  assert.equal(v.tagline, "Mischief. Mayhem. Soap.");
  assert.match(v.overview, /insomniac/);
  assert.match(v.poster, /^https:\/\/image\.tmdb\.org\/t\/p\/w342\//);
  assert.deepEqual(v.makers.map(m => [m.name, m.role]), [["David Fincher", "Director"], ["Chuck Palahniuk", "Writer"]]);
  assert.deepEqual(v.cast.slice(0, 2).map(c => [c.id, c.name, c.role]), [[819, "Edward Norton", "Narrator"], [287, "Brad Pitt", "Tyler Durden"]]);
  assert.equal(v.cast.length, C.CONSTS.CAST_MAX);
  assert.equal(v.imdbId, "tt0137523");
});

test("titleView on a real show: creator from created_by, characters from aggregate roles", () => {
  const v = C.titleView(fx("tv_1396.json"), "tv", null);
  assert.equal(v.name, "Breaking Bad");
  assert.equal(v.year, 2008);
  assert.equal(v.seasons, 5);
  assert.equal(v.runtime, null);   // episode_run_time is [] and there's no last episode in the fixture
  assert.deepEqual(v.makers, [{ id: 66633, name: "Vince Gilligan", role: "Creator" }]);
  assert.deepEqual(v.cast[0], { id: 17419, name: "Bryan Cranston", role: "Walter White" });
});

test("personView: short bio, known-for by votes, and the brain's titles with them", () => {
  const inBrain = C.titlesWithPerson(BRAIN, 287);
  assert.deepEqual(inBrain.map(x => x.title.tmdb_id), [550, 161, 1422]);
  const v = C.personView(fx("person_287.json"), inBrain, t => (t.tmdb_id === 1422 ? 0.9 : 0.5));
  assert.equal(v.name, "Brad Pitt");
  assert.equal(v.dept, "Acting");
  assert.match(v.bioShort, /^William Bradley Pitt/);
  assert.equal(v.bioMore, true);
  assert.deepEqual(v.brain, {
    count: 3, seen: 1, loved: 1,
    picks: [
      { key: "movie:1422", name: "The Departed", year: 2006, score: 0.9, roles: ["producer"] },
      { key: "movie:161", name: "Ocean's Eleven", year: 2001, score: 0.5, roles: ["actor"] },
    ],
  });
  assert.deepEqual(v.knownFor.slice(0, 3).map(k => k.key), ["movie:550", "movie:1422", "movie:161"]);
  assert.ok(v.knownFor.some(k => k.key === "tv:1400" && k.name === "Friends" && k.year === 1994));
});

test("shortBio keeps whole sentences", () => {
  assert.deepEqual(C.shortBio("One. Two! Three? Four.", 2), { short: "One. Two!", more: true });
  assert.deepEqual(C.shortBio("Only one", 3), { short: "Only one", more: false });
  assert.deepEqual(C.shortBio("", 3), { short: "", more: false });
  assert.deepEqual(C.shortBio("It grossed $7.5 billion. Then more.", 1), { short: "It grossed $7.5 billion.", more: true });
});

test("findTitle accepts an array, a Map, an object or a getter", () => {
  const map = new Map(BRAIN.map(t => [`${t.kind}:${t.tmdb_id}`, t]));
  const obj = Object.fromEntries(map);
  for (const src of [BRAIN, map, obj, () => BRAIN]) assert.equal(C.findTitle(src, "tv:1396").name, "Breaking Bad");
  assert.equal(C.findTitle(BRAIN, "movie:1"), null);
  assert.equal(C.findTitle(null, "movie:550"), null);
});

test("titleFacts: your rating, brain score, IMDb, services", () => {
  assert.deepEqual(C.titleFacts(BRAIN[0], "loved", 0.734).map(f => f.text), ["You: Loved", "Brain 73", "IMDb 8.8", "On Hulu"]);
  assert.deepEqual(C.titleFacts(BRAIN[1], null, null).map(f => f.text), ["Not seen yet", "IMDb 7.7"]);
  assert.deepEqual(C.titleFacts(null, null, null).map(f => f.text), ["Not in your brain yet"]);
});

test("the fetcher fails loud on a refusal or an empty answer, and forgets failures", async () => {
  let calls = 0;
  const answers = [{ ok: false, status: 401 }, { ok: true, json: async () => ({}) }, { ok: true, json: async () => ({ id: 550 }) }];
  const get = C.createFetcher(async () => answers[calls++]);
  await assert.rejects(get("u"), /TMDb answered 401/);
  await assert.rejects(get("u"), /empty answer/);
  assert.deepEqual(await get("u"), { id: 550 });
  assert.deepEqual(await get("u"), { id: 550 });
  assert.equal(calls, 3);   // the success is cached
});

test("the card files stay on the ratings the brain uses", () => {
  assert.deepEqual(C.RATINGS, ["loved", "liked", "ok", "disliked", "hated"]);
});

test("without TMDb the card still has a name, the brain's summary and a person's titles", () => {
  const s = { titles: BRAIN, names: new Map([["person:999", "Someone Tagged"]]) };
  const t = C.fallbackJson(s, C.parseCardKey("movie:550"));
  const v = C.titleView(t, "movie", C.findTitle(BRAIN, "movie:550"));
  assert.equal(v.name, "Fight Club");
  assert.equal(v.year, 1999);
  assert.deepEqual(v.cast, []);
  assert.equal(C.fallbackJson(s, C.parseCardKey("person:287")).name, "Brad Pitt");
  assert.equal(C.fallbackJson(s, C.parseCardKey("person:999")).name, "Someone Tagged");
  const p = C.personView(C.fallbackJson(s, C.parseCardKey("person:287")), C.titlesWithPerson(BRAIN, 287), null);
  assert.equal(p.brain.count, 3);
  assert.deepEqual(p.knownFor, []);
});
