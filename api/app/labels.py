"""Per-deal labels (wave F, tester decision 1): the names of the rows and columns of a deal's tables.

The catalogue is contracts/labels.json (keys, group, default, per-layout names, max_length); the API only reads it.
The name shown for a key = the deal's own label (table deal_label, migration 017), else the catalogue's name for the
deal's layout, else the catalogue default. A label changes a name on screen and nothing else: no rule reads it.

The deal's layout = meta.layout, else meta.template_id, of the latest extraction of the deal's latest upload that has
one: highest collection_period first (a late re-upload of an old month does not rename the current tables), then the
newest upload, skipping rejected and extraction_failed uploads (a refused file may be another deal's document). None
when the deal has no such extraction; the names are then the deal's own labels and the defaults."""
import functools, json, pathlib
from sqlalchemy import select
from sqlalchemy.orm import Session
from .models import DealLabel, Extraction, SetrepUpload, utcnow
from . import views

HERE = pathlib.Path(__file__).resolve()
NOT_A_LAYOUT_SOURCE = ("rejected", "extraction_failed")


def catalogue_path() -> pathlib.Path:
    """/app/contracts in compose and in the production image; <repo>/contracts in a checkout (tests)."""
    cands = [HERE.parents[1] / "contracts" / "labels.json", HERE.parents[2] / "contracts" / "labels.json"]
    return next((c for c in cands if c.is_file()), cands[-1])


@functools.lru_cache(maxsize=1)
def catalogue() -> dict:
    """{"max_length": int, "keys": {key: {"default": str, "layouts": {layout: str}}}} in catalogue order."""
    raw = json.loads(catalogue_path().read_text(encoding="utf-8"))
    return {"max_length": int(raw["max_length"]),
            "keys": {k["key"]: {"default": k["default"], "layouts": k.get("layouts") or {}} for k in raw["keys"]}}


def layout_of(s: Session, deal_slug: str) -> str | None:
    up = s.scalars(select(SetrepUpload).where(SetrepUpload.deal_slug == deal_slug, SetrepUpload.status.not_in(NOT_A_LAYOUT_SOURCE),
                                              SetrepUpload.id.in_(select(Extraction.upload_id)))
                   .order_by(SetrepUpload.collection_period.desc(), SetrepUpload.uploaded_at.desc())).first()
    if up is None:
        return None
    meta = views.latest_extraction(s, up.id).meta or {}
    return meta.get("layout") or meta.get("template_id") or None


def own(s: Session, deal_slug: str) -> list[DealLabel]:
    return list(s.scalars(select(DealLabel).where(DealLabel.deal_slug == deal_slug).order_by(DealLabel.key)).all())


def _names(layout: str | None, rows: list[DealLabel]) -> dict[str, str]:
    mine = {r.key: r.label for r in rows}
    return {key: mine.get(key) or k["layouts"].get(layout) or k["default"] for key, k in catalogue()["keys"].items()}


def effective(s: Session, deal_slug: str) -> dict[str, str]:
    """Every catalogue key with the name to show for this deal. Own labels for keys no longer in the catalogue are ignored."""
    return _names(layout_of(s, deal_slug), own(s, deal_slug))


def deal_labels(s: Session, deal_slug: str) -> dict:
    """Contract DealLabels. updated_at / updated_by: the most recent change among the labels the deal has now; null with none."""
    rows, layout = own(s, deal_slug), layout_of(s, deal_slug)
    last = max(rows, key=lambda r: views.iso(r.updated_at) or "", default=None)
    return {"deal_slug": deal_slug, "layout": layout, "labels": {r.key: r.label for r in rows}, "effective": _names(layout, rows),
            "updated_at": views.iso(last.updated_at) if last else None, "updated_by": last.updated_by if last else None}


def problem_items(changes: dict[str, str | None]) -> list[dict]:
    """Why a PUT body cannot be applied, one {"key", "message"} per failing key in body order; empty when it can.
    Labels are compared after trimming."""
    cat, out = catalogue(), []
    for key, label in changes.items():
        if key not in cat["keys"]:
            out.append({"key": key, "message": "not a key of contracts/labels.json"})
        elif label is not None and not label.strip():
            out.append({"key": key, "message": "a label cannot be empty; send null to remove it"})
        elif label is not None and len(label.strip()) > cat["max_length"]:
            out.append({"key": key, "message": f"longer than {cat['max_length']} characters"})
    return out


def problems(changes: dict[str, str | None]) -> list[str]:
    """The same as one line per failing key, "<key>: <why>"."""
    return [f"{p['key']}: {p['message']}" for p in problem_items(changes)]


def apply(s: Session, deal_slug: str, changes: dict[str, str | None], by: str) -> tuple[dict, dict]:
    """Set (string) or remove (null) the deal's own labels. Returns (before, after) for the keys that changed, own labels
    only, null = no own label. The caller has checked `problems` first."""
    rows = {r.key: r for r in own(s, deal_slug)}
    before, after = {}, {}
    for key, label in changes.items():
        row, new = rows.get(key), (label.strip() if label is not None else None)
        old = row.label if row else None
        if new == old:
            continue
        before[key], after[key] = old, new
        if new is None:
            s.delete(row)
        elif row is None:
            s.add(DealLabel(deal_slug=deal_slug, key=key, label=new, updated_at=utcnow(), updated_by=by))
        else:
            row.label, row.updated_at, row.updated_by = new, utcnow(), by
    s.flush()
    return before, after
