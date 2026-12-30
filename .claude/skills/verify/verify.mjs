// Builds the family index with the real scripts/build_links.py from made-up
// sources, then boots the real docs/index.html and every script it names in
// jsdom, and uses the page the way a person would.
//
//   node .claude/skills/verify/verify.mjs
//
// Offline: world.mjs answers every request. jsdom has no layout engine, so
// nothing here sees CSS; SKILL.md step 3 covers that.
// Exit 0 all passed, 1 a check failed, 2 jsdom or Python is missing.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answer, brainData, EXPECTED, NOW, PRICES, TZ } from './world.mjs';

process.exitCode = 1;       // until the last line says otherwise: a run that dies early has not passed
process.env.TZ = TZ;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CACHE = process.env.SF_VERIFY_DEPS || join(homedir(), '.cache', 'screen-family-verify');
if (!existsSync(join(CACHE, 'node_modules', 'jsdom'))) {
  console.error(`jsdom is missing. It stays outside the repo, which has no dependencies:\n  npm install --prefix "${CACHE}" jsdom@31`);
  process.exit(2);
}
const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 11))']).status === 0);
if (!python) { console.error('Python 3.11 or newer is missing; scripts/build_links.py needs it.'); process.exit(2); }
const { JSDOM, VirtualConsole, requestInterceptor } = createRequire(join(CACHE, 'x.js'))('jsdom');

let failed = 0; let passed = 0;
const check = (name, ok, got) => {
  if (ok) { passed += 1; console.log(`  ok    ${name}`); } else { failed += 1; console.log(`  FAIL  ${name}${got === undefined ? '' : `\n          got: ${JSON.stringify(got)}`}`); }
};
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), got);
const problems = [];
process.on('unhandledRejection', (e) => problems.push(`unhandled rejection: ${e?.message || e}`));

/* ---------- the nightly build, in a scratch copy so docs/ is never written ---------- */

const work = mkdtempSync(join(tmpdir(), 'screen-family-verify-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
for (const d of ['scripts', 'docs']) mkdirSync(join(work, d));
cpSync(join(ROOT, 'scripts', 'build_links.py'), join(work, 'scripts', 'build_links.py'));
cpSync(join(ROOT, 'docs', 'sites.json'), join(work, 'docs', 'sites.json'));
const put = (name, x) => { writeFileSync(join(work, name), JSON.stringify(x)); return join(work, name); };
const built = (name) => readFileSync(join(work, 'docs', name), 'utf8');
const build = (brain) => spawnSync(python, [join(work, 'scripts', 'build_links.py'), '--brain', brain, '--planner', put('prices.json', PRICES)], { encoding: 'utf8' });

console.log('\nThe nightly build');
const first = build(put('data.json', brainData));
check('build_links.py builds the index', first.status === 0, first.stderr);
if (first.status !== 0) { console.log('\nVERIFY FAILED'); process.exit(1); }
const index = JSON.parse(built('links.json'));
same('a title that streams on two services gets no streaming label', index.titles['movie:900003'], { brain: 'Not seen yet' });
same('a show and a film with one number stay apart', [index.titles['movie:900001'], index.titles['tv:900001']], [{ brain: 'Not seen yet' }, { brain: 'Not seen yet' }]);
same('a seen title says how it was rated', index.titles['movie:550'], { brain: 'You loved it' });
const before = built('links.json') + built('names.json');
const again = build(put('empty.json', { titles: [] }));
check('an empty brain is refused and the old index stays', again.status === 1 && /Nothing written/.test(again.stderr) && before === built('links.json') + built('names.json'), again.stderr);
check('the build says when it checked', !!index.checked_at && index.checked_at === index.generated_at, index.checked_at);
// The build stamps the real clock; the page below lives in March 2031.
writeFileSync(join(work, 'docs', 'links.json'), JSON.stringify({ ...index, generated_at: '2031-01-05T18:00:00Z', checked_at: '2031-03-09T18:00:00Z' }));

/* ---------- the browser ---------- */

const read = (name) => { const f = join(ROOT, name); return existsSync(f) ? readFileSync(f, 'utf8') : ''; };

async function visit(label, { hash = '', down = false, saved = null, rater, run }) {
  console.log(`\n${label}`);
  const unknown = new Set();
  const serve = (raw) => {
    const url = new URL(raw, 'http://localhost:8000/screen-family/');
    const a = answer(url, { down, read, built });
    if (!a) unknown.add(url.origin + url.pathname);
    return new Response(a ? a.body : '', { status: a ? a.status : 404, headers: { 'Content-Type': a ? a.type : 'text/plain' } });
  };
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => problems.push(`page error: ${e.message}`));
  for (const level of ['error', 'warn']) virtualConsole.on(level, (...a) => problems.push(`console.${level}: ${a.map((x) => x?.message || x).join(' ')}`));
  const dom = new JSDOM(read('docs/index.html'), {
    url: `http://localhost:8000/screen-family/${hash}`, pretendToBeVisual: true, runScripts: 'dangerously', virtualConsole,
    resources: { interceptors: [requestInterceptor((r) => serve(r.url))] },
    beforeParse(w) {
      const Real = w.Date;
      w.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return Real.parse(NOW); } };
      w.fetch = async (u) => serve(u);
      w.scrollTo = () => {};
      w.verifyRater = rater;
      if (saved) w.localStorage.setItem('family.myServices', JSON.stringify(saved));
      // jsdom draws <dialog> but can't open one as a modal.
      const D = w.HTMLDialogElement.prototype;
      D.showModal ||= function () { this.setAttribute('open', ''); };
      D.close ||= function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
    },
  });
  const { window } = dom; const { document } = window;
  const $ = (s) => document.querySelector(s);
  const text = (n) => ((typeof n === 'string' ? $(n) : n)?.textContent || '').replace(/\s+/g, ' ').trim();
  const p = {
    window, document, $, text,
    $$: (s) => [...document.querySelectorAll(s)],
    click(n) { const e = typeof n === 'string' ? $(n) : n; if (!e) throw new Error(`nothing to click: ${n}`); e.click(); },
    link: (within, words) => [...$(within).querySelectorAll('a, button')].find((a) => text(a) === words),
    type(s, v) { const e = $(s); e.value = v; e.dispatchEvent(new window.Event('input', { bubbles: true })); },
    async until(what, fn, ms = 3000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (fn()) { check(what, true); return; } await new Promise((r) => setTimeout(r, 10)); }
      check(`${what} (waited ${ms / 1000} s)`, false, text('main').slice(0, 300));
    },
    // Everything logged since the last call belongs to the step that just ran.
    quiet(step) {
      const bad = problems.splice(0);
      if ($('.planted')) bad.push('markup from outside data was rendered');
      check(`${step}: no errors, warnings or planted markup`, !bad.length, bad.slice(0, 4));
    },
  };
  try { await run(p); } catch (e) { check('the visit gets to its end', false, e?.message || String(e)); }
  if (problems.length) p.quiet('left over');
  same('every address it asked for is one the site is known to use', [...unknown], []);
  window.close();
}

/* ---------- visit 1: everything is up ---------- */

const ratings = {}; let refuse = false; const writes = []; const people = [];
const rater = {
  canWrite: () => true, titleStatus: (k) => ratings[k], personRating: (id) => ratings[id] || null,
  async setTitleStatus(key, word, name) { writes.push([key, word, name]); if (refuse) return { ok: false, reason: 'offline' }; ratings[key] = word; return { ok: true }; },
  async setPersonRating(id, name, word) { people.push([id, name, word]); ratings[id] = word; return { ok: true }; },
};

await visit('A visit with everything up', { rater, async run({ window, document, $, $$, text, click, link, type, until, quiet }) {
  const picks = () => $$('#tonight .hub-picks li').map((li) => `${text(li.querySelector('.fam-score'))} ${text(li.querySelector('a'))}`);
  const stremio = (within) => $$(`${within} a[href^="stremio:"]`).map((a) => a.getAttribute('href'));
  const lines = (heading) => { const h = $$('#tonight h3').find((x) => text(x) === heading); return h ? [...h.nextElementSibling.querySelectorAll('a')].map(text) : null; };
  const card = () => $('dialog.famcard');
  const pressed = () => $$('.famcard-rate-btn[aria-pressed="true"]').map(text);
  const titlePage = () => !$('#title-view').hidden && $('#home').hidden;

  await until('the home page finishes loading', () => picks().length && !/loading/i.test(text('main')));
  same('Tonight has the five best unseen titles, wherever they stream', picks(), EXPECTED.picks);
  same('and opens the ones with an IMDb id in Stremio', stremio('#tonight'), EXPECTED.stremio);
  same('Just out: today and 14 days back, newest first', lines('Just out'), EXPECTED.out);
  same('Coming up: soonest first, by the local date', lines('Coming up'), EXPECTED.coming);
  same('the freshness strip gives each age', text('#freshness'), EXPECTED.freshness);
  same('and marks only the old one', $$('#freshness .stale').map(text), ['Brain data 10 days ago']);
  same('live sites are links, planned ones are not', $$('#sites li').map((li) => !!li.querySelector('a')), [true, true, false, false]);
  same('the family bar marks this site', [$$('.family-bar > a').map(text), text('.family-bar [aria-current]')], [['Home', 'Brain', 'Planner'], 'Home']);
  quiet('home');

  type('#finder', 'glass harbour');
  same('the finder lists the closest name first, with where each one is', $$('#results li').map(text),
    ['Glass Harbour 2019 · filmOn:Brain Not seen yet', 'Glass Harbour Nights 2021 · showOn:Brain Not seen yet']);
  type('#finder', 'zoe');
  same('it finds an accented name', $$('#results a:not(.family-badge)').map(text), ['Zoë’s Lantern']);
  type('#finder', 'orchard');
  same('and prints markup in a name as text', $$('#results a:not(.family-badge)').map(text), [EXPECTED.browse[5].slice(3)]);
  type('#finder', 'no such film');
  check('and says so when nothing matches', /No title in the family matches/.test(text('#results')), text('#results'));
  check(`it counts ${EXPECTED.indexed} titles`, text('#finder-note').startsWith(`${EXPECTED.indexed} titles`), text('#finder-note'));
  quiet('finder');

  click($('#services input[value="Cplus"]'));
  check('a ticked service stays ticked', $('#services input[value="Cplus"]').checked && /Saved in this browser/.test(text('#services')), text('#services'));
  same('it is saved for the other sites, aliases included', JSON.parse(window.localStorage.getItem('family.myServices')), { names: ['Aflix', 'Cplus'], match: ['Aflix', 'Aflix with Ads', 'Cplus'] });
  click(link('#services', "Use the planner's list"));
  same('and the reset goes back', [$('#services input[value="Cplus"]').checked, window.localStorage.getItem('family.myServices')], [false, null]);
  quiet('services');

  const listed = () => $$('.hub-browse-list li').map((li) => `${text(li.querySelector('.fam-score'))} ${text(li.querySelector('a'))}`);
  const filter = (name, value) => { const s = $$('.hub-filters label').find((l) => text(l).startsWith(name)).querySelector('select'); s.value = value; s.dispatchEvent(new window.Event('change', { bubbles: true })); };
  click(link('#tonight', 'Browse all 9 unseen'));
  await until('"Browse all" opens the browse page', () => !$('#browse-view').hidden && $('#home').hidden && listed().length);
  same('with every unseen title, best first', listed(), EXPECTED.browse);
  same('and the same Stremio links', stremio('#browse-view'), EXPECTED.stremio);
  filter('Genre', 'Crime');
  same('a genre narrows it', listed(), EXPECTED.crime);
  filter('Length', '100');
  same('a length narrows it again', listed(), EXPECTED.shortCrime);
  same('and the count owns up to the title with no length', text('#browse-view [role="status"]'), EXPECTED.shortCrimeCount);
  same('the address keeps the filters', window.location.hash, '#browse&genre=Crime&length=100');
  window.location.hash = '#browse&kind=tv&genre=Adventure';
  await until('an address opens with its filters on, and leaves out the film that shares the genre', () => JSON.stringify(listed()) === '["83 Low Tide"]');
  click(link('.hub-browse-list', 'Low Tide'));
  await until('a title there opens its card', () => card().open && text('.famcard-name') === 'Low Tide');
  click('.famcard-close');
  quiet('browse');

  document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
  await until('"/" opens the Find box', () => $('.family-find-panel') && /two letters/.test(text('.family-find-results')));
  type('.family-find-panel input', 'glass');
  await until('it lists matches', () => $$('.family-find-results a').length === 2);
  $('.family-find-panel input').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await until('Enter opens the first one', titlePage);
  same('the tab carries its name', document.title, 'Glass Harbour · Screen family');
  same('its facts', $$('.hub-facts > div').map((d) => `${text(d.querySelector('dt'))}: ${text(d.querySelector('dd'))}`),
    ['Brain: 91 · Not seen yet', 'IMDb: 7.4', 'Runtime: 104 min', 'Your services: Aflix', 'Streams on: Aflix', 'Directed by: Ines Vale']);
  same('it opens in Stremio', stremio('#title-view'), EXPECTED.stremio.slice(0, 1));
  same('its links go to the same title elsewhere', $$('.hub-open a').map((a) => a.getAttribute('href')),
    ['/tv-and-movies-site/search.html#title=movie%3A900001', '/stream-planner/#title=movie%3A900001',
      'https://www.themoviedb.org/movie/900001/watch?locale=US', 'https://www.imdb.com/title/tt9900001/', 'https://www.themoviedb.org/movie/900001']);
  window.location.hash = '#title=tv:900001';
  await until('the show with the same number is a different page', () => text('.hub-title') === 'Glass Harbour Nights');
  check('and streams on none of your services', /Your servicesNot on any/.test(text('.hub-facts')), text('.hub-facts'));
  quiet('title pages');

  window.location.hash = '#title=movie:550';
  await until('a third title opens', () => text('.hub-title') === 'Fight Club');
  click(link('#title-view', 'Rate it · details'));
  await until('its card opens with the description from TMDb', () => card().open && /insomniac/.test(text('.famcard-desc')));
  same('and what the family knows', $$('.famcard-fact').map(text), ['You: Loved', 'IMDb 8.8', 'On Bmax']);
  click(link('.famcard-people', 'Brad Pitt'));
  await until('a name in it opens the person', () => text('.famcard-name') === 'Brad Pitt');
  same('with their titles counted', $$('.famcard-fact').map(text), ['3 in your brain · 1 seen · 1 loved']);
  same('and your best unseen ones, best first', [...$('.famcard-list').querySelectorAll('button')].map(text), ['The Quiet Ferry', EXPECTED.browse[5].slice(3)]);
  click(link('.famcard-rate-btns', 'Loved'));
  await until('a person can be rated', () => text('.famcard-rate-note') === 'Saved: Loved');
  same('under their own number', people, [[287, 'Brad Pitt', 'loved']]);
  click('.famcard-back');
  await until('Back returns to the film', () => text('.famcard-name') === 'Fight Club');
  click(link('.famcard-rate-btns', 'Liked'));
  await until('a rating is saved', () => text('.famcard-rate-note') === 'Saved: Liked');
  refuse = true;
  click(link('.famcard-rate-btns', 'Hated'));
  await until('a refused one says so', () => /^Not saved: offline/.test(text('.famcard-rate-note')));
  same('and the button goes back', pressed(), ['Liked']);
  same('each write names the right title', writes, [['movie:550', 'liked', 'Fight Club'], ['movie:550', 'hated', 'Fight Club']]);
  click(link('.famcard-links', 'Title page'));
  check('its link to the page underneath closes the card', !card().open);
  quiet('cards');

  window.history.go(-5);      // the browser's Back button, past three titles and two browse pages
  await until('home lists what was opened, newest first', () => !$('#home').hidden && text('#recent .hub-recent') === 'Fight Club 1999Glass Harbour Nights 2021Glass Harbour 2019');
  same('and the tab says home again', document.title, 'Screen family');
  click(link('#tonight', 'Low Tide'));
  await until('when TMDb fails the card says so and keeps the name', () => /Couldn't load the description from TMDb \(TMDb answered 500\)/.test(text('.famcard-error')) && text('.famcard-name') === 'Low Tide');
  same('an unrated title has no rating pressed', pressed(), []);
  refuse = false;
  click(link('.famcard-rate-btns', 'Loved'));
  await until('and it can still be rated', () => text('.famcard-rate-note') === 'Saved: Loved');
  click(link('.famcard-rate-btns', 'Clear'));
  await until('and cleared', () => writes.length === 4 && !pressed().length);
  same('as a show, not the film with its number', writes.slice(2), [['tv:900007', 'loved', 'Low Tide'], ['tv:900007', null, 'Low Tide']]);
  click('.famcard-close');
  type('#finder', 'orchard');
  click(link('#results', EXPECTED.browse[5].slice(3)));
  await until('a name with markup in it shows as text', () => /made-up plot <i/.test(text('.famcard-desc')));
  click('.famcard-close');
  click(link('#recent', 'Clear'));
  check('Clear empties the recent list', $('#recent').hidden && window.localStorage.getItem('family.recent') === null);
  quiet('back at home');
} });

/* ---------- visit 2: the brain and the planner are down ---------- */

await visit('A return visit, signed out, with the brain and planner down', {
  down: true, saved: { names: ['Aflix'], match: ['Aflix', 'Aflix with Ads'] }, rater: { canWrite: () => false },
  async run({ window, $, $$, text, click, link, type, until, quiet }) {
    await until('the page says the brain did not load', () => /Couldn't load the brain: .*404/.test(text('#tonight')));
    await until('and that the planner did not', () => /Couldn't load the planner's services: .*503/.test(text('#services')));
    same('the strip marks the three that are missing', $$('#freshness .stale').map(text), ["Brain nightly run didn't load", "Brain data didn't load", "Planner prices didn't load"]);
    type('#finder', 'quiet');
    same('the finder still works', $$('#results a:not(.family-badge)').map(text), ['The Quiet Ferry']);
    click(link('#results', 'The Quiet Ferry'));
    await until('its card opens without the brain', () => $('dialog.famcard').open && /Couldn't load the description/.test(text('.famcard-error')));
    check('and offers a sign-in in place of rating', $$('.famcard-rate-btn').every((b) => b.disabled) && /Sign in on the brain/.test(text('.famcard-rate-note')), text('.famcard-rate-note'));
    window.location.hash = '#title=movie:900003';
    await until('a title page has the name and the reason', () => text('.hub-title') === 'The Quiet Ferry' && /Couldn't load the brain/.test(text('#title-view')));
    check('the card closed on the way', !$('dialog.famcard').open);
    quiet('outage');
  },
});

console.log(`\n  ${passed} passed, ${failed} failed\n${failed ? 'VERIFY FAILED' : 'VERIFY PASSED'}`);
process.exit(failed ? 1 : 0);
