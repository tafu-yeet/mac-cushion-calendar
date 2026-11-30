"""Repost merges (reposts.py), starting from a real one.

Run from worker/:  python -m unittest discover -s tests
"""

from __future__ import annotations

import copy
import unittest
from datetime import date

import reposts

OLD_POST = "4039278688817384194"  # macengfirstyears, Nov 26: Jeopardy Night in JHE A101, since deleted
NEW_POST = "4040569282571486519"  # Nov 28: the same post with the room changed to BSB 106
DELETED_NOTE = (
    "The Instagram post about this event (https://www.instagram.com/p/DgOZpEDxAsC/) was deleted or is "
    "unavailable; it may be cancelled. Check with the club."
)
HOLD_NOTE = (
    "Not published automatically: it may be “First Year Jeopardy Night” (#3777, approved), but in another room. "
    "Reject this one if it's the same event."
)


def reading(location: str, tags: list[str], confidence: float, reason: str) -> dict:
    return {
        "end": None, "cost": "free", "tags": tags, "price": None, "start": "2026-12-03T18:30:00-05:00", "reason": reason,
        "category": "social", "location": location, "hosted_by": "MES First Year Council", "confidence": confidence,
        "event_name": "First Year Jeopardy Night", "event_type": "social", "off_campus": False, "open_to_all": False,
        "has_free_food": True, "schedule_status": "scheduled", "food_description": "pizza and snacks", "start_time_known": True,
    }


def event(**fields) -> dict:
    base = {
        "club_id": 351, "status": "approved", "name": "First Year Jeopardy Night", "event_type": "social", "category": "social",
        "has_free_food": True, "food_description": "pizza and snacks", "starts_at": "2026-12-03T23:30:00+00:00", "ends_at": None,
        "start_time_known": True, "open_to_all": False, "hosted_by": "MES First Year Council", "cost": "free", "price": None,
        "source": "instagram", "off_campus": False, "schedule_status": "scheduled", "registration": "unknown",
        "registration_where": None, "registration_url": None, "registration_note": None, "communities": [],
        "model": "claude-sonnet-5-5", "flags": [], "review_notes": [], "reviewed_fields": [], "highlighted": False,
        "description": None, "ticket_url": None, "rubric_eid": None,
    }
    return {**base, **fields}


# #3777 and #3832 as they were before the hand merge on Nov 30.
OLD = event(
    id=3777, post_id=OLD_POST, location="JHE A101 (John Hodgins Engineering Building)",
    tags=["jeopardy", "trivia", "first year", "engineering", "games"], confidence=0.9,
    reason="Caption says FREE pizza and snacks are provided; the flyer says it is open to all first years in Eng, so it is restricted to first-year engineering students.",
    extracted=reading("JHE A101 (John Hodgins Engineering Building)", ["jeopardy", "trivia", "first year", "engineering", "games"], 0.9, "old reading"),
    created_at="2026-11-28T02:27:20.378877+00:00", auto_approved=True,
    registration_checked_at="2026-11-28T02:27:34.945701+00:00", checked_at="2026-11-28T11:11:59.011302+00:00",
    communities_checked_at="2026-11-28T02:27:36.927588+00:00",
    flags=["instagram_post_deleted"], review_notes=[DELETED_NOTE],
    posts={"posted_at": "2026-11-27T00:32:44.512+00:00", "deleted_at": "2026-11-29T02:10:47.081741+00:00"},
)
NEW = event(
    id=3832, post_id=NEW_POST, status="pending", location="BSB 106 (Burke Science Building)",
    tags=["jeopardy", "trivia", "engineering", "first year", "study"], confidence=0.93,
    reason="Caption says FREE pizza and snacks are provided; the flyer limits it to first years in Eng, so it is not open to all.",
    extracted=reading("BSB 106 (Burke Science Building)", ["jeopardy", "trivia", "engineering", "first year", "study"], 0.93, "new reading"),
    created_at="2026-11-29T02:42:40.126231+00:00", auto_approved=False,
    registration_checked_at="2026-11-29T02:42:55.209673+00:00", checked_at="2026-11-29T02:42:40.126231+00:00",
    communities_checked_at="2026-11-29T02:42:58.536755+00:00",
    review_notes=[HOLD_NOTE],
    posts={"posted_at": "2026-11-28T19:16:55.277+00:00", "deleted_at": None},
)
# What the hand merge left (from the database, Nov 30): the published event on the new post in BSB 106.
HAND_MERGED = {
    3777: {"status": "approved", "post_id": NEW_POST, "location": "BSB 106 (Burke Science Building)",
           "name": "First Year Jeopardy Night", "starts_at": "2026-12-03T23:30:00+00:00", "ends_at": None,
           "has_free_food": True, "food_description": "pizza and snacks", "open_to_all": False, "flags": []},
    3832: {"status": "rejected"},
}
TODAY = date(2026, 11, 29)


def fresh() -> tuple[dict, dict]:
    return copy.deepcopy(OLD), copy.deepcopy(NEW)


class JeopardyNight(unittest.TestCase):
    """The real repost: same name, same day and time, room JHE A101 -> BSB 106."""

    def test_found_from_either_side(self):
        old, new = fresh()
        # Read after the old post was found deleted (what happened), or found deleted after the repost was read.
        self.assertEqual(reposts.find_pair(new, [old, new]), (old, new))
        self.assertEqual(reposts.find_pair(old, [old, new]), (old, new))

    def test_merge_matches_the_hand_merge(self):
        old, new = fresh()
        m = reposts.plan(old, new, TODAY)
        self.assertEqual(m.changed, ["location"])
        kept, gone = reposts.merged(old, new, m)
        for f, value in HAND_MERGED[3777].items():
            self.assertEqual(kept[f], value, f)
        self.assertEqual(gone["status"], HAND_MERGED[3832]["status"])
        # Same id, and its history stays: created, auto-approved, never highlighted by the merge.
        self.assertEqual((kept["id"], kept["created_at"], kept["auto_approved"]), (3777, OLD["created_at"], True))

    def test_notes(self):
        old, new = fresh()
        kept, gone = reposts.merged(old, new, reposts.plan(old, new, TODAY))
        self.assertEqual(kept["review_notes"], [f"Auto-merged repost from post {NEW_POST} on 2026-11-29: changed location."])
        self.assertEqual(gone["review_notes"], [HOLD_NOTE, "Auto-merged into #3777 (repost)."])

    def test_takes_the_reposts_reading(self):
        old, new = fresh()
        m = reposts.plan(old, new, TODAY)
        kept, _ = reposts.merged(old, new, m)
        self.assertEqual(kept["extracted"]["location"], "BSB 106 (Burke Science Building)")
        self.assertEqual((kept["confidence"], kept["tags"]), (0.93, NEW["tags"]))
        self.assertIn("communities", m.fields)  # worked out for the repost
        self.assertNotIn("registration", m.fields)  # the repost's is unknown: the old one's stays
        for f in ("id", "status", "club_id", "created_at", "flags", "review_notes", "highlighted", "description", "rubric_eid"):
            self.assertNotIn(f, m.fields)


class Rules(unittest.TestCase):
    def test_old_post_still_up(self):
        old, new = fresh()
        old["posts"]["deleted_at"] = None
        self.assertEqual(reposts.find_pair(new, [old, new]), "the old post is still up")
        self.assertEqual(reposts.find_pair(old, [old, new]), "the old post is still up")

    def test_flag_counts_only_without_a_post_row(self):
        old, new = fresh()
        old["posts"]["deleted_at"] = None  # it came back; the flag is left from before
        self.assertFalse(reposts.post_deleted(old))
        del old["posts"]
        self.assertTrue(reposts.post_deleted(old))

    def test_another_day(self):
        old, new = fresh()
        new["starts_at"] = "2026-12-04T23:30:00+00:00"
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)

    def test_same_day_in_toronto_not_utc(self):
        old, new = fresh()
        new["starts_at"] = "2026-12-04T04:30:00+00:00"  # 11:30 PM Dec 3 in Toronto, Dec 4 in UTC
        self.assertEqual(reposts.find_pair(new, [old, new]), (old, new))
        new["starts_at"] = "2026-12-04T05:30:00+00:00"  # 12:30 AM Dec 4 in Toronto
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)

    def test_time_may_change(self):
        old, new = fresh()
        new["starts_at"] = "2026-12-04T01:00:00+00:00"  # 8 PM instead of 6:30, same day
        m = reposts.plan(old, new, TODAY)
        self.assertEqual(reposts.find_pair(new, [old, new]), (old, new))
        self.assertEqual(m.changed, ["starts_at", "location"])

    def test_old_event_not_published(self):
        for status in ("pending", "rejected"):
            old, new = fresh()
            old["status"] = status
            self.assertIsInstance(reposts.find_pair(new, [old, new]), str, status)
            self.assertIsInstance(reposts.find_pair(old, [old, new]), str, status)

    def test_new_event_not_pending(self):
        old, new = fresh()
        new["status"] = "approved"
        self.assertIsInstance(reposts.find_pair(old, [old, new]), str)

    def test_same_post_or_older_post(self):
        old, new = fresh()
        new["post_id"] = OLD_POST
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)
        old, new = fresh()
        new["posts"]["posted_at"] = "2026-11-26T00:00:00+00:00"  # before the old post
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)

    def test_another_club(self):
        old, new = fresh()
        new["club_id"] = 352
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)

    def test_two_candidates_on_either_side(self):
        old, new = fresh()
        second_old = {**copy.deepcopy(OLD), "id": 3778, "post_id": "111", "starts_at": "2026-12-04T01:30:00+00:00"}
        self.assertEqual(reposts.find_pair(new, [old, second_old, new]), "2 published lookalikes")
        second_new = {**copy.deepcopy(NEW), "id": 3833, "post_id": "222"}
        self.assertEqual(reposts.find_pair(old, [old, new, second_new]), "2 pending lookalikes")
        # Found from the old side, the repost still has to have only one published lookalike.
        self.assertEqual(reposts.find_pair(old, [old, second_old, new]), "more than one published lookalike")

    def test_names(self):
        self.assertEqual(reposts.similarity("🎉 First-Year JEOPARDY Night!!", "First Year Jeopardy Night"), 1.0)
        self.assertGreaterEqual(reposts.similarity("First Year Jeopardy Night", "First Years Jeopardy Night"), reposts.NAME_MATCH)
        self.assertLess(reposts.similarity("First Year Jeopardy Night", "Jeopardy Night"), reposts.NAME_MATCH)
        self.assertLess(reposts.similarity("First Year Jeopardy Night", "Second Year Jeopardy Night"), reposts.NAME_MATCH)
        old, new = fresh()
        new["name"] = "Jeopardy Night"
        self.assertIsInstance(reposts.find_pair(new, [old, new]), str)

    def test_hand_edits_stay(self):
        old, new = fresh()
        old["reviewed_fields"] = ["location"]
        m = reposts.plan(old, new, TODAY)
        kept, _ = reposts.merged(old, new, m)
        self.assertEqual(kept["location"], OLD["location"])
        self.assertEqual(kept["post_id"], NEW_POST)
        self.assertEqual(m.changed, [])
        self.assertEqual(m.old_note, f"Auto-merged repost from post {NEW_POST} on 2026-11-29: changed nothing. Kept the hand edits to location.")


if __name__ == "__main__":
    unittest.main()
