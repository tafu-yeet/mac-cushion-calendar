"""Repost merges: a club deleted a post and posted it again with a fix (a new room, a new time).

Without this, the repost's event waits in the review queue as a possible copy of
the published one, and the published one gets flagged because its post is gone.
Instead the published event takes the repost's reading and moves onto the new
post, keeping its id (so saves, reminders, calendar adds and its engagement
history stay with it), and the repost's own event is rejected as merged.

They merge only when all of these hold:
1. The old event is published and its post is deleted: the post row has
   deleted_at set (when there's no post row, the instagram_post_deleted flag
   stands in). A post that came back after being missed counts as there.
2. The new event is pending, from the same club, from a different post posted
   after the old post.
3. They're the same event: names match once lowercased and stripped of
   punctuation and emojis (similarity at least NAME_MATCH), on the same day in
   campus time. The time and room may differ; that's usually the fix.
4. Each is the other's only candidate: one published lookalike that day (from
   any earlier post, deleted or not) and one pending lookalike from a later post.
5. The repost's reading would have published on its own if it weren't a
   possible copy (auto_approve.blocker: confidence, the second model agreeing,
   no review notes, a start time). A shaky reading waits for a person instead.

Everything else stays in the review queue: an old post still up (it could be a
second session), another day, an old event that's pending or rejected.

The merge copies the repost's reading over the published event (fields a
person edited by hand stay, as everywhere in the worker), points it at the new
post, clears the deleted-post flag and its note, notes what changed, rejects
the repost's event, and logs it all in event_merges, in one transaction
(public.merge_repost). It runs right after a post's events are saved
(store.save_extraction) and right after a post is found deleted (run.py,
recheck.py), since either can happen first.

Usage (from worker/):
    python reposts.py            list the merges that would happen now
    python reposts.py --apply    make them
"""

from __future__ import annotations

import argparse
import re
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone

from supabase import Client

import auto_approve
from settings import LOCAL_TZ

NAME_MATCH = 0.85
DELETED_FLAG = "instagram_post_deleted"
# The note recheck.py adds with the flag; it goes when the flag does.
DELETED_NOTE = "The Instagram post about this event ("
EVENT_FIELDS = "*, posts(posted_at, deleted_at, extraction)"

# What the post's reading decides: always taken from the repost (post_id and checked_at move with it).
READING = (
    "post_id", "name", "event_type", "category", "tags", "cost", "price", "has_free_food", "food_description",
    "starts_at", "start_time_known", "ends_at", "location", "off_campus", "hosted_by", "open_to_all",
    "schedule_status", "confidence", "reason", "extracted", "model", "checked_at",
)
# Worked out after the reading (registration.py, communities.py): taken once the repost has them.
REGISTRATION = ("registration", "registration_where", "registration_url", "registration_note", "registration_checked_at")
COMMUNITIES = ("communities", "communities_checked_at")
# Left alone: the description, ticket link and sign-up from Rubric (merge.py), highlights, series,
# and everything about the event's own history (created, reviewed, auto-approved).

# What a visitor would notice, named in the merge note when it differs.
VISIBLE = (
    "name", "starts_at", "ends_at", "location", "has_free_food", "food_description", "cost", "price",
    "open_to_all", "hosted_by", "category", "event_type", "schedule_status", "off_campus", "registration",
)
TIMES = {"starts_at", "ends_at", "checked_at", "registration_checked_at", "communities_checked_at"}


@dataclass
class Merge:
    old_id: int
    new_id: int
    old_post: str
    new_post: str
    fields: list[str]  # copied from the repost's event
    changed: list[str]  # of VISIBLE, the ones that differ
    kept: list[str] = field(default_factory=list)  # edited by a person on the old event: left as they are
    old_note: str = ""
    new_note: str = ""


# Matching --------------------------------------------------------------------

def plain(name: str) -> str:
    """Lowercase letters and digits only: punctuation and emojis go, accents come off."""
    text = unicodedata.normalize("NFKD", (name or "").lower())
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text).split())


def similarity(a: str, b: str) -> float:
    """Dice coefficient over character pairs of the plain names: 1 when they match exactly."""
    x, y = plain(a), plain(b)
    if not x or not y:
        return 0.0
    if x == y:
        return 1.0

    def pairs(s: str) -> Counter[str]:
        return Counter(s[i : i + 2] for i in range(len(s) - 1))

    total = (len(x) - 1) + (len(y) - 1)
    return 2 * sum((pairs(x) & pairs(y)).values()) / total if total else 0.0


def _when(iso: str | None) -> datetime | None:
    return datetime.fromisoformat(iso) if iso else None


def local_day(iso: str | None) -> date | None:
    dt = _when(iso)
    return dt.astimezone(LOCAL_TZ).date() if dt else None


def _posted(e: dict) -> datetime | None:
    return _when((e.get("posts") or {}).get("posted_at"))


def post_deleted(e: dict) -> bool:
    """Whether the event's post is gone: the post row says so, or (with no post row) the flag does."""
    post = e.get("posts")
    if post is not None:
        return bool(post.get("deleted_at"))
    return DELETED_FLAG in (e.get("flags") or [])


def same_event(a: dict, b: dict) -> bool:
    day = local_day(a.get("starts_at"))
    return day is not None and day == local_day(b.get("starts_at")) and similarity(a["name"], b["name"]) >= NAME_MATCH


def _older(a: dict, b: dict) -> bool:
    """Whether a's post went up before b's (both from posts, different ones)."""
    pa, pb = _posted(a), _posted(b)
    return bool(a.get("post_id") and b.get("post_id") and a["post_id"] != b["post_id"] and pa and pb and pa < pb)


def old_candidates(new: dict, others: list[dict]) -> list[dict]:
    """Published lookalikes of `new` from the same club's earlier posts, deleted or not."""
    return [o for o in others if o["id"] != new["id"] and o["status"] == "approved" and o["club_id"] == new["club_id"]
            and _older(o, new) and same_event(o, new)]


def new_candidates(old: dict, others: list[dict]) -> list[dict]:
    """Pending lookalikes of `old` from the same club's later posts."""
    return [n for n in others if n["id"] != old["id"] and n["status"] == "pending" and n["club_id"] == old["club_id"]
            and _older(old, n) and same_event(old, n)]


def find_pair(event: dict, others: list[dict]) -> tuple[dict, dict] | str:
    """The (old, new) pair `event` belongs to, or why there isn't one. `others` are the same club's
    events that day (the event itself may be among them)."""
    if event["status"] == "pending":
        new = event
        olds = old_candidates(new, others)
        if len(olds) != 1:
            return f"{len(olds)} published lookalikes"
        old = olds[0]
    elif event["status"] == "approved":
        old = event
        news = new_candidates(old, others)
        if len(news) != 1:
            return f"{len(news)} pending lookalikes"
        new = news[0]
    else:
        return f"it's {event['status']}"
    if not post_deleted(old):
        return "the old post is still up"
    everyone = list({e["id"]: e for e in (old, new, *others)}.values())
    if [o["id"] for o in old_candidates(new, everyone)] != [old["id"]]:
        return "more than one published lookalike"
    if [n["id"] for n in new_candidates(old, everyone)] != [new["id"]]:
        return "more than one pending lookalike"
    return old, new


# Planning ----------------------------------------------------------------------

def _same(field_name: str, a, b) -> bool:
    if field_name in TIMES:
        return _when(a) == _when(b)
    return a == b


def plan(old: dict, new: dict, today: date) -> Merge:
    """What merging `new` into `old` copies and changes, and the notes it leaves."""
    edited = set(old.get("reviewed_fields") or [])
    kept = [f for f in READING if f in edited or (f == "start_time_known" and "starts_at" in edited)]
    fields = [f for f in READING if f not in kept]
    if new.get("registration") not in (None, "unknown"):
        (kept if "registration" in edited else fields).extend(REGISTRATION)
    if new.get("communities_checked_at"):
        (kept if "communities" in edited else fields).extend(COMMUNITIES)

    changed = [f for f in VISIBLE if f in fields and not _same(f, old.get(f), new.get(f))]
    if "starts_at" in fields and "starts_at" not in changed and old.get("start_time_known") != new.get("start_time_known"):
        changed.append("starts_at")
    note = (f"Auto-merged repost from post {new['post_id']} on {today.isoformat()}: "
            f"changed {', '.join(changed) if changed else 'nothing'}.")
    edits = [f for f in kept if f in VISIBLE]
    if edits:
        note += f" Kept the hand edits to {', '.join(edits)}."
    return Merge(
        old_id=old["id"], new_id=new["id"], old_post=old["post_id"], new_post=new["post_id"],
        fields=fields, changed=changed, kept=kept, old_note=note, new_note=f"Auto-merged into #{old['id']} (repost).",
    )


def merged(old: dict, new: dict, m: Merge) -> tuple[dict, dict]:
    """The two events after the merge, as public.merge_repost leaves them (for tests and dry runs)."""
    kept = {**old, **{f: new.get(f) for f in m.fields}}
    kept["flags"] = [f for f in old.get("flags") or [] if f != DELETED_FLAG]
    kept["review_notes"] = [n for n in old.get("review_notes") or [] if not n.startswith(DELETED_NOTE)] + [m.old_note]
    gone = {**new, "status": "rejected", "review_notes": [*(new.get("review_notes") or []), m.new_note]}
    return kept, gone


# Database ----------------------------------------------------------------------

def _load(sb: Client, event_id: int) -> dict | None:
    rows = sb.table("events").select(EVENT_FIELDS).eq("id", event_id).execute().data
    return rows[0] if rows else None


def _same_day(sb: Client, e: dict) -> list[dict]:
    day = local_day(e["starts_at"])
    start = datetime.combine(day, time(), LOCAL_TZ)
    return (
        sb.table("events").select(EVENT_FIELDS).eq("club_id", e["club_id"]).in_("status", ["approved", "pending"])
        .gte("starts_at", start.astimezone(timezone.utc).isoformat())
        .lt("starts_at", (start + timedelta(days=1)).astimezone(timezone.utc).isoformat())
        .execute().data
    )


def _ready(sb: Client, new: dict) -> str | None:
    """Why the repost's reading couldn't have published on its own (auto_approve.blocker), or None."""
    verified_by = ((new.get("posts") or {}).get("extraction") or {}).get("verified_by")
    return auto_approve.blocker(sb, new, verified_by, datetime.now(LOCAL_TZ).date())


def check(sb: Client, event_id: int, trigger: str, apply: bool = True) -> Merge | None:
    """Merges the event (either side of a repost) when the rules hold. Returns the merge, or None."""
    event = _load(sb, event_id)
    if not event or not event.get("starts_at") or event["status"] not in ("approved", "pending"):
        return None
    pair = find_pair(event, _same_day(sb, event))
    if isinstance(pair, str):
        return None
    old, new = pair
    if (why := _ready(sb, new)) is not None:
        print(f"  repost #{new['id']} looks like #{old['id']} but wasn't merged: {why}")
        return None
    m = plan(old, new, datetime.now(LOCAL_TZ).date())
    if apply:
        sb.rpc("merge_repost", {
            "p_old": old["id"], "p_new": new["id"], "p_fields": m.fields, "p_old_note": m.old_note,
            "p_new_note": m.new_note, "p_changed": m.changed, "p_trigger": trigger,
        }).execute()
        print(f"  merged repost #{new['id']} into #{old['id']} (post {m.new_post}): changed {', '.join(m.changed) or 'nothing'}")
    return m


def after_extraction(sb: Client, rows: list[dict]) -> list[Merge]:
    """Right after a post's events are saved: any still pending may be a repost."""
    return [m for r in rows if r.get("id") and r.get("status") == "pending" and (m := check(sb, r["id"], "extracted"))]


def after_posts_deleted(sb: Client, post_ids: list[str]) -> list[Merge]:
    """Right after posts are found deleted: their published events may have a repost waiting."""
    if not post_ids:
        return []
    events = sb.table("events").select("id").in_("post_id", post_ids).eq("status", "approved").execute().data
    return [m for e in events if (m := check(sb, e["id"], "post_deleted"))]


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Merge published events into the repost of their deleted post.")
    parser.add_argument("--apply", action="store_true", help="make the merges (otherwise just list them)")
    args = parser.parse_args()

    import store

    sb = store.connect()
    today = datetime.combine(datetime.now(LOCAL_TZ).date(), time(), LOCAL_TZ).astimezone(timezone.utc).isoformat()
    events = (
        sb.table("events").select("id, posts!inner(deleted_at)").eq("status", "approved")
        .not_.is_("posts.deleted_at", "null").gte("starts_at", today).execute().data
    )
    print(f"{len(events)} upcoming published event(s) whose post is deleted")
    merges = [m for e in events if (m := check(sb, e["id"], "manual", apply=args.apply))]
    for m in merges:
        print(f"  #{m.new_id} -> #{m.old_id}: changed {', '.join(m.changed) or 'nothing'}" + ("" if args.apply else " (not applied)"))
    print(f"{len(merges)} merge(s)" + ("" if args.apply else "; add --apply to make them"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
