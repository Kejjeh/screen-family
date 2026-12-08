/* hub.js: the family's home page. Lists every site (from sites.json, so the
 * blurbs live in one place) and finds a title across the family through
 * links.json, with names from the brain's published data.json.
 */
(function () {
  "use strict";

  const BRAIN_DATA = "/tv-and-movies-site/data.json";
  const MAX_RESULTS = 12;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v; else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
    return el;
  }

  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  function renderSites(sites) {
    const list = document.getElementById("sites");
    for (const key of sites.order) {
      if (key === "hub") continue;
      const s = sites.sites[key];
      const live = s.status === "live";
      list.appendChild(h("li", { class: "fam-card hub-site" + (live ? "" : " planned") },
        h("h2", {}, live ? h("a", { href: s.home }, s.name) : s.name),
        h("p", {}, s.blurb),
        live ? null : h("span", { class: "hub-soon" }, "Planned")));
    }
  }

  function normalise(s) {
    return String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, "");
  }

  function setupFinder(titles, links) {
    const input = document.getElementById("finder");
    const results = document.getElementById("results");
    const note = document.getElementById("finder-note");
    const index = titles.map(t => ({ t, key: Family.titleKey(t.kind, t.tmdb_id), n: normalise(t.name) }))
      .filter(x => x.key && links.titles[x.key]);
    note.textContent = `${index.length} titles indexed.`;
    input.disabled = false;
    input.addEventListener("input", () => {
      const q = normalise(input.value).trim();
      results.replaceChildren();
      if (q.length < 2) return;
      const hits = index.filter(x => x.n.includes(q))
        .sort((a, b) => (a.n.startsWith(q) ? 0 : 1) - (b.n.startsWith(q) ? 0 : 1) || a.n.length - b.n.length)
        .slice(0, MAX_RESULTS);
      for (const x of hits) {
        const li = h("li", { class: "fam-card" },
          h("strong", {}, x.t.name), h("span", { class: "fam-dim" }, ` ${x.t.year || ""} · ${x.t.kind === "tv" ? "show" : "film"}`));
        const row = Family.renderBadgeRow(document, Family.badgesFor(links, x.key, "hub"));
        if (row) { row.firstChild.textContent = "On:"; li.appendChild(row); }
        results.appendChild(li);
      }
      if (!hits.length) results.appendChild(h("li", { class: "fam-dim" }, "No title in the family matches that."));
    });
  }

  async function load() {
    Family.mountFamilyBar(document, "hub");
    const note = document.getElementById("finder-note");
    try {
      renderSites(await getJson("sites.json"));
    } catch (e) {
      document.getElementById("sites").appendChild(h("li", { class: "fam-dim" }, `Couldn't load the site list: ${e.message}`));
    }
    const links = await Family.loadLinks();
    if (!links) { note.textContent = "The family index (links.json) didn't load, so the finder is off."; return; }
    try {
      const data = await getJson(BRAIN_DATA);
      if (!Array.isArray(data.titles) || !data.titles.length) throw new Error("no titles");
      setupFinder(data.titles, links);
    } catch (e) {
      note.textContent = `Couldn't load title names from the brain: ${e.message}.`;
    }
  }

  window.addEventListener("DOMContentLoaded", load);
})();
