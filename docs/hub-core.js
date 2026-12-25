/* hub-core.js: the hub's decisions, kept pure (no DOM, no fetch) so
 * tests/js/hub-core.test.js can drive them directly. hub.js is the glue.
 *
 * Scores come from the brain's own scorer (loaded from the brain site by the
 * page); nothing here scores a title itself.
 *
 * Exposed as the global `HubCore` and as a CommonJS export.
 */
(function (global) {
  "use strict";

  const CONSTS = {
    TONIGHT_N: 5,        // picks shown in "Tonight on your services"
    NUDGE_TOP: 20,       // "of your top 20 unseen picks, N aren't on your services"
    RADAR_BACK_DAYS: 14, // radar items this recent are "Just out"
    RADAR_N: 4,          // most titles in each of "Just out" and "Coming up"
    CAST_N: 6,           // first-billed cast named on a title page
    MAKERS_N: 3,         // creators/directors named on a title page
    BYLINE_N: 2,         // names after "by" under a title page's heading
    BROWSE_PAGE: 50,     // titles the browse page adds at a time
  };

  const HUB_NAME = "Screen family";   // index.html's <title>

  const SEEN_LABELS = {
    loved: "You loved it", liked: "You liked it", ok: "Seen", started: "Started",
    disliked: "You disliked it", hated: "You hated it",
  };

  function statusLabel(t) {
    if (!t) return "";
    if (!t.seen) return "Not seen yet";
    return SEEN_LABELS[t.status] || "Seen";
  }

  // IMDb, TMDb and TMDb's where-to-watch page (JustWatch data) for a title.
  function externalLinks(t) {
    if (!t || (t.kind !== "movie" && t.kind !== "tv") || !Number.isInteger(t.tmdb_id) || t.tmdb_id <= 0) return [];
    const base = `https://www.themoviedb.org/${t.kind}/${t.tmdb_id}`;
    const out = [{ label: "Where to watch", href: `${base}/watch?locale=US` }];
    if (typeof t.imdb_id === "string" && /^tt[0-9]{5,10}$/.test(t.imdb_id)) {
      out.push({ label: "IMDb", href: `https://www.imdb.com/title/${t.imdb_id}/` });
    }
    out.push({ label: "TMDb", href: base });
    return out;
  }

  // The planner's services as {name, match, mine}; `match` adds the aliases
  // the brain's provider data uses. [] when prices.json is unusable.
  function servicesFromPrices(prices) {
    const list = prices && Array.isArray(prices.services) ? prices.services : [];
    return list.filter(s => s && typeof s.name === "string" && s.name)
      .map(s => ({ name: s.name, match: [s.name].concat(Array.isArray(s.aliases) ? s.aliases : []), mine: s.mine === true }));
  }

  // The services you pay for: the family setting when set, else the
  // planner's `mine` flags. {names, match, source: "family" | "planner"}.
  function effectiveServices(saved, services) {
    if (saved && Array.isArray(saved.names) && Array.isArray(saved.match)) {
      return { names: saved.names.slice(), match: saved.match.slice(), source: "family" };
    }
    const mine = services.filter(s => s.mine);
    return { names: mine.map(s => s.name), match: mine.flatMap(s => s.match), source: "planner" };
  }

  // Which of your services (by label name) carry a title. Without the
  // planner's list there are no label names, but the saved setting's `match`
  // still tells: then these are the title's own names for your services.
  function servicesOn(t, mine, services) {
    const have = new Set((t && t.providers) || []);
    if (!services.length) return [...have].filter(p => mine.match.includes(p));
    return mine.names.filter(n => {
      const svc = services.find(s => s.name === n);
      const names = svc ? svc.match : [n];
      return names.some(x => have.has(x));
    });
  }

  function byScore(a, b) {
    return b.score - a.score || String(a.title.name).localeCompare(String(b.title.name));
  }

  // Your best unseen picks that stream on a service you pay for, best first.
  // scored: [{title, score}] for unseen titles.
  function tonightPicks(scored, mine, services, n) {
    return scored
      .map(x => ({ title: x.title, score: x.score, on: servicesOn(x.title, mine, services) }))
      .filter(x => x.on.length > 0)
      .sort(byScore)
      .slice(0, n || CONSTS.TONIGHT_N);
  }

  // Of your top N unseen picks, how many stream on none of your services,
  // and which other planner service carries the most of those.
  function servicesNudge(scored, mine, services, topN) {
    const top = scored.slice().sort(byScore).slice(0, topN || CONSTS.NUDGE_TOP);
    const missing = top.filter(x => servicesOn(x.title, mine, services).length === 0);
    const counts = new Map();
    for (const x of missing) {
      const have = new Set(x.title.providers || []);
      for (const s of services) {
        if (mine.names.includes(s.name)) continue;
        if (s.match.some(m => have.has(m))) counts.set(s.name, (counts.get(s.name) || 0) + 1);
      }
    }
    let best = null;
    for (const s of services) {
      const c = counts.get(s.name) || 0;
      if (c > 0 && (!best || c > best.count)) best = { name: s.name, count: c };
    }
    return { total: top.length, missing: missing.length, best };
  }

  // Age of each family source: rows [{name, at, maxDays, loading}] ->
  // [{name, at, days, stale, missing, loading}]. `at` is an ISO date or time.
  // A source still on its way is neither stale nor missing yet.
  function freshness(now, rows) {
    return rows.map(r => {
      if (r.loading) return { name: r.name, at: null, days: null, stale: false, missing: false, loading: true };
      const at = r.at ? new Date(r.at) : null;
      if (!at || isNaN(at)) return { name: r.name, at: null, days: null, stale: true, missing: true, loading: false };
      const days = Math.max(0, Math.floor((now - at) / 864e5));
      return { name: r.name, at, days, stale: days > r.maxDays, missing: false, loading: false };
    });
  }

  // "today", "yesterday", "3 days ago".
  function ageLabel(days) {
    if (days === null) return "unknown";
    if (days === 0) return "today";
    if (days === 1) return "yesterday";
    return `${days} days ago`;
  }

  // The brain's radar in two lists, each at most n long: `out`, dated today or
  // up to RADAR_BACK_DAYS ago, newest first, and `coming`, dated after today,
  // soonest first. `today` is "YYYY-MM-DD" in local time.
  function radarLists(radar, today, n) {
    const max = n || CONSTS.RADAR_N;
    const from = new Date(`${today}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - CONSTS.RADAR_BACK_DAYS);
    const cut = from.toISOString().slice(0, 10);
    const items = (radar && Array.isArray(radar.items) ? radar.items : [])
      .filter(x => x && typeof x.date === "string" && x.date >= cut && typeof x.name === "string")
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      out: items.filter(x => x.date <= today).reverse().slice(0, max),
      coming: items.filter(x => x.date > today).slice(0, max),
    };
  }

  function localDay(d) {
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // The people a title page names, as card links: creators and showrunners,
  // then directors, then the first-billed cast, one entry per person (a
  // writer-director counts once, under the first role that names them).
  const PEOPLE_ORDER = ["creator", "showrunner", "director", "actor"];
  function titlePeople(t, nCast) {
    const seen = new Set();
    const out = { makers: [], cast: [] };
    const people = Array.isArray(t && t.people) ? t.people : [];
    for (const role of PEOPLE_ORDER) {
      for (const p of people) {
        if (p.role !== role || p.id === null || p.id === undefined || !p.name || seen.has(p.id)) continue;
        if (role === "actor" && out.cast.length >= (nCast || CONSTS.CAST_N)) break;
        if (role !== "actor" && out.makers.length >= CONSTS.MAKERS_N) break;
        seen.add(p.id);
        (role === "actor" ? out.cast : out.makers).push({ id: p.id, name: p.name, role });
      }
    }
    return out;
  }

  // The names after "by" under a title: its creators and directors in the
  // brain's order, one entry per person (a creator who also directs is listed
  // under both roles).
  function byline(t, n) {
    const names = new Map();
    for (const p of Array.isArray(t && t.people) ? t.people : []) {
      if (!p || !p.name || (p.role !== "director" && p.role !== "creator")) continue;
      const who = p.id === null || p.id === undefined ? p.name : p.id;
      if (!names.has(who)) names.set(who, p.name);
    }
    return Array.from(names.values()).slice(0, n || CONSTS.BYLINE_N);
  }

  // ---- the browse page: every unseen title, filtered, best first ----

  const KINDS = { movie: "Films", tv: "Shows" };
  // "At most this long", in minutes (an episode's length for a show); "over"
  // is everything past the longest.
  const LENGTHS = { 30: "30 minutes or less", 60: "1 hour or less", 100: "1 h 40 or less", 120: "2 hours or less", over: "Over 2 hours" };
  // TMDb files shows under paired genres; films have them apart.
  const SPLIT_GENRES = {
    "Action & Adventure": ["Action", "Adventure"], "Sci-Fi & Fantasy": ["Science Fiction", "Fantasy"],
    "War & Politics": ["War"], Kids: ["Family"],
  };

  function genresOf(t) {
    const list = t && Array.isArray(t.genres) ? t.genres : [];
    return Array.from(new Set(list.flatMap(g => (Object.hasOwn(SPLIT_GENRES, g) ? SPLIT_GENRES[g] : [g]))));
  }

  // "#browse&kind=movie&genre=Crime&length=120&decade=1990" -> the filters it
  // names; null when the hash isn't the browse page's. A value that can't be
  // right is dropped, so an old or mistyped link still opens the page.
  function parseBrowse(hash) {
    const q = new URLSearchParams(String(hash || "").replace(/^#/, ""));
    if (!q.has("browse")) return null;
    const f = {};
    if (Object.hasOwn(KINDS, q.get("kind") || "")) f.kind = q.get("kind");
    if (q.get("genre")) f.genre = q.get("genre").slice(0, 40);
    if (Object.hasOwn(LENGTHS, q.get("length") || "")) f.length = q.get("length");
    if (/^(18|19|20)[0-9]0$/.test(q.get("decade") || "")) f.decade = q.get("decade");
    return f;
  }

  function browseHash(f) {
    return "#" + ["browse"].concat(["kind", "genre", "length", "decade"].filter(k => f[k]).map(k => `${k}=${encodeURIComponent(f[k])}`)).join("&");
  }

  // The genres and decades to choose from: genres by name, decades newest first.
  function browseOptions(scored) {
    const genres = new Set(), decades = new Set();
    for (const { title: t } of scored) {
      for (const g of genresOf(t)) genres.add(g);
      if (Number.isInteger(t.year) && t.year > 0) decades.add(String(Math.floor(t.year / 10) * 10));
    }
    return { genres: Array.from(genres).sort((a, b) => a.localeCompare(b)), decades: Array.from(decades).sort().reverse() };
  }

  // {items, noLength}: the titles that match, best first, and how many match
  // everything but have no known length to compare.
  function browse(scored, f) {
    let noLength = 0;
    const items = scored.filter(({ title: t }) => {
      if (f.kind && t.kind !== f.kind) return false;
      if (f.genre && !genresOf(t).includes(f.genre)) return false;
      if (f.decade && Math.floor(t.year / 10) * 10 !== Number(f.decade)) return false;
      if (!f.length) return true;
      if (!(t.runtime_min > 0)) { noLength++; return false; }
      return f.length === "over" ? t.runtime_min > 120 : t.runtime_min <= Number(f.length);
    }).sort(byScore);
    return { items, noLength };
  }

  // The browser tab's title: the hub's own name at home (no title open).
  function pageTitle(name) {
    return name ? `${name} · ${HUB_NAME}` : HUB_NAME;
  }

  const API = {
    CONSTS, KINDS, LENGTHS, genresOf, parseBrowse, browseHash, browseOptions, browse, titlePeople, byline, pageTitle, statusLabel, externalLinks, servicesFromPrices, effectiveServices, servicesOn,
    tonightPicks, servicesNudge, freshness, ageLabel, radarLists, localDay,
  };
  global.HubCore = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
