"""Build docs/links.json, the screen family's title index.

Reads each live member's published data and writes one entry per title that
at least one member knows, keyed "kind:tmdbId", with a short label per site:

    {"version": 1, "generated_at": "...", "checked_at": "...",
     "titles": {"movie:550": {"brain": "You loved it"}}}

Sources (paths or https URLs):
  --brain    the brain site's data.json (titles with kind, tmdb_id, seen, status)
  --planner  accepted and never read: the nightly workflow still passes it. The
             index carries no streaming labels since 2026-12-29
  --slice    SITE=SRC, repeatable: a member's own family-slice.json,
             {"version": 1, "site": SITE, "titles": {key: label}}

Also writes docs/names.json, the names behind those keys for the family's
Find box (about 70 KB compressed, so no site has to load the brain's whole data.json
to search): {"version": 1, "titles": [["movie:550", "Fight Club", 1999]]}.

Fails loud (exit 1, nothing written) when any source is missing, empty or
malformed, or when the brain lists a title twice: a partial index never
passes as a complete one. `generated_at` is when the titles last changed and
`checked_at` the last good build, so an index that nobody checks any more
says how old it is. A failed build leaves both as they were.

    python scripts/build_links.py --brain URL [--slice prices=URL]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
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


def build(brain_src: str, slice_srcs: dict[str, str]) -> dict:
    sites = json.loads(SITES.read_text(encoding="utf-8"))
    order = sites["order"]
    for site in slice_srcs:
        if site not in sites["sites"] or site in ("hub", "brain", "planner"):
            raise SourceError(f"--slice {site}: not a member that publishes its own slice")
    titles = brain_titles(read_json(brain_src))
    slices = {"brain": brain_slice(titles)}
    for site, src in slice_srcs.items():
        slices[site] = member_slice(site, read_json(src))
    return {"version": VERSION, "titles": merge(slices, order), "names": names_of(titles)}


def write_index(index: dict, out: Path, now: datetime | None = None) -> bool:
    """Writes the index with the time of this check; True when its titles changed."""
    checked = (now or datetime.now(timezone.utc)).replace(microsecond=0).isoformat()
    generated = None
    if out.exists():
        try:
            old = json.loads(out.read_text(encoding="utf-8"))
            if old.get("version") == index["version"] and old.get("titles") == index["titles"]:
                generated = old.get("generated_at")
        except (ValueError, AttributeError):
            pass
    doc = {"version": index["version"], "generated_at": generated or checked,
           "checked_at": checked, "titles": index["titles"]}
    out.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    return not generated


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
    ap.add_argument("--planner", help="accepted and never read")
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
        index = build(args.brain, slice_srcs)
    except SourceError as e:
        print(f"build_links: {e}. Nothing written.", file=sys.stderr)
        return 1
    # Both files are written beside the real ones and swapped in together, so a
    # write that fails halfway leaves the old pair.
    pairs = [(p, p.with_suffix(".tmp")) for p in (OUT, NAMES_OUT)]
    try:
        for real, tmp in pairs:
            if real.exists():
                shutil.copyfile(real, tmp)
        changed = write_index(index, pairs[0][1])
        names_changed = write_names_if_changed(index["names"], pairs[1][1])
        for real, tmp in pairs:
            os.replace(tmp, real)
    finally:
        for _, tmp in pairs:
            tmp.unlink(missing_ok=True)
    counts = {}
    for entry in index["titles"].values():
        for site in entry:
            counts[site] = counts.get(site, 0) + 1
    print(f"links.json: {len(index['titles'])} titles {counts}; {'written' if changed else 'unchanged, checked'}; "
          f"names.json: {len(index['names'])} names, {'written' if names_changed else 'unchanged'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
