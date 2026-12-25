"""Build docs/links.json, the screen family's title index.

Reads each live member's published data and writes one entry per title that
at least one member knows, keyed "kind:tmdbId", with a short label per site:

    {"version": 1, "generated_at": "...",
     "titles": {"movie:550": {"brain": "You loved it", "planner": "On Netflix"}}}

Sources (paths or https URLs):
  --brain    the brain site's data.json (titles with kind, tmdb_id, seen, status,
             providers)
  --planner  stream-planner's prices.json (the services in its scope); the
             planner's label is which of those services streams an unseen title,
             read from the brain's providers
  --slice    SITE=SRC, repeatable: a member's own family-slice.json,
             {"version": 1, "site": SITE, "titles": {key: label}}

Also writes docs/names.json, the names behind those keys for the family's
Find box (about 70 KB compressed, so no site has to load the brain's whole data.json
to search): {"version": 1, "titles": [["movie:550", "Fight Club", 1999]]}.

Fails loud (exit 1, nothing written) when any source is missing, empty or
malformed, when the brain lists a title twice, or when no unseen title
streams on any planner service: a partial index never passes as a complete
one. Writes only when the titles changed, so a nightly run with nothing new
makes no commit.

    python scripts/build_links.py --brain URL --planner URL [--slice prices=URL]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "links.json"
NAMES_OUT = ROOT / "docs" / "names.json"
SITES = ROOT / "docs" / "sites.json"
VERSION = 1
KEY_RE = re.compile(r"^(movie|tv):[1-9][0-9]{0,9}$")
MAX_LABEL = 24

BRAIN_LABELS = {
    "loved": "You loved it",
    "liked": "You liked it",
    "ok": "Seen",
    "started": "Started",
    "disliked": "You disliked it",
    "hated": "You hated it",
}
UNSEEN_LABEL = "Not seen yet"


class SourceError(Exception):
    """A member's source is missing, empty or malformed."""


def read_json(src: str):
    try:
        if src.startswith("https://") or src.startswith("http://"):
            req = urllib.request.Request(src, headers={"User-Agent": "screen-family-build-links"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        return json.loads(Path(src).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise SourceError(f"could not read {src}: {e}") from e


def key_of(t: dict) -> str:
    key = f"{t.get('kind')}:{t.get('tmdb_id')}"
    if not KEY_RE.match(key):
        raise SourceError(f"bad title key {key!r}")
    return key


def brain_titles(data) -> list[dict]:
    titles = data.get("titles") if isinstance(data, dict) else None
    if not isinstance(titles, list) or not titles:
        raise SourceError("brain data.json has no titles")
    seen_keys = set()
    for t in titles:
        if not isinstance(t, dict):
            raise SourceError("brain data.json has a title that isn't an object")
        key = key_of(t)
        if key in seen_keys:
            raise SourceError(f"{key}: listed twice in the brain's data.json")
        seen_keys.add(key)
    return titles


def brain_slice(titles: list[dict]) -> dict[str, str]:
    out = {}
    for t in titles:
        key = key_of(t)
        if t.get("seen"):
            status = t.get("status")
            if status not in BRAIN_LABELS:
                raise SourceError(f"{key}: seen with unknown status {status!r}")
            out[key] = BRAIN_LABELS[status]
        else:
            out[key] = UNSEEN_LABEL
    return out


def planner_services(prices) -> list[tuple[str, set[str]]]:
    """(name, every name the brain's providers may use for it), in prices.json order."""
    services = prices.get("services") if isinstance(prices, dict) else None
    if not isinstance(services, list) or not services:
        raise SourceError("planner prices.json lists no services")
    out = []
    for s in services:
        name = s.get("name") if isinstance(s, dict) else None
        if not isinstance(name, str) or not name:
            raise SourceError("planner prices.json has a service without a name")
        aliases = s.get("aliases") or []
        if not isinstance(aliases, list) or not all(isinstance(a, str) and a for a in aliases):
            raise SourceError(f"planner prices.json: {name} has bad aliases")
        out.append((name, {name, *aliases}))
    return out


def providers_of(t: dict) -> list[str]:
    """The services a title streams on; [] when the brain lists none."""
    providers = t.get("providers")
    if providers is None:
        return []
    if not isinstance(providers, list) or not all(isinstance(p, str) and p for p in providers):
        raise SourceError(f"{key_of(t)}: providers is not a list of service names")
    return providers


def planner_label(providers: list[str], scope: list[tuple[str, set[str]]]) -> str | None:
    have = set(providers)
    on = [name for name, names in scope if names & have]
    if not on:
        return None
    return f"On {on[0]}" + (f" +{len(on) - 1}" if len(on) > 1 else "")


def planner_slice(titles: list[dict], scope: list[tuple[str, set[str]]]) -> dict[str, str]:
    out = {}
    for t in titles:
        if t.get("seen"):
            continue
        label = planner_label(providers_of(t), scope)
        if label:
            out[key_of(t)] = label
    return out


def member_slice(site: str, data) -> dict[str, str]:
    if not isinstance(data, dict) or data.get("version") != VERSION or data.get("site") != site:
        raise SourceError(f"{site}: slice is not a version-{VERSION} slice for {site!r}")
    titles = data.get("titles")
    if not isinstance(titles, dict) or not titles:
        raise SourceError(f"{site}: slice has no titles")
    for key, label in titles.items():
        if not KEY_RE.match(key):
            raise SourceError(f"{site}: bad title key {key!r}")
        if not isinstance(label, str) or not label:
            raise SourceError(f"{site}: {key} has no label")
    return dict(titles)


def merge(slices: dict[str, dict[str, str]], order: list[str]) -> dict[str, dict[str, str]]:
    titles: dict[str, dict[str, str]] = {}
    for site in order:
        for key, label in slices.get(site, {}).items():
            if len(label) > MAX_LABEL:
                raise SourceError(f"{site}: label for {key} is over {MAX_LABEL} characters: {label!r}")
            titles.setdefault(key, {})[site] = label
    return {k: titles[k] for k in sorted(titles)}


def names_of(titles: list[dict]) -> list[list]:
    """[[key, name, year], ...] sorted by key; every title must have a name."""
    out = []
    for t in titles:
        key = key_of(t)
        name = t.get("name")
        if not isinstance(name, str) or not name.strip():
            raise SourceError(f"{key}: brain title has no name")
        year = t.get("year")
        out.append([key, name.strip(), year if isinstance(year, int) else None])
    out.sort(key=lambda r: r[0])
    return out


def build(brain_src: str, planner_src: str, slice_srcs: dict[str, str]) -> dict:
    sites = json.loads(SITES.read_text(encoding="utf-8"))
    order = sites["order"]
    for site in slice_srcs:
        if site not in sites["sites"] or site in ("hub", "brain", "planner"):
            raise SourceError(f"--slice {site}: not a member that publishes its own slice")
    titles = brain_titles(read_json(brain_src))
    scope = planner_services(read_json(planner_src))
    slices = {"brain": brain_slice(titles), "planner": planner_slice(titles, scope)}
    for site, src in slice_srcs.items():
        slices[site] = member_slice(site, read_json(src))
    index = {"version": VERSION, "titles": merge(slices, order), "names": names_of(titles)}
    # No planner label at all means the two sites' service names no longer
    # meet (a renamed field or service), not that nothing streams anywhere.
    if not slices["planner"] and not all(t.get("seen") for t in titles):
        raise SourceError("no unseen brain title streams on any planner service: "
                          "the brain's providers or the planner's service names changed")
    return index


def write_if_changed(index: dict, out: Path = OUT) -> bool:
    if out.exists():
        try:
            old = json.loads(out.read_text(encoding="utf-8"))
            if old.get("version") == index["version"] and old.get("titles") == index["titles"]:
                return False
        except ValueError:
            pass
    doc = {"version": index["version"],
           "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
           "titles": index["titles"]}
    out.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    return True


def write_names_if_changed(names: list[list], out: Path = NAMES_OUT) -> bool:
    if not names:
        raise SourceError("no names to write")
    if out.exists():
        try:
            if json.loads(out.read_text(encoding="utf-8")).get("titles") == names:
                return False
        except ValueError:
            pass
    doc = {"version": VERSION, "titles": names}
    out.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    return True


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--brain", required=True)
    ap.add_argument("--planner", required=True)
    ap.add_argument("--slice", action="append", default=[], metavar="SITE=SRC")
    args = ap.parse_args(argv)
    slice_srcs = {}
    for s in args.slice:
        site, eq, src = s.partition("=")
        if not eq or not site or not src:
            print(f"--slice wants SITE=SRC, got {s!r}", file=sys.stderr)
            return 2
        slice_srcs[site] = src
    try:
        index = build(args.brain, args.planner, slice_srcs)
    except SourceError as e:
        print(f"build_links: {e}. Nothing written.", file=sys.stderr)
        return 1
    changed = write_if_changed(index)
    names_changed = write_names_if_changed(index["names"])
    counts = {}
    for entry in index["titles"].values():
        for site in entry:
            counts[site] = counts.get(site, 0) + 1
    print(f"links.json: {len(index['titles'])} titles {counts}; {'written' if changed else 'unchanged'}; "
          f"names.json: {len(index['names'])} names, {'written' if names_changed else 'unchanged'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
