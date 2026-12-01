"""Provenance: every leaf written into `deal` gets a `sources` entry keyed by its JSON pointer
(contracts/extraction.schema.json, Source).

kind read      a value read from a cell: the page, the bbox pdfplumber gave for the cell, the text as printed.
kind derived   a value computed from read values (change_abs, utilization, covenant status, ...). It names its
               inputs in `derived_from` (JSON pointers, the primary input first: the cell a reviewer would check
               for this value) and carries the primary input's page and bbox, so its link lands on a real cell.
               raw_text starts with "derived:" and names the formula.
kind template  a constant from the extraction template: no page, raw_text starts with "template:".

Inputs. A derived value's inputs are the F objects it was computed from. `finalize()` turns each into a pointer:
the deal leaf that F was read into, or, for a cell that is read only as an input and is not a deal field (the NBV
adjustment column, a covenant test's line), a source under /_inputs/p<page>/<n>. Those entries are `read` sources
like any other (page, bbox, raw_text) and are read back by verify.py; they have no value in `deal`
(Recorder.cell_values holds it for the check).

Copies. The same cell is often written into two deal sections (the tranche-amount total into /tranche_amount and
into the current /period_history row). Where a section's pages are known (`finalize(allowed)`), a read value
sitting on a page outside its own section, whose cell is also read into the section that page belongs to, becomes
`derived` from that leaf (op "copy"): the link still lands on the cell, and the row no longer claims to have been
read from another section's page.
"""
from __future__ import annotations

from typing import Any, Iterable, Optional

from .mapper import F

INPUTS = "/_inputs"
# covenant leaves whose reviewer-checkable cell is the measured value; every other covenant leaf (threshold, kind,
# description, note, ...) is checked against the test's own line on the quantitative-tests page
COVENANT_VALUE_KEYS = ("current_value", "status", "utilization_pct", "trend", "worst_vintage")
# wave F: the income columns of the tranche balance table, written as printed beside `interest` on
# /tranche_balance and on the current /period_history row: (deal key, template column name). A key is written only
# where the layout prints the column; `interest` itself stays what each template has always stored.
INCOME_COMPONENTS = (("interest_collections", "interest"), ("prepayment_penalties", "penalties"),
                     ("other_interest", "other_interest"))


def _esc(part: str) -> str:
    return str(part).replace("~", "~0").replace("/", "~1")


def pointer(*parts) -> str:
    return "/" + "/".join(_esc(p) for p in parts)


def _is_line(f: F) -> bool:
    """A test's line or title as printed (no numeric value), as opposed to a measured cell."""
    return f.value is None or isinstance(f.value, str)


def covenant_inputs(key: str, inputs: Iterable[Optional[F]]) -> list[F]:
    """Inputs of one covenant leaf with its primary input first. Engines list a covenant's inputs as
    [value cell(s)..., test line]; the test line is an F with no numeric value (the line or title as printed)."""
    ins = [i for i in inputs if i is not None]
    if key in COVENANT_VALUE_KEYS:
        return ins
    return [i for i in ins if _is_line(i)] + [i for i in ins if not _is_line(i)]


def covenant_lines(covs: Iterable[tuple[dict, dict]]) -> list[F]:
    """The test line of every covenant: the inputs of covenant_summary and worst_status (the first covenant's
    line is the primary input)."""
    out = []
    for _, srcs in covs:
        line = next((i for i in srcs.get("_inputs", []) if i is not None and _is_line(i)), None)
        if line is None:
            line = next((i for i in srcs.get("_inputs", []) if i is not None), None)
        if line is not None:
            out.append(line)
    return out


def _box(f: F):
    return None if f.bbox is None else tuple(round(float(x), 2) for x in f.bbox)


class Recorder:
    def __init__(self, pass_no: int = 1):
        self.deal: dict = {}
        self.sources: dict = {}
        self.pass_no = pass_no
        # pointer -> every page its value was read or derived from. `sources` names one page (the primary
        # input's); pass 2 needs them all: a leaf goes into the patch only when each input page was re-read.
        self.inputs: dict[str, set] = {}
        self.ops: dict[str, str] = {}            # derived pointer -> arithmetic verify.py can recompute
        self.cell_values: dict[str, Any] = {}    # /_inputs pointer -> the value read from that cell
        self._read: dict[str, F] = {}            # read pointer -> its F
        self._pending: dict[str, list] = {}      # derived pointer -> its inputs (F, or a pointer string)
        self._alias: dict[int, str] = {}         # id of a noted F -> the derived leaf it was written as
        self._keep: list = []                    # noted Fs, kept alive so their ids stay theirs
        self._measured: set = set()              # read pointers that may be a copy of a cell printed elsewhere

    # ---- writing
    def _set(self, ptr: str, value: Any):
        parts = [p.replace("~1", "/").replace("~0", "~") for p in ptr.strip("/").split("/")]
        cur: Any = self.deal
        for i, p in enumerate(parts):
            last = i == len(parts) - 1
            nxt_is_index = (not last) and parts[i + 1].isdigit()
            if isinstance(cur, list):
                k = int(p)
                while len(cur) <= k:
                    cur.append(None)
                if last:
                    cur[k] = value
                else:
                    if cur[k] is None:
                        cur[k] = [] if nxt_is_index else {}
                    cur = cur[k]
            else:
                if last:
                    cur[p] = value
                else:
                    if cur.get(p) is None:
                        cur[p] = [] if nxt_is_index else {}
                    cur = cur[p]

    def _forget(self, ptr: str):
        for d in (self.sources, self.inputs, self.ops, self._read, self._pending):
            d.pop(ptr, None)
        self._measured.discard(ptr)

    def read(self, ptr: str, f: Optional[F], measured: bool = False):
        """A value read from the report (None -> null, with no source).
        measured: the leaf takes its value from wherever the report prints it (a covenant's current value is a
        cell of the performance tables, not of the tests page). When that cell is outside the leaf's own section
        it is recorded as derived from the cell (op "copy"), not as a read of this section."""
        self._forget(ptr)
        if f is None:
            self._set(ptr, None)
            return
        if f.note:
            # not what the box prints: concluded from it (mapper.F.note)
            self.derived(ptr, f.value, f.note, f.inputs or [F(None, f.page, f.raw, f.bbox, f.confidence)], op=f.op)
            self._alias.setdefault(id(f), ptr)
            self._keep.append(f)
            return
        self._set(ptr, f.value)
        if f.value is not None or f.raw:
            self.sources[ptr] = {"page": f.page, "bbox": f.bbox, "raw_text": str(f.raw),
                                 "confidence": f.confidence, "pass": self.pass_no, "kind": "read"}
            self.inputs[ptr] = {f.page}
            self._read[ptr] = f
            if measured:
                self._measured.add(ptr)

    def derived(self, ptr: str, value: Any, formula: str, inputs: Iterable[Any] = (), op: str | None = None):
        """A value computed from `inputs` (F objects, or pointers of leaves already written), the primary input
        first. `op` names arithmetic verify.py can redo from the inputs' values, in order: "copy", "sum", "a-b",
        "(a-b)/b", "a/b"."""
        self._forget(ptr)
        self._set(ptr, value)
        ins = [i for i in inputs if i is not None]
        fs = [i for i in ins if isinstance(i, F)]
        first = ins[0] if ins else None
        if isinstance(first, str):
            base = self.sources.get(first) or {}
            page, bbox = base.get("page") or 1, base.get("bbox")
        else:
            page, bbox = (first.page, first.bbox) if first is not None else (1, None)
        shown = ", ".join(str(i.raw) for i in fs[:6])
        self.sources[ptr] = {"page": page, "bbox": bbox,
                             "raw_text": f"derived: {formula}" + (f" from [{shown}]" if shown else ""),
                             "confidence": min([i.confidence for i in fs], default=1.0), "pass": self.pass_no,
                             "kind": "derived", "derived_from": []}
        pages = {i.page for i in fs}
        for i in ins:
            if isinstance(i, str):
                pages |= self.inputs.get(i, set())
        self.inputs[ptr] = pages or {page}
        self._pending[ptr] = ins
        if op:
            self.ops[ptr] = op

    def derived_many(self, ptrs: list[str], value: Any, formula: str, inputs: Iterable[Any] = (),
                     op: str | None = None):
        """One computed value written to several deal paths: the first is computed from `inputs` (`op` as in
        `derived`), the others are that leaf again (derived from it, op "copy")."""
        if not ptrs:
            return
        self.derived(ptrs[0], value, formula, inputs, op=op)
        for p in ptrs[1:]:
            self.derived(p, value, f"{formula} (the value at {ptrs[0]})", [ptrs[0]], op="copy")

    def const(self, ptr: str, value: Any, why: str):
        self._forget(ptr)
        self._set(ptr, value)
        if not isinstance(value, (dict, list)):
            self.sources[ptr] = {"page": None, "bbox": None, "raw_text": f"template: {why}", "confidence": 1.0,
                                 "pass": self.pass_no, "kind": "template"}
            # no page was read for a constant; pass 2 carries it when page 1 (the cover) is re-read, as before
            self.inputs[ptr] = {1}

    def empty(self, ptr: str, kind: str = "list"):
        """An empty container the dashboard expects (e.g. top10_obligors for a template without that table)."""
        self._set(ptr, [] if kind == "list" else {})

    # ---- after the build
    def finalize(self, allowed: dict[str, set] | None = None):
        """Resolve every derived value's inputs to pointers (module docstring) and turn out-of-section copies
        into derived values. `allowed`: deal section token -> pages that section may be read from
        (verify.section_pages). Call once, after the engine's build."""
        by_id: dict[int, str] = {}
        by_cell: dict[tuple, str] = {}
        by_box: dict[tuple, str] = {}

        def index(ptr: str, f: F):
            by_id.setdefault(id(f), ptr)
            if f.bbox is not None:
                by_cell.setdefault((f.page, _box(f), repr(f.value)), ptr)
                by_box.setdefault((f.page, _box(f)), ptr)

        def token(ptr: str) -> str:
            return ptr.split("/")[1]

        def in_section(ptr: str) -> bool:
            f = self._read.get(ptr)
            return bool(allowed) and f is not None and token(ptr) in allowed and f.page in allowed[token(ptr)]

        # the home of a cell is the first pointer it was read into inside its own section; then any pointer
        for want_home in (True, False):
            for ptr, f in self._read.items():
                if not want_home or in_section(ptr):
                    index(ptr, f)

        counters: dict[int, int] = {}

        def cell_pointer(f: F) -> str:
            """A source for a cell that is no deal leaf: /_inputs/p<page>/<n>."""
            n = counters[f.page] = counters.get(f.page, 0) + 1
            ptr = f"{INPUTS}/p{f.page}/{n}"
            self.sources[ptr] = {"page": f.page, "bbox": f.bbox, "raw_text": str(f.raw), "confidence": f.confidence,
                                 "pass": self.pass_no, "kind": "read"}
            self.inputs[ptr] = {f.page}
            self.cell_values[ptr] = f.value
            index(ptr, f)
            return ptr

        def input_pointer(f: F) -> str:
            hit = self._alias.get(id(f)) or by_id.get(id(f))
            if hit is None and f.bbox is not None:
                hit = by_cell.get((f.page, _box(f), repr(f.value)))
                if hit is None and f.value is None:
                    hit = by_box.get((f.page, _box(f)))
            return hit if hit is not None else cell_pointer(f)

        # copies: a read value on a page outside its section. Its cell has a home in the right section: derived
        # from that leaf. A `measured` leaf with no such home: derived from the cell itself.
        if allowed:
            outside = [ptr for ptr, f in self._read.items() if token(ptr) in allowed and f.page not in allowed[token(ptr)]]
            for ptr in outside:
                f = self._read[ptr]
                home = by_id.get(id(f))
                if home is None or home == ptr or not in_section(home):
                    home = by_cell.get((f.page, _box(f), repr(f.value))) if f.bbox is not None else None
                if home is None or home == ptr or not in_section(home):
                    if ptr not in self._measured:
                        continue
                    same = [q for q, g in self._read.items() if q not in outside and (g is f or (
                        f.bbox is not None and (g.page, _box(g), repr(g.value)) == (f.page, _box(f), repr(f.value))))]
                    home = same[0] if same else cell_pointer(f)
                src = self.sources[ptr]
                src["kind"], src["derived_from"] = "derived", [home]
                self.ops[ptr] = "copy"

        for ptr, ins in self._pending.items():
            src = self.sources.get(ptr)
            if src is None:
                continue
            out: list[str] = []
            for i in ins:
                q = i if isinstance(i, str) else input_pointer(i)
                if q != ptr and q not in out and q in self.sources:
                    out.append(q)
            src["derived_from"] = out
        self._pending = {}


def leaves(obj: Any, prefix: str = "") -> Iterable[tuple[str, Any]]:
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from leaves(v, f"{prefix}/{_esc(k)}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from leaves(v, f"{prefix}/{i}")
    else:
        yield prefix, obj
