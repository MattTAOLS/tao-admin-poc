"""verify.py and Recorder provenance without PDFs: how a read-back is compared, how a derived value is settled,
how the totals are counted, how the Recorder names inputs."""
from worker.extract import verify
from worker.extract.mapper import F
from worker.extract.provenance import Recorder, covenant_inputs
from worker.extract.text import Line, Page, Token


def test_compare_numbers_as_the_parser_reads_them():
    ok = lambda v, read: verify.compare(v, "", read)[0]
    assert ok(15019971.52, "15,019,971.52") and ok(15019971.52, "1 5,019,971.52")      # phantom space inside a number
    assert ok(0.0179, "1.79%") and ok(0.0, "-") and ok(-4147.57, "- 4,147.57") and ok(-4147.57, "(4,147.57)")
    assert ok(12, "12") and ok(7.57, "7.57")
    assert not ok(15019971.52, "15,792,784.34") and not ok(0.0179, "1.97%") and not ok(12, "Total")
    assert not ok(15019971.52, "Total 15,019,971.52 15,019,971.52")                     # a whole line is not the cell
    assert verify.compare(15019971.52, "", "")[1] == "nothing printed inside the box"
    assert verify.compare(None, "n.a.", "n.a.")[0]


def test_compare_text_word_by_word_in_order():
    ok = lambda v, read: verify.compare(v, "", read)[0]
    assert ok("August 20, 2026", "Settlement Date August 20, 2026 for Collection Period July 2026")
    assert ok("Dec-22 ‒ Nov-23", "Dec-22 ‒ Nov-23") and not ok("Dec-22 ‒ Nov-23", "Dec-22")
    assert ok("NO", "MLA 7.1 (a) Has the Delinquency Ratio exceeded 3.50%? NO")
    assert not ok("July 2026", "2026 July")


def _page(n, rows):
    """A page from rows of (text, x0, top): one glyph run per token, 6pt tall, 5pt per character."""
    chars, lines = [], []
    for row in rows:
        toks = []
        for text, x0, top in row:
            for i, ch in enumerate(text):
                chars.append({"text": ch, "x0": x0 + 5 * i, "x1": x0 + 5 * i + 5, "top": top, "bottom": top + 6, "size": 6})
            toks.append(Token(text, x0, x0 + 5 * len(text), top, top + 6))
        lines.append(Line(toks))
    return Page(number=n, lines=lines, chars=chars)


TPL = {"sections": {"tranche_balance": {"heading": "^SUMMARY OF TRANCHE BALANCE$"}, "tranche_amounts": {"heading": "^SUMMARY OF TRANCHE AMOUNTS$", "search_pages_after_heading": 1}}}
PAGES = [_page(2, [[("SUMMARY", 10, 10), ("OF", 50, 10), ("TRANCHE", 65, 10), ("BALANCE", 105, 10)],
                   [("Opening", 100, 30), ("Closing", 200, 30)],
                   [("1,000.00", 100, 50), ("900.00", 205, 50)]]),
         _page(3, [[("SUMMARY", 10, 10), ("OF", 50, 10), ("TRANCHE", 65, 10), ("AMOUNTS", 105, 10)], [("950.00", 100, 50)]]),
         _page(4, [[("(continued)", 10, 10)], [("5.00", 100, 50)]])]


def _box(text, x0, top):
    return [x0, top, x0 + 5 * len(text), top + 6]


def test_section_pages_are_the_heading_pages_plus_the_allowance():
    got = verify.section_pages(TPL, PAGES)
    assert got["tranche_balance"] == {2} and got["period_history"] == {2} and got["tranche_amount"] == {3, 4}
    assert "covenants" not in got       # its section was not found: nothing to hold a value to


def test_recorder_names_inputs_copies_and_templates_and_verify_settles_them():
    rec = Recorder()
    o, c = F(1000.0, 2, "1,000.00", _box("1,000.00", 100, 50)), F(900.0, 2, "900.00", _box("900.00", 205, 50))
    amt, fee = F(950.0, 3, "950.00", _box("950.00", 100, 50)), F(5.0, 4, "5.00", _box("5.00", 100, 50))
    rec.read("/tranche_balance/opening", o)
    rec.read("/tranche_balance/closing", c)
    rec.derived("/tranche_balance/change_abs", -100.0, "closing - opening", [c, o], op="a-b")
    rec.read("/tranche_amount/closing", amt)
    rec.read("/period_history/0/closing_amount", amt)                 # the same cell, written into the roll-forward row
    rec.read("/period_history/0/closing_balance", c)
    rec.derived("/period_history/0/charge_off", 5.0, "adjustment column", [fee], op="copy")   # a cell that is no deal leaf
    rec.const("/watch_buffer_pct", 0.1, "derived.watch_buffer_pct")
    rec.finalize(verify.section_pages(TPL, PAGES))
    so = rec.sources
    assert so["/tranche_balance/change_abs"]["derived_from"] == ["/tranche_balance/closing", "/tranche_balance/opening"]
    assert (so["/tranche_balance/change_abs"]["page"], so["/tranche_balance/change_abs"]["bbox"]) == (2, c.bbox)
    assert so["/period_history/0/closing_balance"]["kind"] == "read"                 # page 2 is its own section's page
    copy_ = so["/period_history/0/closing_amount"]
    assert copy_["kind"] == "derived" and copy_["derived_from"] == ["/tranche_amount/closing"] and copy_["page"] == 3 and copy_["bbox"] == amt.bbox
    cell = so["/period_history/0/charge_off"]["derived_from"]
    assert cell == ["/_inputs/p4/1"] and so[cell[0]]["kind"] == "read" and rec.cell_values[cell[0]] == 5.0
    assert so["/watch_buffer_pct"] == {"page": None, "bbox": None, "raw_text": "template: derived.watch_buffer_pct", "confidence": 1.0, "pass": 1, "kind": "template"}

    ex = {"meta": {}, "deal": rec.deal, "sources": so}
    totals = verify.verify(ex, "unused.pdf", TPL, pages=PAGES, values=rec.cell_values, ops=rec.ops)
    assert totals == {"checked": 8, "verified": 8, "failed": 0, "not_verifiable": 0, "template": 1}      # 7 leaves and the input cell
    assert so["/tranche_balance/closing"]["read_back"] == "900.00" and so["/tranche_balance/closing"]["column_header"] == "Closing"
    assert so["/watch_buffer_pct"]["verified"] is None

    # one wrong box: that link fails, what is derived from it is not verifiable, a wrong recompute fails on its own
    so["/tranche_balance/closing"]["bbox"] = o.bbox
    rec.deal["period_history"][0]["charge_off"] = 6.0
    totals = verify.verify(ex, "unused.pdf", TPL, pages=PAGES, values=rec.cell_values, ops=rec.ops)
    assert so["/tranche_balance/closing"]["verified"] is False and so["/tranche_balance/closing"]["read_back"] == "1,000.00"
    assert so["/tranche_balance/change_abs"]["verified"] is None and "/tranche_balance/closing failed read-back" in so["/tranche_balance/change_abs"]["verify_note"]
    assert so["/period_history/0/charge_off"]["verified"] is False and "recomputed 5.0" in so["/period_history/0/charge_off"]["verify_note"]
    assert totals == {"checked": 8, "verified": 5, "failed": 2, "not_verifiable": 1, "template": 1}


def test_a_read_value_outside_its_section_with_no_home_fails():
    rec = Recorder()
    rec.read("/period_history/0/closing_balance", F(950.0, 3, "950.00", _box("950.00", 100, 50)))    # read from the amounts page
    rec.read("/tranche_balance/opening", F(1000.0, 2, "1,000.00", None))                               # no box
    rec.finalize(verify.section_pages(TPL, PAGES))
    ex = {"meta": {}, "deal": rec.deal, "sources": rec.sources}
    verify.verify(ex, "unused.pdf", TPL, pages=PAGES)
    s = rec.sources["/period_history/0/closing_balance"]
    assert s["kind"] == "read" and s["verified"] is False and s["verify_note"] == "page 3 is outside section period_history (pages 2)"
    s = rec.sources["/tranche_balance/opening"]
    assert s["verified"] is None and s["verify_note"] == "no box recorded for this value"
    assert ex["meta"]["source_links"] == {"checked": 2, "verified": 0, "failed": 1, "not_verifiable": 1, "template": 0}


def test_a_measured_leaf_outside_its_section_is_a_copy_of_the_cell():
    tpl = {"sections": {**TPL["sections"], "quantitative_tests": {"heading": "^SUMMARY OF TRANCHE AMOUNTS$"}}}
    rec = Recorder()
    ratio = F(900.0, 2, "900.00", _box("900.00", 205, 50))
    rec.read("/covenants/0/current_value", ratio, measured=True)
    rec.finalize(verify.section_pages(tpl, PAGES))
    s = rec.sources["/covenants/0/current_value"]
    assert s["kind"] == "derived" and s["derived_from"] == ["/_inputs/p2/1"] and s["page"] == 2 and s["bbox"] == ratio.bbox


def test_covenant_inputs_put_the_test_line_first_for_what_the_line_states():
    value, line = F(0.0179, 12, "1.79%", [1, 2, 3, 4]), F(None, 14, "SLFA 9.1(e) ... NO", [5, 6, 7, 8])
    assert covenant_inputs("status", [value, line]) == [value, line]
    assert covenant_inputs("threshold", [value, line]) == [line, value]
    assert covenant_inputs("description", [value, None, line]) == [line, value]


def test_summarize_counts_an_old_extraction_as_unchecked():
    old = {"/a": {"page": 2, "raw_text": "1"}, "/b": {"page": 2, "raw_text": "derived: x"}, "/c": {"page": 1, "raw_text": "template: y"}}
    assert verify.summarize(old) == {"checked": 0, "verified": 0, "failed": 0, "not_verifiable": 0, "template": 1}
