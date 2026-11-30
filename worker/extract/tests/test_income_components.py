"""Wave F, tester decision 2: the income columns of the tranche balance table are written as printed.

deal.tranche_balance and the current deal.period_history row gain interest_collections, prepayment_penalties and
other_interest (contracts/extraction.schema.json), each only where the layout prints the column. `interest` and
every other field that existed before stay exactly what they were.

Over the sample SetReps (the newest report of each of the 12 deals, so every layout and variant; EXTRACT_ALL=1
runs all 48):
- each new field is the cell under the right printed column header (the header verify.py reads above the box),
  it reads back from the PDF, and it sits on the tranche balance page;
- a column the layout does not print leaves no key (not 0, not null);
- `interest` is the sum of the components the layout's formula counts, and names them as its inputs;
- the multi-currency layout carries the fields per currency under activity_by_currency, and the row fields are
  CAD + USD x spot rate, as `interest` is;
- every deal leaf that existed before this change is identical: fixtures/pre_income_leaf_hashes.json holds, per
  sample file, the SHA-256 of the deal's leaves as extracted at commit 224049b (before the change). The hash
  covers pointer and value of every leaf except the new keys; no report figure is stored in the fixture.

Without PDFs: the hash helper leaves the new keys out and nothing else.
"""
import glob
import hashlib
import json
import os
import pathlib
import re

import jsonschema
import pytest

from worker.extract.history import extend
from worker.extract.provenance import INCOME_COMPONENTS, leaves

from .conftest import SAMPLES, needs_samples
from .test_source_links import FPIL, SAMPLE_PARAMS, SCHEMA, ex_of

NEW_KEYS = tuple(k for k, _ in INCOME_COMPONENTS)
HASH_FILE = pathlib.Path(__file__).parent / "fixtures" / "pre_income_leaf_hashes.json"
HASHES = json.loads(HASH_FILE.read_text(encoding="utf-8")) if HASH_FILE.exists() else {}
TB, PH = "/tranche_balance", "/period_history"

# what each layout prints and what its `interest` counts: template_id -> (printed components, components summed
# into interest). The guarantor layout takes the second from the effective-yield formula printed on the page.
EXPECT = {
    "fpil-2.0-settrep-v1": (("interest_collections", "prepayment_penalties"), ("interest_collections",)),
    "move-trust-servicer-report-v1": (("interest_collections", "prepayment_penalties"), ("interest_collections",)),
    "move-trust-settrep-standard-v1": (("interest_collections", "prepayment_penalties"),
                                       ("interest_collections", "prepayment_penalties")),
    "move-trust-settrep-multicurrency-v1": (NEW_KEYS, ("interest_collections", "prepayment_penalties")),
    "move-trust-settrep-guarantor-v1": (NEW_KEYS, None),
}
HEADER = {      # the column header printed above the cell, upper-cased, spaces collapsed
    "interest_collections": re.compile(r"^(?!.*OTHER INTEREST).*INTEREST.*COLLECTIONS"),
    "prepayment_penalties": re.compile(r"PREPAYMENT.*(PENALTIES|EXCESS)"),
    # the header reader does not always catch the "Other" printed on the line above "Interest"
    "other_interest": re.compile(r"OTHER.*INTEREST|^(?!.*COLLECTIONS).*INTEREST"),
}


def pre_existing_leaves(deal: dict) -> list:
    """Pointer and value of every deal leaf except the wave F income keys."""
    return sorted((p, v) for p, v in leaves(deal) if p.rsplit("/", 1)[-1] not in NEW_KEYS)


def leaf_hash(deal: dict) -> dict:
    rows = pre_existing_leaves(deal)
    blob = json.dumps(rows, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    return {"leaves": len(rows), "sha256": hashlib.sha256(blob.encode("ascii")).hexdigest()}


def _layout(ex: dict) -> str:
    return ex["meta"].get("layout") or ex["meta"]["template_id"]


def _current(deal: dict) -> int:
    """Index of the current period's period_history row."""
    rows = deal["period_history"]
    return next(i for i, r in enumerate(rows) if r.get("collection_period") == deal["collection_period"])


def _cells(sources: dict, ptr: str) -> list:
    """The read cells a source rests on (itself when it is a read)."""
    src = sources[ptr]
    if src["kind"] == "read":
        return [(ptr, src)]
    out = []
    for q in src.get("derived_from") or []:
        out += _cells(sources, q)
    return out


def _hdr(src: dict) -> str:
    return re.sub(r"\s+", " ", (src.get("column_header") or "").upper())


def test_hash_helper_ignores_only_the_new_keys():
    deal = {"tranche_balance": {"interest": 5.0, "interest_collections": 3.0, "prepayment_penalties": 2.0,
                                "activity_by_currency": {"CAD": {"interest": 5.0, "other_interest": 0.0}}},
            "period_history": [{"interest": 5.0, "other_interest": None}]}
    assert pre_existing_leaves(deal) == [("/period_history/0/interest", 5.0),
                                         ("/tranche_balance/activity_by_currency/CAD/interest", 5.0),
                                         ("/tranche_balance/interest", 5.0)]
    changed = json.loads(json.dumps(deal))
    changed["tranche_balance"]["interest"] = 5.01
    assert leaf_hash(changed) != leaf_hash(deal)
    changed = json.loads(json.dumps(deal))
    changed["tranche_balance"]["prepayment_penalties"] = 99.0
    assert leaf_hash(changed) == leaf_hash(deal)


@needs_samples
@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_every_pre_existing_deal_leaf_is_unchanged(pdf, template_id):
    name = os.path.basename(pdf)
    assert name in HASHES, f"no pre-change hash for {name}"
    assert leaf_hash(ex_of(pdf, template_id)["deal"]) == HASHES[name]


@needs_samples
@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_income_columns_as_printed(pdf, template_id):
    ex = ex_of(pdf, template_id)
    deal, so, tid = ex["deal"], ex["sources"], _layout(ex)
    printed, counted = EXPECT[tid]
    tb = deal["tranche_balance"]
    ph_i = _current(deal)
    row = deal["period_history"][ph_i]
    php = f"{PH}/{ph_i}"
    page = deal["source_pages"]["tranche_balance"]

    # only the columns the layout prints; nothing on rows carried from earlier reports
    assert {k for k in NEW_KEYS if k in tb} == set(printed)
    assert {k for k in NEW_KEYS if k in row} == set(printed)
    for i, r in enumerate(deal["period_history"]):
        if i != ph_i:
            assert not [k for k in NEW_KEYS if k in r], (i, r.get("period"))

    for key in printed:
        v = tb[key]
        assert isinstance(v, (int, float)) and not isinstance(v, bool), (key, v)
        assert row[key] == v
        for ptr in (f"{TB}/{key}", f"{php}/{key}"):
            assert so[ptr]["verified"] is True, (ptr, so[ptr])
        cells = _cells(so, f"{TB}/{key}")
        named = [(p, s) for p, s in cells if HEADER[key].search(_hdr(s))]
        assert named, (key, [(p, s.get("column_header")) for p, s in cells])
        if tid != "move-trust-settrep-multicurrency-v1":
            src = so[f"{TB}/{key}"]
            # a read of one cell on the tranche balance page, under its own header, holding the value
            assert src["kind"] == "read" and src["page"] == page and src["bbox"] is not None, src
            assert HEADER[key].search(_hdr(src)), (key, src.get("column_header"))
            assert cells == [(f"{TB}/{key}", src)]
            # the row's leaf is that cell again (a read on the same box, or a copy of the leaf)
            rs = so[f"{php}/{key}"]
            assert (rs["page"], rs["bbox"]) == (src["page"], src["bbox"])
        else:
            # every cell it rests on that is not the spot rate is under the column's header
            others = [(p, s.get("column_header")) for p, s in cells if not HEADER[key].search(_hdr(s))]
            assert len({p for p, _ in others}) <= 1, others

    # interest: the sum of the components the layout counts, and derived from them where it is computed
    isrc = so[f"{TB}/interest"]
    if counted is None:      # guarantor: the formula printed on the page says which
        named = isrc["derived_from"]
        counted = tuple(k for k in NEW_KEYS if f"{TB}/{k}" in named)
        assert counted in (("interest_collections", "prepayment_penalties"), NEW_KEYS), named
    assert tb["interest"] == pytest.approx(sum(tb[k] for k in counted), abs=0.005)
    assert row["interest"] == tb["interest"]
    if len(counted) == 1:
        assert isrc["kind"] == "read" and tb["interest"] == tb[counted[0]]
        assert (isrc["page"], isrc["bbox"]) == (so[f"{TB}/{counted[0]}"]["page"], so[f"{TB}/{counted[0]}"]["bbox"])
    else:
        assert isrc["kind"] == "derived" and isrc["verified"] is True
        assert isrc["derived_from"] == [f"{TB}/{k}" for k in counted]


@needs_samples
@pytest.mark.parametrize("pdf, template_id", SAMPLE_PARAMS)
def test_multicurrency_income_per_currency(pdf, template_id):
    ex = ex_of(pdf, template_id)
    if _layout(ex) != "move-trust-settrep-multicurrency-v1":
        pytest.skip("single-currency layout")
    deal, so = ex["deal"], ex["sources"]
    for blk, pre in ((deal["tranche_balance"], TB), (deal["period_history"][_current(deal)], f"{PH}/{_current(deal)}")):
        act = blk["activity_by_currency"]
        spot = act["spot_rate"]
        for key in NEW_KEYS:
            cad, usd, eq = act["CAD"][key], act["USD"][key], act["USD_cad_equivalent"][key]
            assert eq == pytest.approx(usd * spot, abs=1e-6)
            assert blk[key] == pytest.approx(cad + usd * spot, abs=1e-6)
            for cur in ("CAD", "USD", "USD_cad_equivalent"):
                assert so[f"{pre}/activity_by_currency/{cur}/{key}"]["verified"] is True
        for cur in ("CAD", "USD", "USD_cad_equivalent"):
            a = act[cur]
            assert a["interest"] == pytest.approx(a["interest_collections"] + a["prepayment_penalties"], abs=0.005)
    for cur in ("CAD", "USD", "USD_cad_equivalent"):
        base = f"{TB}/activity_by_currency/{cur}"
        assert so[f"{base}/interest"]["derived_from"] == [f"{base}/interest_collections", f"{base}/prepayment_penalties"]


@needs_samples
def test_carried_history_rows_do_not_gain_the_fields():
    """history.extend: the row of an earlier publication (made before these fields existed) stays as it was; the
    new current row carries the fields and their sources at its new place."""
    older, newer = sorted(glob.glob(str(SAMPLES / "Moneda-2026*.pdf")))[-2:]
    prior = json.loads(json.dumps(ex_of(older, FPIL)["deal"]))
    for blk in [prior["tranche_balance"]] + prior["period_history"]:
        for k in NEW_KEYS:
            blk.pop(k, None)
    out = extend(prior, ex_of(newer, FPIL))
    rows, so = out["deal"]["period_history"], out["sources"]
    assert len(rows) == 2 and rows[0] == prior["period_history"][0]
    assert not [k for k in NEW_KEYS if k in rows[0]]
    for k in EXPECT[FPIL][0]:
        assert rows[1][k] == out["deal"]["tranche_balance"][k]
        assert f"{PH}/1/{k}" in so and f"{PH}/0/{k}" not in so
    assert all(q in so for s in so.values() for q in s.get("derived_from") or [])
    jsonschema.validate(out, SCHEMA)
