import json
import sys
from datetime import datetime, timezone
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


def write(tmp_path, name, obj):
    p = tmp_path / name
    p.write_text(json.dumps(obj) if not isinstance(obj, str) else obj)
    return str(p)


def test_build_labels_every_title_from_the_brain_alone(tmp_path):
    idx = bl.build(write(tmp_path, "d.json", BRAIN), {})
    t = idx["titles"]
    assert t["movie:550"] == {"brain": "You loved it"}
    for key in ("tv:1396", "movie:7", "movie:8", "movie:9"):      # with or without providers
        assert t[key] == {"brain": "Not seen yet"}
    assert list(t) == sorted(t)


def test_member_slice(tmp_path):
    sl = {"version": 1, "site": "prices", "titles": {"movie:550": "$4.99 to rent"}}
    idx = bl.build(write(tmp_path, "d.json", BRAIN),
                   {"prices": write(tmp_path, "s.json", sl)})
    assert idx["titles"]["movie:550"] == {"brain": "You loved it", "prices": "$4.99 to rent"}


@pytest.mark.parametrize("brain,err", [
    ({"titles": []}, "no titles"),
    ({}, "no titles"),
    ({"titles": [{"tmdb_id": "x", "kind": "movie"}]}, "bad title key"),
    ({"titles": [{"tmdb_id": 1, "kind": "movie", "seen": True, "status": "meh"}]}, "unknown status"),
])
def test_fails_loud_on_bad_sources(tmp_path, brain, err):
    with pytest.raises(bl.SourceError, match=err):
        bl.build(write(tmp_path, "d.json", brain), {})


def test_a_title_listed_twice_fails_loud(tmp_path):
    twice = {"titles": BRAIN["titles"] + [{**BRAIN["titles"][1], "seen": True}]}
    with pytest.raises(bl.SourceError, match="tv:1396: listed twice"):
        bl.build(write(tmp_path, "d.json", twice), {})
    with pytest.raises(bl.SourceError, match="isn't an object"):
        bl.build(write(tmp_path, "d.json", {"titles": ["movie:550"]}), {})


def test_missing_or_garbled_source(tmp_path):
    with pytest.raises(bl.SourceError, match="could not read"):
        bl.build(str(tmp_path / "nope.json"), {})
    with pytest.raises(bl.SourceError, match="could not read"):
        bl.build(write(tmp_path, "d.json", "{not json"), {})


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
        bl.build(write(tmp_path, "d.json", BRAIN),
                 {site: write(tmp_path, "s.json", sl)})


DAY1, DAY2 = datetime(2026, 12, 29, 12, 0, 5, 7, timezone.utc), datetime(2026, 12, 31, 12, tzinfo=timezone.utc)


def test_a_good_check_moves_checked_at_and_only_new_titles_move_generated_at(tmp_path):
    out = tmp_path / "links.json"
    same, new = ({"version": 1, "titles": {"movie:1": {"brain": b}}} for b in ("Seen", "You loved it"))
    times = lambda: [json.loads(out.read_text())[k] for k in ("generated_at", "checked_at")]
    assert bl.write_index(same, out, DAY1) is True
    assert times() == ["2026-12-29T12:00:05+00:00"] * 2
    assert bl.write_index(same, out, DAY2) is False
    assert times() == ["2026-12-29T12:00:05+00:00", "2026-12-31T12:00:00+00:00"]
    assert json.loads(out.read_text())["titles"] == same["titles"]
    assert bl.write_index(new, out, DAY2) is True
    assert times() == ["2026-12-31T12:00:00+00:00"] * 2


@pytest.mark.parametrize("old", ["{not json", "[]", '{"version": 1, "titles": {"movie:1": {"brain": "Seen"}}}'])
def test_an_unusable_old_index_is_replaced(tmp_path, old):
    out = tmp_path / "links.json"
    out.write_text(old)
    assert bl.write_index({"version": 1, "titles": {"movie:1": {"brain": "Seen"}}}, out, DAY1) is True
    assert json.loads(out.read_text())["generated_at"] == "2026-12-29T12:00:05+00:00"


@pytest.fixture
def docs(tmp_path, monkeypatch):
    monkeypatch.setattr(bl, "OUT", tmp_path / "links.json")
    monkeypatch.setattr(bl, "NAMES_OUT", tmp_path / "names.json")
    return tmp_path


@pytest.mark.parametrize("planner", [[], ["--planner", "https://planner.invalid/prices.json"], ["--planner", "garbled.json"]])
def test_the_build_never_needs_or_reads_the_planner(docs, monkeypatch, planner):
    read = []
    real = bl.read_json
    monkeypatch.setattr(bl, "read_json", lambda src: read.append(src) or real(src))
    brain = write(docs, "d.json", BRAIN)
    assert bl.main(["--brain", brain, *planner]) == 0
    assert read == [brain]
    index = json.loads((docs / "links.json").read_text())
    assert not any("planner" in entry for entry in index["titles"].values())
    assert index["checked_at"] and (docs / "names.json").exists()


def test_a_failed_build_leaves_the_files_and_the_check_time_alone(docs, capsys):
    assert bl.main(["--brain", write(docs, "d.json", BRAIN)]) == 0
    before = [(docs / n).read_bytes() for n in ("links.json", "names.json")]
    for bad in ("missing.json", write(docs, "empty.json", {"titles": []})):
        assert bl.main(["--brain", str(docs / bad)]) == 1
        assert "Nothing written" in capsys.readouterr().err
    assert [(docs / n).read_bytes() for n in ("links.json", "names.json")] == before


@pytest.mark.parametrize("breaks", ["write_index", "write_names_if_changed"])
def test_a_write_that_fails_leaves_the_old_pair(docs, monkeypatch, breaks):
    """Codex review of PR 26: names.json was new and links.json old when the second write failed."""
    assert bl.main(["--brain", write(docs, "d.json", BRAIN)]) == 0
    before = {p.name: p.read_bytes() for p in docs.iterdir()}
    real = getattr(bl, breaks)

    def half(*a):
        real(*a)
        raise OSError("disk full")
    monkeypatch.setattr(bl, breaks, half)
    new = {"titles": BRAIN["titles"] + [{"tmdb_id": 10, "name": "T10", "kind": "movie", "seen": False, "status": "ok"}]}
    with pytest.raises(OSError):
        bl.main(["--brain", write(docs, "d.json", new)])
    after = {p.name: p.read_bytes() for p in docs.iterdir()}
    assert after.keys() == before.keys()
    assert all(after[n] == before[n] for n in ("links.json", "names.json"))


def test_names_index(tmp_path):
    brain = {"titles": [
        {"tmdb_id": 550, "kind": "movie", "name": "Fight Club", "year": 1999, "seen": True, "status": "loved"},
        {"tmdb_id": 1396, "kind": "tv", "name": " Breaking Bad ", "seen": False, "status": "ok", "providers": ["Hulu"]},
    ]}
    idx = bl.build(write(tmp_path, "d.json", brain), {})
    assert idx["names"] == [["movie:550", "Fight Club", 1999], ["tv:1396", "Breaking Bad", None]]
    out = tmp_path / "names.json"
    assert bl.write_names_if_changed(idx["names"], out) is True
    assert json.loads(out.read_text()) == {"version": 1, "titles": idx["names"]}
    assert bl.write_names_if_changed(idx["names"], out) is False


def test_names_fail_loud(tmp_path):
    brain = {"titles": [{"tmdb_id": 550, "kind": "movie", "name": "", "seen": False, "status": "ok"}]}
    with pytest.raises(bl.SourceError, match="no name"):
        bl.build(write(tmp_path, "d.json", brain), {})
    with pytest.raises(bl.SourceError):
        bl.write_names_if_changed([], tmp_path / "n.json")
