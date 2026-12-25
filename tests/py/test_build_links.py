import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import build_links as bl  # noqa: E402

BRAIN = {"titles": [
    {"tmdb_id": 550, "name": "T550", "kind": "movie", "seen": True, "status": "loved", "providers": ["Netflix"]},
    {"tmdb_id": 1396, "name": "T1396", "kind": "tv", "seen": False, "status": "ok", "providers": ["Netflix", "AMC+", "Hulu"]},
    {"tmdb_id": 7, "name": "T7", "kind": "movie", "seen": False, "status": "ok", "providers": ["Mubi"]},
    {"tmdb_id": 8, "name": "T8", "kind": "movie", "seen": False, "status": "ok"},
    {"tmdb_id": 9, "name": "T9", "kind": "movie", "seen": False, "status": "ok", "providers": ["Peacock Premium+"]},
]}
PRICES = {"version": 1, "services": [{"name": "Hulu"}, {"name": "Netflix"}, {"name": "Peacock", "aliases": ["Peacock Premium+"]}]}


def write(tmp_path, name, obj):
    p = tmp_path / name
    p.write_text(json.dumps(obj) if not isinstance(obj, str) else obj)
    return str(p)


def test_build_merges_brain_and_planner(tmp_path):
    idx = bl.build(write(tmp_path, "d.json", BRAIN), write(tmp_path, "p.json", PRICES), {})
    t = idx["titles"]
    assert t["movie:550"] == {"brain": "You loved it"}          # seen: no planner badge
    assert t["tv:1396"] == {"brain": "Not seen yet", "planner": "On Hulu +1"}  # prices order, AMC+ out of scope
    assert t["movie:7"] == {"brain": "Not seen yet"}
    assert t["movie:9"] == {"brain": "Not seen yet", "planner": "On Peacock"}  # via alias
    assert list(t) == sorted(t)


def test_member_slice(tmp_path):
    sl = {"version": 1, "site": "prices", "titles": {"movie:550": "$4.99 to rent"}}
    idx = bl.build(write(tmp_path, "d.json", BRAIN), write(tmp_path, "p.json", PRICES),
                   {"prices": write(tmp_path, "s.json", sl)})
    assert idx["titles"]["movie:550"] == {"brain": "You loved it", "prices": "$4.99 to rent"}


@pytest.mark.parametrize("brain,prices,err", [
    ({"titles": []}, PRICES, "no titles"),
    ({}, PRICES, "no titles"),
    (BRAIN, {"services": []}, "no services"),
    (BRAIN, {"services": [{"name": ""}]}, "without a name"),
    (BRAIN, {"services": [{"name": "X", "aliases": "Y"}]}, "bad aliases"),
    ({"titles": [{"tmdb_id": "x", "kind": "movie"}]}, PRICES, "bad title key"),
    ({"titles": [{"tmdb_id": 1, "kind": "movie", "seen": True, "status": "meh"}]}, PRICES, "unknown status"),
])
def test_fails_loud_on_bad_sources(tmp_path, brain, prices, err):
    with pytest.raises(bl.SourceError, match=err):
        bl.build(write(tmp_path, "d.json", brain), write(tmp_path, "p.json", prices), {})


UNSEEN = {"tmdb_id": 1, "name": "T1", "kind": "movie", "seen": False, "status": "ok"}


@pytest.mark.parametrize("providers", ["Netflix", {"flatrate": ["Netflix"]}, [{"name": "Netflix"}], [""], 5, ""])
def test_malformed_providers_fail_loud(tmp_path, providers):
    brain = {"titles": BRAIN["titles"] + [{**UNSEEN, "providers": providers}]}
    with pytest.raises(bl.SourceError, match="movie:1: providers is not a list"):
        bl.build(write(tmp_path, "d.json", brain), write(tmp_path, "p.json", PRICES), {})


def test_missing_null_or_empty_providers_are_fine(tmp_path):
    extra = [UNSEEN, {**UNSEEN, "tmdb_id": 2, "providers": None}, {**UNSEEN, "tmdb_id": 3, "providers": []}]
    idx = bl.build(write(tmp_path, "d.json", {"titles": BRAIN["titles"] + extra}), write(tmp_path, "p.json", PRICES), {})
    for key in ("movie:1", "movie:2", "movie:3"):
        assert idx["titles"][key] == {"brain": "Not seen yet"}


def test_no_planner_match_at_all_fails_loud(tmp_path):
    renamed = {"titles": [{**UNSEEN, "streams_on": ["Netflix"]}]}
    with pytest.raises(bl.SourceError, match="no unseen brain title streams on any planner service"):
        bl.build(write(tmp_path, "d.json", renamed), write(tmp_path, "p.json", PRICES), {})
    # Everything seen is a real answer: seen titles never get a planner label.
    all_seen = {"titles": [{**UNSEEN, "seen": True}]}
    idx = bl.build(write(tmp_path, "d.json", all_seen), write(tmp_path, "p.json", PRICES), {})
    assert idx["titles"] == {"movie:1": {"brain": "Seen"}}


def test_a_title_listed_twice_fails_loud(tmp_path):
    twice = {"titles": BRAIN["titles"] + [{**BRAIN["titles"][1], "seen": True}]}
    with pytest.raises(bl.SourceError, match="tv:1396: listed twice"):
        bl.build(write(tmp_path, "d.json", twice), write(tmp_path, "p.json", PRICES), {})
    with pytest.raises(bl.SourceError, match="isn't an object"):
        bl.build(write(tmp_path, "d.json", {"titles": ["movie:550"]}), write(tmp_path, "p.json", PRICES), {})


def test_missing_or_garbled_source(tmp_path):
    with pytest.raises(bl.SourceError, match="could not read"):
        bl.build(str(tmp_path / "nope.json"), write(tmp_path, "p.json", PRICES), {})
    with pytest.raises(bl.SourceError, match="could not read"):
        bl.build(write(tmp_path, "d.json", "{not json"), write(tmp_path, "p.json", PRICES), {})


@pytest.mark.parametrize("site,sl,err", [
    ("prices", {"version": 1, "site": "bigscreen", "titles": {"movie:1": "x"}}, "not a version-1 slice"),
    ("prices", {"version": 1, "site": "prices", "titles": {}}, "no titles"),
    ("prices", {"version": 1, "site": "prices", "titles": {"550": "x"}}, "bad title key"),
    ("prices", {"version": 1, "site": "prices", "titles": {"movie:1": ""}}, "no label"),
    ("prices", {"version": 1, "site": "prices", "titles": {"movie:1": "x" * 30}}, "over 24"),
    ("brain", {"version": 1, "site": "brain", "titles": {"movie:1": "x"}}, "not a member"),
    ("nope", {"version": 1, "site": "nope", "titles": {"movie:1": "x"}}, "not a member"),
])
def test_bad_slices(tmp_path, site, sl, err):
    with pytest.raises(bl.SourceError, match=err):
        bl.build(write(tmp_path, "d.json", BRAIN), write(tmp_path, "p.json", PRICES),
                 {site: write(tmp_path, "s.json", sl)})


def test_main_writes_nothing_on_failure(tmp_path, monkeypatch, capsys):
    out = tmp_path / "links.json"
    monkeypatch.setattr(bl, "OUT", out)
    rc = bl.main(["--brain", str(tmp_path / "missing.json"), "--planner", write(tmp_path, "p.json", PRICES)])
    assert rc == 1 and not out.exists()
    assert "Nothing written" in capsys.readouterr().err


def test_write_only_when_titles_change(tmp_path):
    out = tmp_path / "links.json"
    idx = {"version": 1, "titles": {"movie:1": {"brain": "Seen"}}}
    assert bl.write_if_changed(idx, out) is True
    first = out.read_text()
    assert bl.write_if_changed(idx, out) is False
    assert out.read_text() == first
    assert bl.write_if_changed({"version": 1, "titles": {"movie:1": {"brain": "You loved it"}}}, out) is True


def test_names_index(tmp_path):
    brain = {"titles": [
        {"tmdb_id": 550, "kind": "movie", "name": "Fight Club", "year": 1999, "seen": True, "status": "loved"},
        {"tmdb_id": 1396, "kind": "tv", "name": " Breaking Bad ", "seen": False, "status": "ok", "providers": ["Hulu"]},
    ]}
    idx = bl.build(write(tmp_path, "d.json", brain), write(tmp_path, "p.json", PRICES), {})
    assert idx["names"] == [["movie:550", "Fight Club", 1999], ["tv:1396", "Breaking Bad", None]]
    out = tmp_path / "names.json"
    assert bl.write_names_if_changed(idx["names"], out) is True
    assert json.loads(out.read_text()) == {"version": 1, "titles": idx["names"]}
    assert bl.write_names_if_changed(idx["names"], out) is False


def test_names_fail_loud(tmp_path):
    brain = {"titles": [{"tmdb_id": 550, "kind": "movie", "name": "", "seen": False, "status": "ok"}]}
    with pytest.raises(bl.SourceError, match="no name"):
        bl.build(write(tmp_path, "d.json", brain), write(tmp_path, "p.json", PRICES), {})
    with pytest.raises(bl.SourceError):
        bl.write_names_if_changed([], tmp_path / "n.json")
