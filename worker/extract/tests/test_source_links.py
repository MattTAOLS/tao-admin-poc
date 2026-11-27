"""Wave F: every source link is proved against the PDF (worker/extract/verify.py; brief v2 section 8, V-01 to V-03,
V-06 data).

Over the sample SetReps (the newest report of each of the 12 deals; EXTRACT_ALL=1 runs all 48):
- V-01  no source has verified false, and every `read` source has a box (a value with no box cannot be read back);
- V-02  no `read` value sits on a page outside its section;
- V-03  every `derived` source names inputs that exist in `sources`, and carries its primary input's page and box;
- nothing is left "not verifiable": every sample page has a text layer, so a null is a gap, not a scan;
- template constants carry no page; meta.source_links adds up and equals a recount of `sources`;
- the checks bite: a link moved onto the neighbouring cell, or onto another section's page, is caught;
- pass 2 and history.extend keep kind / derived_from / verified and the totals right.
There is no list of excused pointers. A value that cannot be verified fails here until it is fixed.

Without PDFs: the comparison and recompute units.
"""
import copy
import functools
import glob
import json
import os

import jsonschema
import pytest

from worker.extract import extract, merge_patch, verify
from worker.extract.history import extend
from worker.extract.mapper import load_template
from worker.extract.provenance import leaves
from worker.extract.text import read_pdf

from .conftest import MOVE_SAMPLES, ROOT, SAMPLES, needs_samples

SCHEMA = json.loads((ROOT / "contracts" / "extraction.schema.json").read_text(encoding="utf-8"))
UID = "44444444-4444-4444-8444-444444444444"
FPIL, MOVE = "fpil-2.0-settrep-v1", "move-trust-settrep-v1"
ALL = os.environ.get("EXTRACT_ALL") == "1"


def _newest_per_deal(paths: list[str]) -> list[str]:
    """One report per deal: file names differ only in the YYYYMM they carry, so the last of each name stem."""
    import re
    by: dict[str, str] = {}
    for p in sorted(paths):
        by[re.sub(r"20\d{4}", "", os.path.basename(p))] = p
    return sorted(by.values())


def _samples() -> list:
    fp = sorted(glob.glob(str(SAMPLES / "*.pdf")))
    mv = sorted(glob.glob(str(MOVE_SAMPLES / "*.pdf")))
    if not ALL:
        fp, mv = _newest_per_deal(fp), _newest_per_deal(mv)
    return [pytest.param(p, FPIL, id=os.path.basename(p)) for p in fp] + [pytest.param(p, MOVE, id=os.path.basename(p)) for p in mv]


SAMPLE_PARAMS = _samples()
pytestmark = needs_samples


@functools.lru_cache(maxsize=None)
def _extraction(pdf: str, template_id: str) -> dict:
    return extract(pdf, template_id, upload_id=UID)


def ex_of(pdf, template_id) -> dict:
    return _extraction(pdf, template_id)


def _show(sources: dict, ptrs: list) -> list:
    return [(p, sources[p].get("page"), sources[p].get("read_back"), sources[p].get("verify_note")) for p in ptrs[:15]]


# ---------------------------------------------------------------- over every sample
@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_v01_no_source_link_fails_read_back(pdf, template_id):
    so = ex_of(pdf, template_id)["sources"]
    failed = [p for p, s in so.items() if s.get("verified") is False]
    assert failed == [], (len(failed), _show(so, failed))


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_v01_every_read_value_has_a_box(pdf, template_id):
    so = ex_of(pdf, template_id)["sources"]
    no_box = [p for p, s in so.items() if s["kind"] == "read" and s.get("bbox") is None]
    assert no_box == [], (len(no_box), no_box[:15])


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_v02_no_read_value_outside_its_section(pdf, template_id):
    ex = ex_of(pdf, template_id)
    tpl = load_template(ex["meta"].get("layout") or template_id)
    allowed = verify.section_pages(tpl, read_pdf(pdf)[0])
    # the sections every layout prints were found (the servicer report has no contracts table of its own)
    assert {"tranche_balance", "period_history", "aging_history", "covenants"} <= set(allowed), sorted(allowed)
    outside = [(p, s["page"], sorted(allowed[p.split("/")[1]])) for p, s in ex["sources"].items()
               if s["kind"] == "read" and p.split("/")[1] in allowed and s["page"] not in allowed[p.split("/")[1]]]
    assert outside == [], (len(outside), outside[:15])


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_v03_every_derived_value_names_inputs_that_exist(pdf, template_id):
    so = ex_of(pdf, template_id)["sources"]
    derived = {p: s for p, s in so.items() if s["kind"] == "derived"}
    assert derived
    no_input = [p for p, s in derived.items() if not s.get("derived_from")]
    assert no_input == [], (len(no_input), no_input[:15])
    dangling = [(p, q) for p, s in derived.items() for q in s["derived_from"] if q not in so]
    assert dangling == [], dangling[:15]
    # a derived value's link is its primary input's cell
    off = [p for p, s in derived.items() if (s["page"], s.get("bbox")) != (so[s["derived_from"][0]]["page"], so[s["derived_from"][0]].get("bbox"))]
    assert off == [], off[:15]
    assert not [p for p, s in derived.items() if p in s["derived_from"]], "a value cannot be its own input"


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_nothing_is_left_not_verifiable(pdf, template_id):
    """Every sample page has a text layer, so `verified: null` on a read or derived value is a gap in the
    extraction (no box, an input that does not verify), not a scanned page."""
    ex = ex_of(pdf, template_id)
    assert ex["meta"]["pages_without_text"] == []
    so = ex["sources"]
    nulls = [p for p, s in so.items() if s["kind"] != "template" and s.get("verified") is None]
    assert nulls == [], (len(nulls), _show(so, nulls))


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_kinds_totals_and_schema(pdf, template_id):
    ex = ex_of(pdf, template_id)
    jsonschema.validate(ex, SCHEMA)
    so, t = ex["sources"], ex["meta"]["source_links"]
    assert {s.get("kind") for s in so.values()} <= {"read", "derived", "template"}
    for p, s in so.items():
        assert "verified" in s and "read_back" in s and "verify_note" in s, p
        if s["kind"] == "template":
            assert s["page"] is None and s["bbox"] is None and s["verified"] is None and s["raw_text"].startswith("template:"), p
        else:
            assert isinstance(s["page"], int) and s["page"] >= 1, p
        if s["verified"] is True:
            assert s["verify_note"] is None, p
        else:
            assert s["verify_note"], p
        if s["kind"] == "read" and s.get("bbox") is not None:
            assert s["read_back"], p          # what the box holds is recorded, whatever the verdict
    assert t == verify.summarize(so)
    assert t["checked"] == t["verified"] + t["failed"] + t["not_verifiable"]
    assert t["template"] == sum(1 for s in so.values() if s["kind"] == "template")
    assert t["checked"] + t["template"] == len(so)
    # every non-null deal leaf has a source; a source that is not a deal leaf is a cell kept as an input
    deal_leaves = dict(leaves(ex["deal"]))
    assert [p for p, v in deal_leaves.items() if v is not None and p not in so] == []
    extra = [p for p in so if p not in deal_leaves]
    assert all(p.startswith(verify.INPUTS) and so[p]["kind"] == "read" for p in extra), [p for p in extra if not p.startswith(verify.INPUTS)][:10]
    used = {q for s in so.values() for q in s.get("derived_from") or []}
    assert set(extra) <= used, "an input cell nobody derives from"


@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_v06_table_cells_carry_the_header_printed_above_them(pdf, template_id):
    """Data only (the comparison with the expected header comes in wave 2): the closing balance and the contract
    counts sit under a printed header, and the header is text, not a number from the table."""
    so = ex_of(pdf, template_id)["sources"]
    with_header = [p for p, s in so.items() if s.get("column_header")]
    assert len(with_header) > 50
    assert all(not verify._is_data(so[p]["column_header"].split()[0]) for p in with_header)
    for p in ("/contracts/closing", "/contracts/opening"):
        if so[p]["kind"] == "read":
            assert so[p].get("column_header"), p


# ---------------------------------------------------------------- the checks bite
MONEDA = str(SAMPLES / "Moneda-202608 -SETTREP.pdf")


def _reverify(ex: dict, pdf: str) -> dict:
    out = copy.deepcopy(ex)
    for s in out["sources"].values():
        for k in ("verified", "read_back", "verify_note", "column_header"):
            s.pop(k, None)
    tpl = load_template(out["meta"].get("layout") or out["meta"]["template_id"])
    verify.verify(out, pdf, tpl, values=None)
    return out


def test_a_link_on_the_neighbouring_cell_is_caught():
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    so = ex["sources"]
    assert so["/tranche_balance/closing"]["verified"] is True
    so["/tranche_balance/closing"]["bbox"] = list(so["/tranche_balance/opening"]["bbox"])     # the box of another column
    out = _reverify(ex, MONEDA)
    s = out["sources"]["/tranche_balance/closing"]
    assert s["verified"] is False
    assert s["read_back"] == out["sources"]["/tranche_balance/opening"]["read_back"] == "15,792,784.34"
    assert "15019971.52" in s["verify_note"]
    assert out["sources"]["/tranche_balance/opening"]["verified"] is True
    # what was derived from it is no longer verified, and the totals say so
    dependants = [p for p, x in out["sources"].items() if "/tranche_balance/closing" in (x.get("derived_from") or [])]
    assert dependants and all(out["sources"][p]["verified"] is None for p in dependants)
    assert out["meta"]["source_links"]["failed"] == 1
    assert out["meta"]["source_links"]["not_verifiable"] >= len(dependants)


def test_a_link_on_the_wrong_page_is_caught():
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    ex["sources"]["/tranche_balance/closing"]["page"] = 4          # the principal-balances page, same box
    s = _reverify(ex, MONEDA)["sources"]["/tranche_balance/closing"]
    assert s["verified"] is False and "page 4 is outside section tranche_balance" in s["verify_note"]


def test_a_changed_value_is_caught():
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    ex["deal"]["tranche_balance"]["closing"] += 1000.0             # the stored value no longer what the box prints
    out = _reverify(ex, MONEDA)
    assert out["sources"]["/tranche_balance/closing"]["verified"] is False
    assert out["sources"]["/tranche_balance/change_abs"]["verified"] is None


def test_a_derived_value_that_does_not_recompute_is_caught():
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    assert ex["sources"]["/tranche_balance/change_abs"]["derived_from"][:2] == ["/tranche_balance/closing", "/tranche_balance/opening"]
    ex["deal"]["tranche_balance"]["change_abs"] += 1000.0
    for s in ex["sources"].values():
        for k in ("verified", "read_back", "verify_note"):
            s.pop(k, None)
    verify.verify(ex, MONEDA, load_template(FPIL), ops={"/tranche_balance/change_abs": "a-b"})
    s = ex["sources"]["/tranche_balance/change_abs"]
    assert s["verified"] is False and "recomputed" in s["verify_note"]


def test_a_page_without_text_is_not_verifiable_never_true():
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    pages, _ = read_pdf(MONEDA)
    for pg in pages:
        if pg.number == 2:
            pg.chars, pg.lines = [], []                            # page 2 as a scan: no glyphs
    for s in ex["sources"].values():
        for k in ("verified", "read_back", "verify_note"):
            s.pop(k, None)
    verify.verify(ex, MONEDA, load_template(FPIL), pages=pages)
    s = ex["sources"]["/tranche_balance/closing"]
    assert s["verified"] is None and s["verify_note"] == "no text layer" and s["read_back"] is None
    assert ex["meta"]["source_links"]["not_verifiable"] > 0 and ex["meta"]["source_links"]["failed"] == 0


def test_an_extraction_from_before_wave_f_is_read_by_its_raw_text():
    """No `kind`: 'derived:' / 'template:' in raw_text tells (contract). verify() still checks its read values."""
    ex = copy.deepcopy(ex_of(MONEDA, FPIL))
    for s in ex["sources"].values():
        for k in ("kind", "derived_from", "verified", "read_back", "verify_note", "column_header"):
            s.pop(k, None)
    assert verify.summarize(ex["sources"])["checked"] == 0
    assert verify.source_kind({"raw_text": "derived: closing - opening"}) == "derived"
    assert verify.source_kind({"raw_text": "template: terminology.x"}) == "template"
    assert verify.source_kind({"raw_text": "15,019,971.52"}) == "read"


# ---------------------------------------------------------------- the tester cases, by name
def test_roll_forward_row_is_read_from_the_roll_forward_page_only():
    """T-04: the current roll-forward row linked to the Tranche Amounts pages. Its amounts are now derived from the
    tranche-amount leaves; every cell READ into the row is on the tranche-balance page."""
    for pdf, tid in ((MONEDA, FPIL), (str(MOVE_SAMPLES / "Finloc-202607-SETTREP.pdf"), MOVE)):
        ex = ex_of(pdf, tid)
        tpl = load_template(ex["meta"].get("layout") or tid)
        pages = verify.section_pages(tpl, read_pdf(pdf)[0])["period_history"]
        row = {p: s for p, s in ex["sources"].items() if p.startswith("/period_history/0/")}
        assert {s["page"] for s in row.values() if s["kind"] == "read"} <= pages
        for k in ("opening_amount", "closing_amount"):
            s = row[f"/period_history/0/{k}"]
            assert s["kind"] == "derived" and s["derived_from"] and s["verified"] is True, (pdf, k, s)
            assert s["bbox"] is not None


# ---------------------------------------------------------------- pass 2 and history
def test_pass_2_patch_and_merge_keep_the_links_checked():
    base = copy.deepcopy(ex_of(MONEDA, FPIL))
    patch = extract(MONEDA, FPIL, pages=[2, 12], upload_id=UID)
    ps = patch["sources"]
    assert ps and all("verified" in s and s.get("kind") for s in ps.values())
    assert patch["meta"]["source_links"] == verify.summarize(ps)
    assert all(q in ps for s in ps.values() for q in s.get("derived_from") or []), "a patch carries the inputs of what it carries"
    assert not [p for p, s in ps.items() if s.get("verified") is False]
    merged = merge_patch(base, patch)
    ms = merged["sources"]
    assert set(ms) == set(base["sources"])
    assert merged["meta"]["source_links"] == verify.summarize(ms) == base["meta"]["source_links"]
    assert all(q in ms for s in ms.values() for q in s.get("derived_from") or [])
    assert {p: (s["kind"], s.get("derived_from"), s["verified"]) for p, s in ms.items()} == \
           {p: (s["kind"], s.get("derived_from"), s["verified"]) for p, s in base["sources"].items()}
    jsonschema.validate(merged, SCHEMA)


def test_extend_moves_the_inputs_with_the_row():
    """history.extend puts the current roll-forward row after the published months: a derived value that names a
    leaf of that row must name it at its new place, and the totals are recounted without the carried rows."""
    older, newer = sorted(glob.glob(str(SAMPLES / "Moneda-2026*.pdf")))[-2:]
    prior = extend(None, ex_of(older, FPIL))["deal"]
    out = extend(prior, ex_of(newer, FPIL))
    so = out["sources"]
    assert "/period_history/1/closing_balance" in so and not [p for p in so if p.startswith("/period_history/0/")]
    assert all(q in so for s in so.values() for q in s.get("derived_from") or []), \
        [(p, q) for p, s in so.items() for q in s.get("derived_from") or [] if q not in so][:10]
    assert out["meta"]["source_links"] == verify.summarize(so)
    assert out["meta"]["source_links"]["failed"] == 0
    jsonschema.validate(out, SCHEMA)
