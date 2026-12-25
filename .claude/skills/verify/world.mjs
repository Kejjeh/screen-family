// A made-up brain, planner and TMDb for verify.mjs. Every title, score and
// service is invented, except Fight Club and Brad Pitt, whose TMDb answers are
// the ones already in tests/fixtures/tmdb/. No request leaves the machine.
//
// EXPECTED holds the answers, worked out by hand from the lists below. Do not
// paste in what the page printed: the point is that two readings agree.

// Late evening in New York, when the UTC date is already the 11th.
export const TZ = 'America/New_York';
export const NOW = '2031-03-11T01:30:00Z';

// Markup that must reach the screen as text: names come from outside this repo.
const HOSTILE = '<i class="planted">x</i>';

export const PRICES = {
  as_of: '2031-02-20',
  services: [
    { name: 'Aflix', aliases: ['Aflix with Ads'], mine: true },
    { name: 'Bmax' },
    { name: 'Cplus' },
  ],
};

const PITT = { id: 287, name: 'Brad Pitt', role: 'actor' };
const VALE = { id: 9101, name: 'Ines Vale', role: 'director' };
const film = (tmdb_id, name, year, score, providers, more) => ({ kind: 'movie', tmdb_id, name, year, seen: false, verify_score: score, providers, people: [], genres: [], ...more });

export const TITLES = [
  film(550, 'Fight Club', 1999, null, ['Bmax'], { seen: true, status: 'loved', imdb_rating: 8.8, imdb_id: 'tt0137523', people: [PITT] }),
  film(900008, 'Old Signal', 1987, null, [], { seen: true, status: 'liked' }),
  film(900001, 'Glass Harbour', 2019, 0.91, ['Aflix with Ads'], { imdb_rating: 7.4, imdb_id: 'tt9900001', runtime_min: 104, genres: ['Crime', 'Drama'], people: [VALE, { ...VALE, role: 'actor' }] }),
  // The same number as the film above. Only the kind tells them apart.
  film(900001, 'Glass Harbour Nights', 2021, 0.88, ['Bmax', 'Cplus'], { kind: 'tv' }),
  film(900007, 'Low Tide', 2024, 0.83, ['Aflix'], { kind: 'tv', genres: ['Crime', 'Action & Adventure'] }),
  film(900003, 'The Quiet Ferry', 2016, 0.74, ['Aflix', 'Bmax', 'Kiosk TV'], { runtime_min: 95, genres: ['Crime'], people: [PITT] }),
  film(900004, 'Zoë’s Lantern', 2011, 0.66, ['Cplus']),
  film(900005, `Orchard ${HOSTILE}`, 2008, 0.52, ['Aflix'], { runtime_min: 88, genres: ['Comedy'], people: [PITT] }),
  film(900009, 'Salt Road', 2003, 0.45, ['Aflix'], { genres: ['Adventure'] }),
  film(900006, 'Paper Comet', 1994, 0.31, []),
  film(900010, 'Dull Thud', 2001, 0.12, ['Aflix']),
];

const radar = (tmdb_id, date, name) => ({ kind: 'movie', tmdb_id, date, name });
export const RADAR = { items: [
  radar(900101, '2031-04-02', 'Next Month'),
  radar(900102, '2031-02-23', 'Fifteen Days Back'),   // too old to show
  radar(900103, '2031-02-24', 'Fourteen Days Back'),
  radar(900104, '2031-03-11', 'Tomorrow Here'),       // already "today" in UTC
  radar(900105, '2031-03-10', 'Out Today'),
  radar(900106, '2031-03-05', 'Last Week'),
] };

export const EXPECTED = {
  indexed: TITLES.length,          // 11: the build must keep the film and the show with one number
  // Unseen and on Aflix (or its alias), best score first, five at most: Dull Thud is sixth.
  picks: ['91 Glass Harbour', '83 Low Tide', '74 The Quiet Ferry', '52 Orchard ' + HOSTILE, '45 Salt Road'],
  // Nine unseen. Not on Aflix: Nights (Bmax, Cplus), Lantern (Cplus), Comet (nowhere).
  nudge: '3 of your top 9 unseen picks aren\'t on your services. Cplus carries 2 of them.',
  // With Cplus ticked too, Nights and Lantern come in and Orchard and Salt Road drop out.
  picksWithCplus: ['91 Glass Harbour', '88 Glass Harbour Nights', '83 Low Tide', '74 The Quiet Ferry', '66 Zoë’s Lantern'],
  nudgeWithCplus: '1 of your top 9 unseen picks aren\'t on your services.',
  // Every unseen title, wherever it streams, best score first.
  browse: ['91 Glass Harbour', '88 Glass Harbour Nights', '83 Low Tide', '74 The Quiet Ferry', '66 Zoë’s Lantern', '52 Orchard ' + HOSTILE, '45 Salt Road', '31 Paper Comet', '12 Dull Thud'],
  crime: ['91 Glass Harbour', '83 Low Tide', '74 The Quiet Ferry'],
  // Of those, Harbour runs 104 minutes and Low Tide's length isn't known.
  shortCrime: ['74 The Quiet Ferry'],
  shortCrimeCount: "1 title, best first by the brain's score. 1 more would match, but its length isn't known.",
  out: ['Out Today', 'Last Week', 'Fourteen Days Back'],
  coming: ['Tomorrow Here', 'Next Month'],
  // 10 March, 21:30 in New York. The brain's data is 10 days old, past its limit of 8.
  freshness: 'Data: Brain nightly run todayBrain data 10 days agoFamily index yesterdayPlanner prices 19 days ago',
};

export const brainData = { generated_at: '2031-03-01T00:00:00Z', titles: TITLES };
const HEARTBEAT = { last_run: '2031-03-10T12:00:00Z' };

// Stand-ins for the scripts the page borrows from the brain site. They keep the
// names and shapes hub.js uses. The brain's real ones are not checked here.
const BRAIN_SCRIPTS = {
  'rating-map.js': '', 'taste-profile.js': 'function buildProfile(seen) { return { seen: seen.length }; }',
  // Refuses a profile that isn't built from exactly the two seen titles.
  'scorer.js': 'function scoreCandidate(t, p) { if (p.seen !== 2 || t.seen) throw new Error("bad scorer input"); return { score: t.verify_score }; }',
  'vendor/supabase-js-2.110.0.min.js': '', 'supabase-config.js': '', 'status-store.js': '', 'write-queue.js': '',
  'tmdb-config.js': 'window.TMDB_API_KEY = "made-up-key";', 'status-edit.js': '',
  'family-rater.js': 'window.FamilyRater = { standalone: async () => window.verifyRater };',
};

// What the world says to each address. `down` turns the brain and planner off.
export function answer(url, { down, read, built }) {
  const { origin, pathname: p, searchParams } = url;
  const json = (x) => ({ status: 200, type: 'application/json', body: JSON.stringify(x) });
  const no = (status) => ({ status, type: 'text/plain', body: 'made-up refusal' });
  if (origin === 'https://fonts.googleapis.com') return { status: 200, type: 'text/css', body: '' };
  if (origin === 'https://api.themoviedb.org' && searchParams.get('api_key') === 'made-up-key') {
    if (p === '/3/movie/550') return { ...json({}), body: read('tests/fixtures/tmdb/movie_550.json') };
    if (p === '/3/person/287') return { ...json({}), body: read('tests/fixtures/tmdb/person_287.json') };
    if (p === '/3/movie/900005') return json({ id: 900005, title: TITLES.find((t) => t.tmdb_id === 900005).name, overview: `A made-up plot ${HOSTILE}.`, credits: {} });
    if (p === '/3/tv/900007' || p === '/3/movie/900003') return no(500);      // TMDb is broken for these
  }
  if (origin === 'http://localhost:8000') {
    if (p === '/screen-family/links.json' || p === '/screen-family/names.json') return { ...json({}), body: built(p.split('/').pop()) };
    if (p.startsWith('/screen-family/')) {
      const name = p.slice('/screen-family/'.length);
      const type = { js: 'text/javascript', css: 'text/css', json: 'application/json' }[name.split('.').pop()];
      const body = type && read(`docs/${name}`);
      if (body) return { status: 200, type, body };
    }
    if (p.startsWith('/tv-and-movies-site/')) {
      const name = p.slice('/tv-and-movies-site/'.length);
      if (name in BRAIN_SCRIPTS) return { status: 200, type: 'text/javascript', body: BRAIN_SCRIPTS[name] };
      const data = { 'data.json': brainData, 'radar.json': RADAR, 'heartbeat.json': HEARTBEAT }[name];
      if (data) return down ? no(404) : json(data);
    }
    if (p === '/stream-planner/prices.json') return down ? no(503) : json(PRICES);
  }
  return null;     // an address the world doesn't know: the run fails and names it
}
