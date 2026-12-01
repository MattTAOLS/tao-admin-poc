"""Wave F, tester decision 1: per-deal labels (contract DealLabels, contracts/labels.json, migration 017).
The name shown for a key = the deal's own label, else the catalogue's name for the layout of the deal's latest extraction,
else the catalogue default. PUT is tao_admin only, all or nothing, one master_change entry, no rule re-run. The published
deal carries the effective names for every role without being re-published."""
import json
import pytest
from conftest import TAO, ANALYST, INV, MGR, ROOT, reference_deal
from test_review import worker_writes, findings, pending, DEAL  # noqa: F401  (pending is a fixture)
from test_uploads import upload
from app import db, seed, labels
from app.models import DealLabel, Extraction, Publication, PublicationVersion, SetrepUpload

MOVE = "move-trust-dynamic-capital"
CAT = json.loads((ROOT / "contracts" / "labels.json").read_text(encoding="utf-8"))
KEYS = [k["key"] for k in CAT["keys"]]
DEFAULTS = {k["key"]: k["default"] for k in CAT["keys"]}
CHARGE = next(k for k in CAT["keys"] if k["key"] == "rollforward.charge_off")
WHY = "the servicer calls it that"


def url(deal=DEAL):
    return f"/api/v1/master/deals/{deal}/labels"


def get(client, deal=DEAL, h=TAO):
    return client.get(url(deal), headers=h)


def put(client, changes, reason=WHY, deal=DEAL, h=TAO):
    return client.put(url(deal), headers=h, json={"labels": changes, "reason": reason})


def master_changes(client):
    return client.get("/api/v1/audit", headers=TAO, params={"action": "master_change"}).json()


def extraction(deal, period, meta, status="needs_review"):
    """An upload with one extraction whose meta is given (the worker writes it)."""
    with db.session() as s:
        u = SetrepUpload(deal_slug=deal, collection_period=period, file_name="x.pdf", file_path="", uploaded_by="test", status=status)
        s.add(u); s.flush()
        s.add(Extraction(upload_id=u.id, pass_=1, meta=meta, deal={}, sources={}))
        s.commit()
        return u.id


def test_catalogue_is_the_contract_file():
    assert labels.catalogue_path() == ROOT / "contracts" / "labels.json"
    cat = labels.catalogue()
    assert list(cat["keys"]) == KEYS and cat["max_length"] == CAT["max_length"] == 60


def test_get_defaults_when_the_deal_has_no_extraction(client):
    r = get(client)
    assert r.status_code == 200, r.text
    b = r.json()
    assert set(b) == {"deal_slug", "layout", "labels", "effective", "updated_at", "updated_by"}
    assert b["deal_slug"] == DEAL and b["layout"] is None and b["labels"] == {} and b["updated_at"] is None and b["updated_by"] is None
    assert b["effective"] == DEFAULTS and list(b["effective"]) == KEYS
    assert get(client, h=ANALYST).json() == b                                   # both TAO roles read


def test_roles_and_unknown_deal(client):
    for h in (INV, MGR, {"X-Role": "investor_admin", "X-Partner": "investor"}, {"X-Role": "manager_admin", "X-Partner": "manager"}):
        assert get(client, h=h).status_code == 403                               # a partner cannot call the master route
        assert put(client, {"balances.opening": "Start"}, h=h).status_code == 403
    r = put(client, {"balances.opening": "Start"}, h=ANALYST)
    assert r.status_code == 403 and r.json()["code"] == "admin_only"
    assert put(client, {"no.such.key": ""}, reason="", h=ANALYST).status_code == 403   # the gate comes before the body
    assert get(client, deal="no-such-deal").status_code == 404
    r = put(client, {"balances.opening": "Start"}, deal="no-such-deal")
    assert r.status_code == 404 and r.json()["code"] == "not_found"
    assert get(client).json()["labels"] == {} and master_changes(client) == []


def test_resolution_own_label_then_layout_then_default(client, pending):
    """template_id fpil-2.0-settrep-v1 (what the worker wrote) names the charge-off row 'NPV adjustment'."""
    layout = "fpil-2.0-settrep-v1"
    b = get(client).json()
    assert b["layout"] == layout and b["labels"] == {}
    assert b["effective"]["rollforward.charge_off"] == CHARGE["layouts"][layout] == "NPV adjustment"
    assert b["effective"]["rollforward.adjustment_increase"] == DEFAULTS["rollforward.adjustment_increase"]   # this layout has no own name
    assert b["effective"]["balances.opening"] == "Opening"
    b = put(client, {"rollforward.charge_off": "Write-off"}).json()
    assert b["effective"]["rollforward.charge_off"] == "Write-off" and b["labels"] == {"rollforward.charge_off": "Write-off"}
    b = put(client, {"rollforward.charge_off": None}, reason="back to the report's name").json()
    assert b["effective"]["rollforward.charge_off"] == "NPV adjustment" and b["labels"] == {}
    assert get(client, deal=MOVE).json()["layout"] is None                        # another deal is untouched


def test_layout_is_meta_layout_else_template_id_of_the_latest_extraction(client):
    std, guar = "move-trust-settrep-standard-v1", "move-trust-settrep-guarantor-v1"
    extraction(MOVE, "2026-07", {"template_id": "move-trust-settrep-v1", "layout": std})
    b = get(client, deal=MOVE).json()
    assert b["layout"] == std and b["effective"]["rollforward.charge_off"] == "NBV adjustment (−)"
    assert b["effective"]["rollforward.adjustment_increase"] == "NBV adjustment (+)"
    extraction(MOVE, "2026-08", {"template_id": "move-trust-settrep-v1", "layout": guar})        # a later period wins
    b = get(client, deal=MOVE).json()
    assert b["layout"] == guar and b["effective"]["rollforward.charge_off"] == "Adjustment to portfolio (−)"
    extraction(MOVE, "2026-06", {"template_id": "move-trust-settrep-v1", "layout": std})         # an older period uploaded later does not
    assert get(client, deal=MOVE).json()["layout"] == guar
    extraction(MOVE, "2026-09", {"template_id": "move-trust-settrep-v1", "layout": std}, status="rejected")   # a refused file does not count
    assert get(client, deal=MOVE).json()["layout"] == guar
    extraction(MOVE, "2026-10", {"template_id": "move-trust-settrep-v1"})                        # no layout: the template id, unknown to the catalogue
    b = get(client, deal=MOVE).json()
    assert b["layout"] == "move-trust-settrep-v1" and b["effective"]["rollforward.charge_off"] == DEFAULTS["rollforward.charge_off"]


def test_latest_pass_of_the_upload_names_the_layout(client):
    uid = extraction(MOVE, "2026-08", {"template_id": "move-trust-settrep-v1", "layout": "move-trust-settrep-standard-v1"})
    with db.session() as s:
        s.add(Extraction(upload_id=uid, pass_=2, meta={"template_id": "move-trust-settrep-v1", "layout": "move-trust-settrep-multicurrency-v1"},
                         deal={}, sources={}))
        s.commit()
    assert get(client, deal=MOVE).json()["layout"] == "move-trust-settrep-multicurrency-v1"


def test_put_sets_trims_changes_and_removes(client):
    r = put(client, {"balances.opening": "  Start of month  ", "balances.closing": "End of month"})
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["labels"] == {"balances.closing": "End of month", "balances.opening": "Start of month"}
    assert b["effective"]["balances.opening"] == "Start of month" and b["effective"]["balances.principal"] == "Principal"
    assert b["updated_at"] and b["updated_by"] == "tao_admin" and set(b["effective"]) == set(KEYS)
    assert get(client).json() == b
    b = put(client, {"balances.opening": "Opening balance", "balances.closing": None}, reason="one changed, one removed").json()
    assert b["labels"] == {"balances.opening": "Opening balance"} and b["effective"]["balances.closing"] == "Closing"
    b = put(client, {"balances.opening": None}, reason="back to the default").json()
    assert b["labels"] == {} and b["effective"] == DEFAULTS and b["updated_at"] is None and b["updated_by"] is None
    with db.session() as s:
        assert s.query(DealLabel).count() == 0


def test_a_label_equal_to_the_default_is_stored(client):
    b = put(client, {"balances.opening": "Opening"}).json()
    assert b["labels"] == {"balances.opening": "Opening"} and b["effective"]["balances.opening"] == "Opening"
    assert len(master_changes(client)) == 1
    b = put(client, {"balances.opening": "x" * 60}, reason="exactly the longest allowed").json()
    assert b["labels"]["balances.opening"] == "x" * 60


@pytest.mark.parametrize("changes", [
    {"no.such.key": "Name"},                         # unknown key
    {"no.such.key": None},                           # unknown key, even to remove
    {"balances.closing": ""},                        # empty
    {"balances.closing": "   \t "},                  # whitespace only
    {"balances.closing": "x" * 61},                  # longer than max_length
    {"balances.closing": 7},                         # not a string
])
def test_put_422_changes_nothing(client, changes):
    put(client, {"balances.closing": "End of month"}, reason="a label to keep")
    r = put(client, {"balances.opening": "Start of month", **changes})          # one good key beside the bad one
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "invalid" and r.json()["message"]
    assert get(client).json()["labels"] == {"balances.closing": "End of month"}  # all or nothing
    assert len(master_changes(client)) == 1


def test_put_422_names_each_failing_key(client):
    """The 422 keeps {code, message} and adds errors[]: one {key, message} per failing key, in body order."""
    r = put(client, {"balances.opening": "Start of month", "no.such.key": "Name", "balances.closing": "x" * 61, "balances.principal": " "})
    assert r.status_code == 422, r.text
    body = r.json()
    assert body["code"] == "invalid"
    assert body["errors"] == [{"key": "no.such.key", "message": "not a key of contracts/labels.json"},
                              {"key": "balances.closing", "message": "longer than 60 characters"},
                              {"key": "balances.principal", "message": "a label cannot be empty; send null to remove it"}]
    assert body["message"] == "; ".join(f"{e['key']}: {e['message']}" for e in body["errors"])        # the joined line, unchanged
    assert body["message"].startswith("no.such.key: not a key of contracts/labels.json; balances.closing: longer than 60 characters")
    assert set(body) == {"code", "message", "errors"}
    assert get(client).json()["labels"] == {} and master_changes(client) == []                       # all or nothing


def test_put_needs_a_reason_and_labels(client):
    for body in ({"labels": {"balances.opening": "Start"}}, {"labels": {"balances.opening": "Start"}, "reason": ""},
                 {"labels": {"balances.opening": "Start"}, "reason": "   "}, {"labels": {"balances.opening": "Start"}, "reason": None},
                 {"reason": WHY}, {"labels": None, "reason": WHY}, {"labels": ["balances.opening"], "reason": WHY}):
        r = client.put(url(), headers=TAO, json=body)
        assert r.status_code == 422 and r.json()["code"] == "invalid", (body, r.text)
    assert get(client).json()["labels"] == {} and master_changes(client) == []
    assert put(client, {"balances.opening": "Start"}, reason="ok").status_code == 200       # contract: minLength 1


def test_one_audit_entry_with_the_changed_keys_only(client):
    put(client, {"balances.opening": "Start", "balances.closing": "End"}, reason="first names")
    r = put(client, {"balances.opening": "Start", "balances.closing": None, "balances.principal": " Capital "}, reason="second pass")
    assert r.status_code == 200
    log = master_changes(client)
    assert len(log) == 2                                                          # one entry per PUT, not per key
    a = log[0]
    assert a["reason"] == "second pass" and a["actor_role"] == "tao_admin" and a["upload_id"] is None and a["deal_slug"] == DEAL
    d = a["detail"]
    assert d["entity"] == "deal_label" and d["key"] == DEAL and d["deal_slug"] == DEAL
    assert d["before"] == {"balances.closing": "End", "balances.principal": None}  # balances.opening did not change: not listed
    assert d["after"] == {"balances.closing": None, "balances.principal": "Capital"}
    assert log[1]["detail"]["before"] == {"balances.opening": None, "balances.closing": None}
    assert log[1]["detail"]["after"] == {"balances.opening": "Start", "balances.closing": "End"}
    assert [x["id"] for x in client.get("/api/v1/audit", headers=TAO, params={"deal_slug": DEAL, "action": "master_change"}).json()] == [x["id"] for x in log]
    assert client.get("/api/v1/audit", headers=TAO, params={"scope": "platform", "action": "master_change"}).json()[0]["id"] == a["id"]


def test_a_put_that_changes_nothing_writes_no_audit_entry(client):
    before = get(client).json()
    for changes in ({}, {"balances.opening": None}):                              # nothing sent; removing a label that is not there
        r = put(client, changes)
        assert r.status_code == 200 and r.json() == before
    put(client, {"balances.opening": "Start"})
    stamp = get(client).json()["updated_at"]
    r = put(client, {"balances.opening": " Start "}, reason="the same name again")
    assert r.status_code == 200 and r.json()["updated_at"] == stamp
    assert len(master_changes(client)) == 1


def test_labels_do_not_rerun_rules(client, pending):
    uid, ex_id = pending
    before = findings(client, uid)
    assert put(client, {"balances.principal": "Capital"}).status_code == 200
    assert findings(client, uid) == before
    with db.session() as s:
        assert s.query(Extraction).filter_by(upload_id=uid).count() == 1
    acts = client.get("/api/v1/audit", headers=TAO, params={"upload_id": uid}).json()
    assert not [a for a in acts if a["action"] in ("override", "rerun", "master_change")]


def test_published_deal_carries_labels_for_every_role_and_follows_a_put(client):
    with db.session() as s:
        seed.load_reference_publications(s)
        stored = {p.id: json.dumps(p.deal, sort_keys=True) for p in s.query(Publication).all()}
    path = f"/api/v1/published/programs/f-pil-2-0/deals/{DEAL}"
    for h in (TAO, ANALYST, INV, MGR):
        b = client.get(path, headers=h).json()
        assert b["labels"] == DEFAULTS and b["deal_slug"] == DEAL
    assert put(client, {"balances.opening": "Start of month"}).status_code == 200
    for h in (TAO, INV, MGR):
        b = client.get(path, headers=h).json()
        assert b["labels"]["balances.opening"] == "Start of month" and set(b["labels"]) == set(KEYS) and b["version"] == 1
    older = client.get(path, headers=INV, params={"period": "2026-07"})          # every period of the deal shows the same names
    if older.status_code == 200:
        assert older.json()["labels"]["balances.opening"] == "Start of month"
    other = client.get("/api/v1/published/programs/f-pil-2-0/deals/f-pil-2-0-stride-capital", headers=INV).json()
    assert other["labels"] == DEFAULTS                                            # another deal keeps its own names
    with db.session() as s:                                                       # nothing stored was rewritten or re-published
        assert {p.id: json.dumps(p.deal, sort_keys=True) for p in s.query(Publication).all()} == stored
        assert all("labels" not in p.deal for p in s.query(Publication).all()) and s.query(PublicationVersion).count() == 0


def test_published_labels_use_the_layout_and_stay_behind_the_partner_filter(client):
    from test_published import only
    u = upload(client, period="2026-08").json()
    worker_writes(u["id"], reference_deal(DEAL))
    assert client.post(f"/api/v1/uploads/{u['id']}/approve", headers=TAO).status_code == 200
    path = f"/api/v1/published/programs/f-pil-2-0/deals/{DEAL}"
    assert client.get(path, headers=MGR).json()["labels"]["rollforward.charge_off"] == "NPV adjustment"
    assert client.get(path, headers=MGR, params={"version": 1}).json()["labels"]["rollforward.charge_off"] == "NPV adjustment"
    only("investor")                                                              # the manager no longer sees the program
    r = client.get(path, headers=MGR)
    assert r.status_code == 404 and "labels" not in r.json()
    assert client.get(path, headers=INV).json()["labels"]["rollforward.charge_off"] == "NPV adjustment"
