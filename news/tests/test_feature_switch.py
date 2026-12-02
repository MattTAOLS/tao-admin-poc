"""The server switch FEATURE_NEWS (wave H). Off: no run starts, queued runs are refused, nothing is fetched or written.
On: as before. conftest switches it ON for every test; these tests set it themselves."""
import datetime as dt
import json

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

import main
import store
from main import NEWS_OFF, Worker, feature_news
from conftest import FIXTURE, UTC, Clock, set_feeds

FIX_ENV = {"NEWS_SOURCE": "fixture", "NEWS_FIXTURE": str(FIXTURE)}
NOON = dt.datetime(2026, 11, 6, 17, 0, tzinfo=UTC)      # 12:00 in Toronto, after the 06:00 run_at
KEY = Fernet.generate_key().decode()
OFF_ERROR = [{"company_slug": None, "source": "worker", "message": NEWS_OFF, "code": "other"}]


def rows(eng, table):
    with eng.connect() as c:
        return [dict(r) for r in c.execute(select(table)).mappings()]


def queue(eng, trigger, now, company_slug=None):
    with eng.begin() as c:
        rid = store.insert_run(c, trigger, now)
        if company_slug:
            c.execute(store.news_run.update().where(store.news_run.c.id == rid).values(company_slug=company_slug))
    return rid


def exploding_worker(eng, clock, env=FIX_ENV):
    """A worker whose every outside layer fails the test when touched."""
    def boom(*a, **k):
        raise AssertionError("the worker did work while FEATURE_NEWS is off")
    return Worker(eng, env=env, now=clock, source_factory=boom, checker=boom, page_reader=boom, resolver=boom,
                  paid_factory=boom)


@pytest.mark.parametrize("value,on", [
    ("1", True), ("true", True), ("TRUE", True), ("Yes", True), (" yes ", True),
    ("0", False), ("false", False), ("no", False), ("on", False), ("2", False), ("", False), (None, False),
])
def test_switch_values(monkeypatch, value, on):
    if value is None:
        monkeypatch.delenv("FEATURE_NEWS", raising=False)
    else:
        monkeypatch.setenv("FEATURE_NEWS", value)
    assert feature_news() is on
    assert feature_news({} if value is None else {"FEATURE_NEWS": value}) is on


@pytest.mark.parametrize("value", [None, "0", "false", "off"])
def test_off_no_scheduled_run_even_when_feeds_are_enabled(eng, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("FEATURE_NEWS", raising=False)
    else:
        monkeypatch.setenv("FEATURE_NEWS", value)
    set_feeds(eng, enabled=True)
    clock = Clock(NOON)
    w = exploding_worker(eng, clock)
    for _ in range(3):
        assert w.tick() == []
        clock.advance(days=1)
    assert rows(eng, store.news_run) == []
    assert rows(eng, store.news_item) == [] and rows(eng, store.adverse_item) == []


def test_off_queued_manual_recheck_and_company_runs_are_refused(eng, monkeypatch):
    monkeypatch.delenv("FEATURE_NEWS", raising=False)
    set_feeds(eng, enabled=True)
    clock = Clock(NOON)
    manual = queue(eng, "manual", clock())
    clock.advance(seconds=1)
    recheck = queue(eng, "recheck", clock())
    clock.advance(seconds=1)
    one = queue(eng, "manual", clock(), company_slug="tlfc")
    clock.advance(seconds=1)
    assert exploding_worker(eng, clock).tick() == [manual, recheck, one]
    runs = {r["id"]: r for r in rows(eng, store.news_run)}
    assert len(runs) == 3                                   # and no schedule run beside them
    for rid in (manual, recheck, one):
        r = runs[rid]
        assert r["status"] == "failed" and r["errors"] == OFF_ERROR
        assert r["finished_at"] is not None
        assert (r["companies"], r["items_added"], r["adverse_added"]) == (0, 0, 0)
    assert rows(eng, store.news_item) == [] and rows(eng, store.adverse_item) == []


def test_off_recheck_leaves_stored_stories_and_adverse_items_alone(eng, monkeypatch):
    monkeypatch.setenv("FEATURE_NEWS", "1")
    set_feeds(eng, enabled=True)
    clock = Clock(NOON)
    queue(eng, "manual", clock())
    Worker(eng, env=FIX_ENV, now=clock).tick()
    items, adverse = rows(eng, store.news_item), rows(eng, store.adverse_item)
    assert items and adverse

    monkeypatch.setenv("FEATURE_NEWS", "0")
    clock.advance(minutes=5)
    rid = queue(eng, "recheck", clock())
    assert exploding_worker(eng, clock).tick() == [rid]
    assert rows(eng, store.news_item) == items and rows(eng, store.adverse_item) == adverse


def test_off_test_connection_calls_no_provider(eng, monkeypatch):
    monkeypatch.delenv("FEATURE_NEWS", raising=False)
    enc = Fernet(KEY).encrypt(json.dumps({"api_key": "nc-key-abcdef"}).encode()).decode()
    with eng.begin() as c:
        c.execute(store.news_source.insert().values(provider="newscatcher", enabled=True, secrets_enc=enc,
                                                    secrets_last4={}, config={}))
    w = exploding_worker(eng, Clock(NOON), env={"NEWS_SECRET_KEY": KEY})
    assert w.handle(b'{"type": "test", "provider": "newscatcher"}') is False
    with eng.connect() as c:
        row = store.news_source_row(c, "newscatcher")
    assert row["last_test_ok"] is False and row["last_test_message"] == NEWS_OFF
    assert store.as_utc(row["last_test_at"]) == NOON


def test_off_a_run_id_message_still_wakes_the_loop_and_is_refused(eng, monkeypatch):
    monkeypatch.delenv("FEATURE_NEWS", raising=False)
    clock = Clock(NOON)
    rid = queue(eng, "manual", clock())
    w = exploding_worker(eng, clock)
    assert w.handle(rid.encode() if isinstance(rid, str) else str(rid).encode()) is True
    assert w.tick() == [rid]
    assert rows(eng, store.news_run)[0]["status"] == "failed"


def test_off_stale_running_run_is_still_recovered(eng, monkeypatch):
    monkeypatch.delenv("FEATURE_NEWS", raising=False)
    clock = Clock(NOON)
    rid = queue(eng, "manual", clock())
    with eng.begin() as c:
        assert store.claim_run(c, rid, clock())
    clock.advance(minutes=11)
    assert exploding_worker(eng, clock).tick() == []
    run = rows(eng, store.news_run)[0]
    assert run["status"] == "failed" and run["errors"][0]["message"] == store.STOPPED


def test_switch_is_read_on_every_pass(eng, monkeypatch):
    set_feeds(eng, enabled=True)
    clock = Clock(NOON)
    w = Worker(eng, env=FIX_ENV, now=clock)

    monkeypatch.setenv("FEATURE_NEWS", "0")
    first = queue(eng, "manual", clock())
    assert w.tick() == [first]
    assert [r["status"] for r in rows(eng, store.news_run)] == ["failed"]
    assert rows(eng, store.news_item) == []

    monkeypatch.setenv("FEATURE_NEWS", "true")           # same worker object, next pass: the day's run starts
    clock.advance(minutes=1)
    done = w.tick()
    assert len(done) == 1
    runs = {r["id"]: r for r in rows(eng, store.news_run)}
    assert runs[done[0]]["trigger"] == "schedule" and runs[done[0]]["status"] == "ok"
    assert runs[done[0]]["items_added"] == 11 and rows(eng, store.news_item)

    monkeypatch.setenv("FEATURE_NEWS", "0")              # and off again: the next day's run does not start
    clock.advance(days=1)
    assert w.tick() == []
    assert len(rows(eng, store.news_run)) == 2


def test_on_behaviour_is_unchanged(eng, monkeypatch):
    monkeypatch.setenv("FEATURE_NEWS", "YES")
    set_feeds(eng, enabled=True)
    clock = Clock(NOON)
    rid = queue(eng, "manual", clock())
    done = Worker(eng, env=FIX_ENV, now=clock).tick()
    assert done[0] == rid and len(done) == 2             # the manual run, then the day's scheduled run
    runs = {r["id"]: r for r in rows(eng, store.news_run)}
    assert runs[rid]["status"] == "ok" and runs[rid]["items_added"] == 11 and runs[rid]["adverse_added"] == 7
    assert main.NEWS_OFF not in json.dumps([r["errors"] for r in runs.values()])
