"""What the worker asks Supabase for, against a fake client: narrow columns, the 13 KB Rubric
details only when needed, one lookup instead of one per pair, and writes that don't ask for the
changed rows back. Supabase bills every byte it sends, answers to writes included.

Run from worker/:  python -m unittest discover -s tests
"""

from __future__ import annotations

import unittest
from datetime import date, datetime, timedelta, timezone

from postgrest import ReturnMethod

import merge
import registration
import rubric
import series
import store
from fetchers import Post


class Query:
    """A chained PostgREST query: records each call, answers from the test's `respond`."""

    def __init__(self, db: "FakeDb", table: str) -> None:
        self.db, self.table, self.calls = db, table, []

    @property
    def not_(self) -> "Query":
        self.calls.append(("not_", (), {}))
        return self

    def __getattr__(self, name: str):
        def call(*args, **kwargs):
            self.calls.append((name, args, kwargs))
            return self
        return call

    def first(self, name: str):
        return next((c for c in self.calls if c[0] == name), None)

    @property
    def action(self) -> str:
        return self.calls[0][0]

    def execute(self):
        self.db.log.append(self)
        data = self.db.respond(self)
        return type("Response", (), {"data": data if isinstance(data, list) else [], "count": data if isinstance(data, int) else None})()


class FakeDb:
    def __init__(self, respond) -> None:
        self.respond, self.log = respond, []

    def table(self, name: str) -> Query:
        return Query(self, name)

    def queries(self, table: str, action: str) -> list[Query]:
        return [q for q in self.log if q.table == table and q.action == action]


def returns_nothing(q: Query) -> bool:
    _, args, kwargs = q.calls[0]
    return kwargs.get("returning") == ReturnMethod.minimal


class WritesAskForNothingBack(unittest.TestCase):
    def assert_minimal(self, db: FakeDb) -> None:
        for q in db.log:
            if q.action in ("update", "insert", "upsert", "delete"):
                self.assertTrue(returns_nothing(q), f"{q.action} on {q.table} asks for the rows back")


# Rubric sync ------------------------------------------------------------------------

NOW = datetime.now(timezone.utc)


def listing(eid: int, title: str = "Games Night") -> dict:
    return {"destination": f"https://campus.hellorubric.com/?eid={eid}", "societyid": "7", "title": title,
            "subtitle": "Social", "info": "Free", "sortindex": str(int((NOW + timedelta(days=3)).timestamp()))}


class FakeRubric:
    requests = 0

    def __init__(self, results: list[dict]) -> None:
        self.results, self.fetched = results, []

    def societies(self) -> list[dict]:
        return [{"societyid": "7", "title": "Board Games Club", "instagramurl": None}]

    def events(self) -> list[dict]:
        return self.results

    def details(self, eid: int, fresh: bool) -> dict:
        self.fetched.append(eid)
        return {"eventDetails": {"eventAddress": "MUSC 311", "eventDescription": "<p>Come play</p>"}}


class RubricSync(WritesAskForNothingBack):
    def test_unchanged_listings_are_only_marked_seen(self) -> None:
        same, changed = listing(101), listing(102, "Games Night (moved)")
        fresh = (NOW - timedelta(hours=1)).isoformat()
        stored = [
            {"eid": 101, "content_hash": "x", "search": same, "detail_fetched_at": fresh, "missing_since": None},
            {"eid": 102, "content_hash": "y", "search": listing(102), "detail_fetched_at": fresh, "missing_since": None},
        ]
        db = FakeDb(lambda q: stored if q.table == "rubric_events" and q.action == "select" else [])
        client = FakeRubric([same, changed, listing(103)])

        out = rubric.sync(db, client)

        read = db.queries("rubric_events", "select")[0].calls[0][1][0]
        self.assertNotIn("detail,", read + ",")  # the 13 KB column isn't read
        self.assertEqual(client.fetched, [102, 103])  # details only for the changed and the new
        upserted = [q.calls[0][1][0]["eid"] for q in db.queries("rubric_events", "upsert")]
        self.assertEqual(upserted, [102, 103])
        seen = [q for q in db.queries("rubric_events", "update") if "last_seen_at" in q.calls[0][1][0]]
        self.assertEqual([q.first("in_")[1] for q in seen], [("eid", [101])])
        self.assertEqual((out.new, out.changed), ([103], [102]))
        self.assert_minimal(db)


# Registration -----------------------------------------------------------------------

class RegistrationLoad(unittest.TestCase):
    def test_nothing_stale_reads_only_light_columns(self) -> None:
        checked = NOW.isoformat()
        light = [{"id": 1, "rubric_eid": 9, "reviewed_fields": [], "registration_checked_at": checked,
                  "posts": {"caption_changed_at": None}}]
        db = FakeDb(lambda q: light if q.table == "events" else [{"eid": 9, "changed_at": None}])

        self.assertEqual(registration.load(db, everything=False), ([], {}, {}))
        self.assertEqual([q.calls[0][1][0] for q in db.log],
                         ["id, rubric_eid, reviewed_fields, registration_checked_at, posts(caption_changed_at)", "eid, changed_at"])

    def test_full_rows_and_details_only_for_stale_events(self) -> None:
        old = (NOW - timedelta(days=2)).isoformat()
        light = [
            {"id": 1, "rubric_eid": 9, "reviewed_fields": [], "registration_checked_at": old, "posts": None},
            {"id": 2, "rubric_eid": None, "reviewed_fields": [], "registration_checked_at": None, "posts": None},
        ]

        def respond(q: Query):
            columns = q.calls[0][1][0] if q.action == "select" else ""
            if q.table == "events" and columns.startswith("id, rubric_eid"):
                return light
            if q.table == "rubric_events" and columns == "eid, changed_at":
                return [{"eid": 9, "changed_at": NOW.isoformat()}]
            if q.table == "events" and columns == registration.COLUMNS:
                return [{"id": i, "rubric_eid": 9 if i == 1 else None} for i in q.first("in_")[1][1]]
            if q.table == "rubric_events":
                return [{"eid": 9, "url": "u", "tickets": [], "description": None, "detail": {}, "changed_at": None}]
            return []

        db = FakeDb(respond)
        todo, copies, found = registration.load(db, everything=False)
        self.assertEqual([e["id"] for e in todo], [1, 2])
        full = [q for q in db.log if q.table == "events" and q.calls[0][1][0] == registration.COLUMNS]
        self.assertEqual(full[0].first("in_")[1], ("id", [1, 2]))
        self.assertEqual(list(found), [9])


# Clubs due a fetch ------------------------------------------------------------------

class DueClubs(unittest.TestCase):
    def test_counts_posts_only_for_clubs_their_posts_decide(self) -> None:
        def club(i: int, hours_ago: float | None, every: int = 720) -> dict:
            at = None if hours_ago is None else (store.now() - timedelta(hours=hours_ago)).isoformat()
            return {"id": i, "instagram_username": f"c{i}", "name": f"C{i}", "poll_interval_minutes": every,
                    "last_checked_at": at, "logo_path": None, "logo_at": None}

        clubs = [club(1, None), club(2, 1), club(3, 13), club(4, 30), club(5, 100)]
        posts = [{"club_id": 3}, {"club_id": 3}, {"club_id": 3}, {"club_id": 3}, {"club_id": 4}]

        def respond(q: Query):
            if q.table == "clubs":
                return clubs
            ids = q.first("in_")[1][1]
            return [p for p in posts if p["club_id"] in ids]

        db = FakeDb(respond)
        due = {c["id"] for c in store.due_clubs(db)}
        self.assertEqual(db.queries("clubs", "select")[0].calls[0][1][0], store.CLUB_COLUMNS)
        self.assertEqual(db.queries("posts", "select")[0].first("in_")[1], ("club_id", [3, 4]))
        # 1 never checked; 3 posted 4 times (its own 12 hours); 4 posted once (24 hours); 5 waited past 72.
        self.assertEqual(due, {1, 3, 4, 5})


# Posts ------------------------------------------------------------------------------

class Posts(WritesAskForNothingBack):
    def test_new_posts_come_back_from_memory_with_the_stored_status(self) -> None:
        def respond(q: Query):
            if q.action == "select" and q.calls[0][1][0] == "id":
                return []  # none known yet
            if q.action == "select":
                return [{"id": "a", "extraction_status": "pending"}, {"id": "b", "extraction_status": "skipped"}]
            return []

        db = FakeDb(respond)
        when = store.now()
        posts = [Post(id=i, shortcode=i, username="club", caption="Free pizza", posted_at=when, image_url=None,
                      media_type="image", raw={})
                 for i in ("a", "b")]
        rows = store.insert_new_posts(db, 1, posts, "primary")
        self.assertEqual([(r["id"], r["extraction_status"]) for r in rows], [("a", "pending"), ("b", "skipped")])
        self.assertEqual(db.queries("posts", "select")[-1].calls[0][1][0], "id, extraction_status")
        self.assert_minimal(db)

    def test_nothing_waiting_costs_one_count(self) -> None:
        db = FakeDb(lambda q: 0)
        self.assertEqual(store.pending_posts(db, 50), [])
        self.assertEqual(len(db.log), 1)
        self.assertTrue(db.log[0].calls[0][2].get("head"))

    def test_waiting_posts_are_read_without_raw(self) -> None:
        db = FakeDb(lambda q: 2 if q.calls[0][2].get("head") else [{"id": "a"}, {"id": "b"}])
        self.assertEqual(len(store.pending_posts(db, 50)), 2)
        self.assertEqual(db.log[1].calls[0][1][0], store.POST_READ_COLUMNS)


# Merge ------------------------------------------------------------------------------

class MergeApply(WritesAskForNothingBack):
    def test_one_lookup_and_one_match_write_for_all_pairs(self) -> None:
        def pair(eid: int, event_id: int):
            r = {"eid": eid, "society_id": 7}
            e = {"id": event_id, "status": "approved", "flags": [], "conflicts": {}, "reviewed_fields": []}
            return r, e, 0.95, {"club": "same club"}, merge.Change(event_id, eid, {"rubric_eid": eid})

        held = [{"id": 50, "rubric_eid": 11, "reviewed_by": None, "reviewed_fields": [], "status": "pending",
                 "highlighted": False, "highlighted_at": None}]
        db = FakeDb(lambda q: held if q.table == "events" and q.action == "select" else [])
        p = merge.Plan(date.today(), date.today(), {}, {}, {})
        p.merged = [pair(11, 1), pair(12, 2)]

        merge.apply(db, p)

        lookups = db.queries("events", "select")
        self.assertEqual(len(lookups), 1)
        self.assertEqual(lookups[0].first("in_")[1], ("rubric_eid", [11, 12]))
        self.assertEqual([q.first("eq")[1] for q in db.queries("events", "delete")], [("id", 50)])
        upserts = db.queries("event_matches", "upsert")
        self.assertEqual(len(upserts), 1)
        self.assertEqual([(m["rubric_eid"], m["event_id"], m["status"]) for m in upserts[0].calls[0][1][0]],
                         [(11, 1, "merged"), (12, 2, "merged")])
        self.assert_minimal(db)


# Weekly programs --------------------------------------------------------------------

class SeriesFields(unittest.TestCase):
    def test_listed_days_are_read_with_every_field_a_day_is_written_with(self) -> None:
        program = {"id": 1, "club_id": 2, "name": "Chess Night", "category": "social", "days": [3], "start_time": "18:00",
                   "end_time": "20:00", "location": "MUSC", "has_free_food": False, "food_description": None,
                   "cost": "free", "open_to_all": True, "description": None}
        written = set(series.event_row(program, date(2026, 12, 9)))
        read = {c.strip() for c in series.LISTED_FIELDS.split(",")}
        self.assertEqual(written - read, set())


if __name__ == "__main__":
    unittest.main()
