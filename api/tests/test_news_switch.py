"""Wave H (decision 2026-12-01): news and adverse media are hidden unless the server runs with FEATURE_NEWS=1.
Me.features.news, Run now and re-check refused with 409 feeds_off while off, no adverse_media / negative_news alert made or
listed while off, read routes and the company_feeds setting unchanged. The news tests themselves run with the switch on
(test_companies.py, test_news_wave_e.py)."""
import pytest
from sqlalchemy import select, func
from conftest import TAO, ANALYST, INV, MGR
from test_users import A1, AN, IV, MA, H, code
from test_companies import V1, INV_ADMIN, news_queue, setting, news, adverse, audit, notes_of
from app import db, companies
from app.models import NewsRun, Notification, NotificationEvent

ESSEX = "essex-lease-financial-corp"
OFF = (409, "feeds_off")
CALLERS = (TAO, ANALYST, INV, INV_ADMIN, MGR, H(A1), H(AN), H(IV), H(MA))        # TAO and partner roles, with and without X-User


def features(client, h):
    r = client.get(V1 + "/me", headers=h)
    assert r.status_code == 200, r.text
    return r.json()["features"]


def run_rows():
    with db.session() as s:
        return s.scalar(select(func.count()).select_from(NewsRun))


def test_features_news_is_false_by_default_for_every_caller(client):
    for h in CALLERS:
        assert features(client, h)["news"] is False, h
    assert features(client, TAO) == {"companies": True, "news": False}
    assert features(client, INV) == {"companies": False, "news": False}


@pytest.mark.parametrize("value,on", [("1", True), ("true", True), ("TRUE", True), ("Yes", True), (" yes ", True),
                                      ("0", False), ("false", False), ("on", False), ("", False), ("2", False)])
def test_feature_news_env_values(client, monkeypatch, value, on):
    monkeypatch.setenv("FEATURE_NEWS", value)
    assert companies.news_enabled() is on
    for h in (TAO, INV, H(AN), H(IV)):
        assert features(client, h)["news"] is on


def test_features_news_true_with_the_env_set_and_companies_unchanged(client, news_on):
    for h in CALLERS:
        assert features(client, h)["news"] is True, h
    assert features(client, ANALYST) == {"companies": True, "news": True}
    assert features(client, MGR) == {"companies": False, "news": True}          # features.companies still its own setting


def test_run_now_and_recheck_refused_while_off(client, news_queue):
    setting(client, "company_feeds", {"enabled": True})                          # the daily search switched on changes nothing
    before = len(audit(client, action="news_run"))
    r = client.post(V1 + "/news/runs", headers=TAO)
    assert code(r) == OFF and "News is not part of this version." in r.text
    assert code(client.post(V1 + "/news/runs", headers=H(A1), params={"company_slug": ESSEX})) == OFF
    assert code(client.post(V1 + "/news/runs", headers=TAO, params={"company_slug": "no-such-company"})) == OFF
    assert code(client.post(V1 + "/news/recheck", headers=H(A1))) == OFF
    assert code(client.post(V1 + "/news/runs", headers=ANALYST)) == (403, "admin_only")          # the role gate still comes first
    assert code(client.post(V1 + "/news/recheck", headers=ANALYST)) == (403, "admin_only")
    assert client.post(V1 + "/news/runs", headers=INV).status_code == 403
    assert run_rows() == 0 and news_queue.jobs == [] and len(audit(client, action="news_run")) == before
    assert client.get(V1 + "/news/runs", headers=TAO).json() == []               # reads stay as they are


def test_run_now_and_recheck_work_as_before_while_on(client, news_queue, news_on):
    r = client.post(V1 + "/news/runs", headers=H(A1), params={"company_slug": ESSEX})
    assert r.status_code == 202 and r.json()["company_slug"] == ESSEX and news_queue.jobs == [r.json()["id"]]
    with db.session() as s:
        s.get(NewsRun, r.json()["id"]).status = "ok"; s.commit()
    assert code(client.post(V1 + "/news/runs", headers=TAO)) == (409, "feeds_off")               # the company_feeds setting, as before
    setting(client, "company_feeds", {"enabled": True})
    r = client.post(V1 + "/news/runs", headers=TAO)
    assert r.status_code == 202 and r.json()["trigger"] == "manual"
    with db.session() as s:
        s.get(NewsRun, r.json()["id"]).status = "ok"; s.commit()
    r = client.post(V1 + "/news/recheck", headers=H(A1))
    assert r.status_code == 202 and r.json()["trigger"] == "recheck"
    assert run_rows() == 3 and len(audit(client, action="news_run")) == 3


def test_no_news_alert_is_made_or_listed_while_off(client, monkeypatch):
    assert client.put(V1 + f"/companies/{ESSEX}/follow", headers=H(AN)).status_code == 204
    neg = news(ESSEX, "Essex Lease Financial faces claim", "negative")
    adverse(ESSEX, "Regulator notice names Essex", "regulatory", neg)
    assert notes_of(client, AN) == []
    assert client.get(V1 + "/notifications/unread-count", headers=H(AN)).json()["total"] == 0
    with db.session() as s:                                                      # nothing written, nothing marked as sent
        assert s.scalar(select(func.count()).select_from(Notification).where(Notification.kind.in_(("adverse_media", "negative_news")))) == 0
        assert s.scalar(select(func.count()).select_from(NotificationEvent).where(
            NotificationEvent.key.like("adverse_%") | NotificationEvent.key.like("negative_news:%"))) == 0
    assert len(client.get(V1 + f"/companies/{ESSEX}/news", headers=TAO).json()) == 1             # reads stay; data is kept
    assert len(client.get(V1 + f"/companies/{ESSEX}/adverse", headers=TAO).json()) == 1
    monkeypatch.setenv("FEATURE_NEWS", "1")                                      # switched on: the alerts go out, once
    assert sorted(n["kind"] for n in notes_of(client, AN)) == ["adverse_media", "negative_news"]
    monkeypatch.delenv("FEATURE_NEWS")                                           # switched off again: stored alerts are not listed
    assert notes_of(client, AN) == []
    assert client.get(V1 + "/notifications/unread-count", headers=H(AN)).json()["total"] == 0
    assert client.post(V1 + "/notifications/read-all", headers=H(AN)).json() == {"marked": 0}


def test_company_feeds_setting_still_validates_and_stores_while_off(client):
    assert setting(client, "company_feeds", {"enabled": True, "run_at": "06:30"})["enabled"] is True
    assert client.get(V1 + "/settings", headers=TAO).status_code == 200
    r = client.put(V1 + "/settings/company_feeds", headers=TAO, json={"value": {"enabled": "yes"}, "reason": "x"})
    assert code(r) == (422, "invalid")


# ---- audit reads: the list, the month counts and the CSV export leave news entries out while news is off ----
import csv as _csv, datetime as _dt, io as _io
from test_audit import add as audit_add

AUD = V1 + "/audit"
_AT = _dt.datetime(2026, 11, 10, 15, 0, tzinfo=_dt.timezone.utc)


@pytest.fixture
def news_log(client):
    """Six platform entries in November 2026: three news actions, a change of the news search setting, and two that are
    not about news (another setting, a master change)."""
    for i, (action, detail) in enumerate([
        ("news_run", {"trigger": "manual"}),
        ("adverse_change", {"adverse_id": "x", "company_slug": ESSEX}),
        ("news_source_change", {"provider": "brave"}),
        ("settings_change", {"key": "company_feeds", "before": {"enabled": False}, "after": {"enabled": True}}),
        ("settings_change", {"key": "partner_notifications_enabled", "before": False, "after": True}),
        ("master_change", {"entity": "deal_label"}),
    ]):
        audit_add(action, _AT + _dt.timedelta(minutes=i), reason=f"news-log {i}", detail=detail)


def _platform(client, **params):
    r = client.get(AUD, params={"scope": "platform", "month": "2026-11", "limit": 500, **params}, headers=TAO)
    assert r.status_code == 200, r.text
    return [e for e in r.json() if (e.get("reason") or "").startswith("news-log")]


def _month_count(client, q=None):
    r = client.get(AUD + "/months", params={"scope": "platform", **({"q": q} if q else {})}, headers=TAO)
    assert r.status_code == 200, r.text
    return {m["month"]: m["count"] for m in r.json()}.get("2026-11", 0)


def _csv_rows(client):
    r = client.get(AUD + "/export.csv", params={"scope": "platform", "month": "2026-11"}, headers=TAO)
    assert r.status_code == 200, r.text
    rows = list(_csv.DictReader(_io.StringIO(r.text)))
    return [x for x in rows if x["reason"].startswith("news-log")]


def test_audit_list_counts_and_csv_leave_news_out_while_off(client, news_log):
    kept = [("settings_change", "partner_notifications_enabled"), ("master_change", None)]
    listed = _platform(client)
    assert sorted((e["action"], (e["detail"] or {}).get("key")) for e in listed) == sorted(kept)
    assert _month_count(client, q="news-log") == 2                    # the count is the rows a screen can list
    assert sorted(x["action"] for x in _csv_rows(client)) == ["master_change", "settings_change"]
    for action in ("news_run", "adverse_change", "news_source_change"):
        assert _platform(client, action=action) == []                 # asking for a news action by name returns nothing
    assert [e["action"] for e in _platform(client, q="company_feeds")] == []
    # the export's own audit entry records the number of rows it wrote, without the news entries
    before = _month_count(client)
    client.get(AUD + "/export.csv", params={"scope": "platform", "month": "2026-11"}, headers=TAO)
    newest = client.get(AUD, params={"scope": "platform", "action": "export", "limit": 1}, headers=TAO).json()[0]
    assert newest["detail"]["rows"] == before


def test_audit_month_total_drops_by_the_news_entries_while_off(client, monkeypatch, news_log):
    monkeypatch.setenv("FEATURE_NEWS", "1")
    with_news = _month_count(client)
    monkeypatch.setenv("FEATURE_NEWS", "0")
    assert with_news - _month_count(client) == 4                      # three news actions and the news setting change


def test_audit_reads_include_news_entries_while_on(client, news_on, news_log):
    assert len(_platform(client)) == 6
    assert _month_count(client, q="news-log") == 6
    assert len(_csv_rows(client)) == 6
    assert [e["action"] for e in _platform(client, action="news_run")] == ["news_run"]
