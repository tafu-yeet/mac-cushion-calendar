"""Supabase reads and writes for the worker, using the secret key (bypasses RLS)."""

from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timedelta, timezone

from curl_cffi import requests
from postgrest import CountMethod, ReturnMethod
from postgrest import ReturnMethod
from supabase import Client, create_client

import auto_approve
import reposts
from clean import clean_food, clean_place
from extractors import FinalEvent, PostResult, Usage
from fetchers import Attempt, Post
from settings import (
    KEEP_IMAGES_DAYS, LOCAL_TZ, MAX_POST_AGE_DAYS, POST_IMAGE_BUCKET, QUIET_POLL_HOURS, SKIP_REELS, SLOW_POLL_HOURS,
    never_listed, require,
)

IMAGE_TIMEOUT_S = 30
# Ask the CDN for formats Claude accepts (no AVIF/HEIC).
IMAGE_ACCEPT = "image/jpeg,image/png,image/webp;q=0.9,*/*;q=0.5"
IMAGE_EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


def connect() -> Client:
    return create_client(require("SUPABASE_URL"), require("SUPABASE_SECRET_KEY"))


def now() -> datetime:
    return datetime.now(timezone.utc)


def pages(query_for_range, size: int = 1000) -> list[dict]:
    """Every row of a query, a page at a time (Supabase returns at most 1,000 rows a call).
    The query needs an order, so the pages don't overlap or skip rows."""
    rows, start = [], 0
    while True:
        page = query_for_range(start, start + size - 1).execute().data
        rows += page
        if len(page) < size:
            return rows
        start += size


# Clubs -------------------------------------------------------------------------

# What a run needs of a club: fetch_club, bio_links.update and logos.update (the bio links
# themselves are read per club, only when its bio is saved). Not "*": with its links and
# communities a club was about 1,150 bytes, read for every club 96 times a day; this is about 215.
CLUB_COLUMNS = "id, instagram_username, name, poll_interval_minutes, last_checked_at, logo_path, logo_at"

def due_clubs(sb: Client, username: str | None = None) -> list[dict]:
    """Active clubs whose polling interval has passed, or one club by username regardless.

    A club that hasn't posted in 30 days is checked every QUIET_POLL_HOURS, one
    that posted 1-3 times every SLOW_POLL_HOURS, the rest at their own interval.
    """
    if username:
        return sb.table("clubs").select(CLUB_COLUMNS).eq("instagram_username", username.lower()).execute().data
    clubs = pages(lambda a, b: sb.table("clubs").select(CLUB_COLUMNS).eq("active", True).order("id").range(a, b))
    since = (now() - timedelta(days=30)).isoformat()
    # A club's recent posts only decide it when its own interval has passed but the longest floor
    # hasn't: before that it isn't due whatever it posted, after that it is. Only those clubs' posts
    # are counted, instead of every post of the month (about 4,300 rows) every run.
    longest = timedelta(hours=max(QUIET_POLL_HOURS, SLOW_POLL_HOURS))
    unsure = [
        c["id"] for c in clubs if c["last_checked_at"]
        and timedelta(minutes=c["poll_interval_minutes"]) <= now() - datetime.fromisoformat(c["last_checked_at"]) < longest
    ]
    recent: Counter[int] = Counter()
    for i in range(0, len(unsure), 200):
        ids = unsure[i:i + 200]
        recent.update(p["club_id"] for p in pages(lambda a, b: sb.table("posts").select("club_id").in_("club_id", ids)
                                                  .gte("posted_at", since).order("id").range(a, b)))

    def interval(club: dict) -> int:
        n = recent[club["id"]]
        floor = QUIET_POLL_HOURS * 60 if n == 0 else SLOW_POLL_HOURS * 60 if n <= 3 else 0
        return max(club["poll_interval_minutes"], floor)

    return [
        c for c in clubs
        if c["last_checked_at"] is None
        or datetime.fromisoformat(c["last_checked_at"]) + timedelta(minutes=interval(c)) <= now()
    ]


def mark_checked(sb: Client, club_id: int, followers: int | None = None) -> None:
    update = {"last_checked_at": now().isoformat()}
    if followers is not None:
        update |= {"followers": followers, "followers_at": update["last_checked_at"]}
    sb.table("clubs").update(update, returning=ReturnMethod.minimal).eq("id", club_id).execute()


def log_attempt(sb: Client, club_id: int, a: Attempt) -> None:
    sb.table("fetch_logs").insert({
        "club_id": club_id,
        "username": a.username,
        "backend": a.backend,
        "attempt": a.attempt,
        "http_status": a.http_status,
        "outcome": a.outcome,
        "response_bytes": a.response_bytes,
        "via": a.via,
        "detail": a.detail[:1000],
    }, returning=ReturnMethod.minimal).execute()


# Posts -------------------------------------------------------------------------

def newest_post_time(sb: Client, club_id: int) -> datetime | None:
    rows = (
        sb.table("posts").select("posted_at").eq("club_id", club_id)
        .order("posted_at", desc=True).limit(1).execute().data
    )
    return datetime.fromisoformat(rows[0]["posted_at"]) if rows else None


def insert_new_posts(sb: Client, club_id: int, posts: list[Post], backend: str) -> list[dict]:
    """Store posts whose ids aren't stored yet and return the inserted rows.

    Posts older than MAX_POST_AGE_DAYS are stored as "skipped" so they never
    reach Claude (a newly added club's first fetch includes old posts), and so
    are reels unless SKIP_REELS is off.
    """
    if not posts:
        return []
    ids = [p.id for p in posts]
    known = {r["id"] for r in sb.table("posts").select("id").in_("id", ids).execute().data}
    cutoff = now() - timedelta(days=MAX_POST_AGE_DAYS)
    rows = [
        {
            "id": p.id,
            "club_id": club_id,
            "username": p.username,
            "shortcode": p.shortcode,
            "caption": p.caption,
            "posted_at": p.posted_at.isoformat(),
            "image_url": p.image_url,
            "permalink": p.permalink,
            "media_type": p.media_type,
            "fetched_via": backend,
            "extraction_status": "skipped" if p.posted_at < cutoff or (SKIP_REELS and p.is_video) else "pending",
            "raw": p.raw,
        }
        for p in posts
        if p.id not in known
    ]
    if not rows:
        return []
    sb.table("posts").insert(rows, returning=ReturnMethod.minimal).execute()
    # The rows as sent, not as returned (each returned row carried its raw Instagram data back), except
    # the status: a database trigger skips posts over 7 days old, so read that back, about 40 bytes a row.
    status = {r["id"]: r["extraction_status"] for r in
              sb.table("posts").select("id, extraction_status").in_("id", [r["id"] for r in rows]).execute().data}
    return [r | {"extraction_status": status.get(r["id"], r["extraction_status"])} for r in rows]


PINNED_MAX = 3  # a profile can pin up to three posts, shown first whatever their age


def mark_missing_posts(sb: Client, club_id: int, posts: list[Post]) -> tuple[list[str], list[str]]:
    """Note stored posts that have gone from the club's profile (deleted or archived),
    and clear the note on any that came back. Returns (gone, back) post ids.

    The profile page shows the newest posts plus any pinned ones, unflagged, so
    only stored posts newer than the fetched ones (leaving out the three oldest
    fetched, which may be pinned) can be judged. The event a post announced is
    kept either way: a deleted post doesn't mean a cancelled event.
    """
    if len(posts) <= PINNED_MAX + 1:
        return [], []
    times = sorted((p.posted_at for p in posts), reverse=True)
    cutoff = times[len(times) - 1 - PINNED_MAX]
    fetched = {p.id for p in posts}
    stored = (
        sb.table("posts").select("id, deleted_at").eq("club_id", club_id)
        .gt("posted_at", cutoff.isoformat()).execute().data
    )
    gone = [r["id"] for r in stored if r["id"] not in fetched and not r["deleted_at"]]
    back = [r["id"] for r in sb.table("posts").select("id").in_("id", list(fetched)).not_.is_("deleted_at", "null").execute().data]
    if gone:
        sb.table("posts").update({"deleted_at": now().isoformat()}, returning=ReturnMethod.minimal).in_("id", gone).execute()
    if back:
        sb.table("posts").update({"deleted_at": None}, returning=ReturnMethod.minimal).in_("id", back).execute()
    return gone, back


def _caption_words(text: str | None) -> str:
    return re.sub(r"[\W_]+", "", (text or "").lower())


def _same_caption(a: str | None, b: str | None) -> bool:
    """Captions with the same letters and digits. The profile page sometimes adds a
    trailing '". ', re-wraps lines or swaps spaces from one fetch to the next, and an
    edit to punctuation or emoji alone can't move a date, time or place."""
    return _caption_words(a) == _caption_words(b)


def update_captions(sb: Client, posts: list[Post]) -> list[dict]:
    """Save captions a club edited since we stored the post, keeping the old one.
    Returns the changed posts (id, club_id, caption, previous_caption, permalink)."""
    if not posts:
        return []
    fetched = {p.id: p for p in posts}
    stored = sb.table("posts").select("id, club_id, caption, permalink").in_("id", list(fetched)).execute().data
    changed = []
    for row in stored:
        new = fetched[row["id"]].caption
        if new is None or _same_caption(new, row["caption"]):
            continue
        sb.table("posts").update({
            "caption": new, "previous_caption": row["caption"], "caption_changed_at": now().isoformat(),
        }, returning=ReturnMethod.minimal).eq("id", row["id"]).execute()
        changed.append(row | {"caption": new, "previous_caption": row["caption"]})
    return changed


def mark_seen(sb: Client, post_ids: list[str]) -> None:
    """The events of posts just seen on Instagram were checked now ("Last checked" on the event page)."""
    if post_ids:
        sb.table("events").update({"checked_at": now().isoformat()}, returning=ReturnMethod.minimal) \
            .in_("post_id", post_ids).gte("starts_at", (now() - timedelta(days=1)).isoformat()).execute()


def mark_rubric_seen(sb: Client) -> None:
    """Events listed on Rubric in the sync just done were checked now."""
    from rubric import fetch_all  # rubric imports store's neighbours; keep the import local

    recent = (now() - timedelta(hours=2)).isoformat()
    eids = [r["eid"] for r in fetch_all(lambda a, b: sb.table("rubric_events").select("eid").is_("missing_since", "null")
                                        .gte("last_seen_at", recent).range(a, b))]
    for i in range(0, len(eids), 200):
        sb.table("events").update({"checked_at": now().isoformat()}, returning=ReturnMethod.minimal) \
            .in_("rubric_eid", eids[i:i + 200]).gte("starts_at", (now() - timedelta(days=1)).isoformat()).execute()


def flag_event(sb: Client, event_id: int, flag: str, note: str | None = None) -> bool:
    """Flags an event for review (admin "Needs a look"), with a note; returns whether it was flagged.
    A flag a person dismissed for this event ("flag:<name>" in reviewed_fields) isn't raised again."""
    e = sb.table("events").select("flags, review_notes, reviewed_fields").eq("id", event_id).single().execute().data
    if f"flag:{flag}" in (e["reviewed_fields"] or []):
        return False
    flags, notes = e["flags"] or [], e["review_notes"] or []
    update = {}
    if flag not in flags:
        update["flags"] = sorted({*flags, flag})
    if note and note not in notes:
        update["review_notes"] = [*notes, note]
    if update:
        sb.table("events").update(update, returning=ReturnMethod.minimal).eq("id", event_id).execute()
    return "flags" in update


def save_image(sb: Client, post: dict) -> str | None:
    """Download the post image straight from the CDN (no proxy) into storage."""
    if not post["image_url"]:
        return None
    resp = requests.get(
        post["image_url"], impersonate="chrome", headers={"Accept": IMAGE_ACCEPT}, timeout=IMAGE_TIMEOUT_S
    )
    resp.raise_for_status()
    content_type = resp.headers.get("content-type", "").split(";")[0].strip() or "image/jpeg"
    path = f"{post['username']}/{post['id']}.{IMAGE_EXTENSIONS.get(content_type, 'bin')}"
    sb.storage.from_(POST_IMAGE_BUCKET).upload(
        path, resp.content, {"content-type": content_type, "upsert": "true"}
    )
    sb.table("posts").update({"image_path": path}, returning=ReturnMethod.minimal).eq("id", post["id"]).execute()
    return path


def load_image(sb: Client, path: str) -> bytes:
    return sb.storage.from_(POST_IMAGE_BUCKET).download(path)


def prune_images(sb: Client, limit: int = 500) -> int:
    """Delete the images of read posts whose events all ended over KEEP_IMAGES_DAYS ago
    (or that announced none); they're only needed for reading and review. Returns the count."""
    cutoff = (now() - timedelta(days=KEEP_IMAGES_DAYS)).isoformat()
    rows = (
        sb.table("posts").select("id, image_path, events(starts_at, ends_at, status)")
        .not_.is_("image_path", "null").neq("extraction_status", "pending").lt("posted_at", cutoff)
        .limit(limit).execute().data
    )
    done = [
        r for r in rows
        if all(e["status"] != "pending" and (e["ends_at"] or e["starts_at"] or "") < cutoff for e in r["events"])
    ]
    for i in range(0, len(done), 100):
        chunk = done[i : i + 100]
        sb.storage.from_(POST_IMAGE_BUCKET).remove([r["image_path"] for r in chunk])
        sb.table("posts").update({"image_path": None}, returning=ReturnMethod.minimal).in_("id", [r["id"] for r in chunk]).execute()
    return len(done)


# Extraction --------------------------------------------------------------------

# What reading a post uses: run.extract_post, batch_reader (post_input, read_check, finish) and
# save_extraction. Not "*": raw, extraction and the rest made a post about 3.3 KB.
POST_READ_COLUMNS = "id, club_id, username, posted_at, caption, image_path, permalink, first_pass, clubs(name)"


def count_posts(query) -> int:
    """How many rows a posts query matches, without downloading any (a HEAD request)."""
    return query.execute().count or 0


def pending_posts(sb: Client, limit: int) -> list[dict]:
    """Posts waiting to be read one call at a time: not out in a batch, nor waiting for a batch check."""
    def waiting(*columns: str, **kw):
        return (sb.table("posts").select(*columns, **kw).eq("extraction_status", "pending")
                .is_("read_batch", "null").is_("first_pass", "null"))

    if not count_posts(waiting("id", count=CountMethod.exact, head=True)):
        return []
    return waiting(POST_READ_COLUMNS).order("posted_at").limit(limit).execute().data


def posts_with_upcoming_unreviewed_events(sb: Client) -> list[dict]:
    """Posts with a pending event from today on, read before events had a category, and nothing reviewed yet.

    So re-reading them loses no decision, and a run that stops partway can be repeated.
    """
    today = datetime.now(LOCAL_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    upcoming = (
        sb.table("events").select("post_id").eq("status", "pending").is_("extracted->>category", "null")
        .gte("starts_at", today.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")).execute().data
    )
    ids = sorted({e["post_id"] for e in upcoming})
    if not ids:
        return []
    reviewed = {e["post_id"] for e in sb.table("events").select("post_id").in_("post_id", ids).neq("status", "pending").execute().data}
    keep = [i for i in ids if i not in reviewed]
    return sb.table("posts").select(POST_READ_COLUMNS).in_("id", keep).order("posted_at").execute().data if keep else []


def save_extraction(sb: Client, post: dict, result: PostResult) -> list[dict]:
    """Save the post's events, each decided by auto_approve (published, rejected as a
    copy, or pending for review), and mark the post done. Returns the event rows.
    """
    # Re-running a post replaces its unreviewed events instead of duplicating them.
    sb.table("events").delete(returning=ReturnMethod.minimal).eq("post_id", post["id"]).eq("status", "pending").execute()
    # A program a club asked us to stop listing never comes out of any post (settings.NEVER_LIST).
    rows = [r for r in (_event_row(post, fe) for fe in result.events) if not never_listed(r["name"], r["food_description"])]
    # Each is compared with events already saved, not with this post's others (the model split those).
    club_name = (post.get("clubs") or {}).get("name", "")
    replaced: list[tuple[int, str]] = []
    for row in rows:
        decision = auto_approve.review(sb, row, result.verified_by, club_name, post["posted_at"])
        row["decision"] = decision.reason or "published"
        replaced += decision.reject_others
    saved: list[dict] = []
    if rows:
        saved = sb.table("events").insert([{k: v for k, v in row.items() if k != "decision"} for row in rows]).execute().data
    for event_id, note in replaced:  # older copies this post's events replace
        auto_approve.reject(sb, event_id, note)
    extraction = {"is_event": result.is_event, "reason": result.reason, "model": result.first_model,
                  "verified_by": result.verified_by, "settled_by": result.settled_by}
    if result.verified_by:
        extraction["first_pass"] = result.first_pass.model_dump(mode="json")
    sb.table("posts").update({
        "extraction_status": "done",
        "extraction": extraction,
        "extraction_error": None,
        "extracted_at": now().isoformat(),
    }, returning=ReturnMethod.minimal).eq("id", post["id"]).execute()
    # A repost of a published event whose post was deleted takes that event's place (reposts.py).
    try:
        reposts.after_extraction(sb, saved)
    except Exception as e:  # noqa: BLE001 - the events are saved either way; a person can merge it
        print(f"  post {post['id']}: repost check failed ({type(e).__name__}: {e})")
    return rows


def log_usage(sb: Client, post_id: str, usage: Usage, purpose: str = "extract") -> None:
    cost = usage.cost_usd
    sb.table("llm_usage").insert({
        "post_id": post_id,
        "purpose": purpose,
        "model": usage.model,
        "stop_reason": usage.stop_reason,
        "input_tokens": usage.input_tokens,
        "output_tokens": usage.output_tokens,
        "cache_creation_input_tokens": usage.cache_creation_input_tokens,
        "cache_read_input_tokens": usage.cache_read_input_tokens,
        "cost_usd": round(cost, 6) if cost is not None else None,
    }, returning=ReturnMethod.minimal).execute()


def reset_failed_extractions(sb: Client) -> int:
    return (
        sb.table("posts").update({"extraction_status": "pending", "extraction_error": None},
                                 count=CountMethod.exact, returning=ReturnMethod.minimal)
        .eq("extraction_status", "failed").execute().count or 0
    )


def mark_extraction_failed(sb: Client, post_id: str, error: str) -> None:
    sb.table("posts").update({
        "extraction_status": "failed",
        "extraction_error": error[:1000],
        "extracted_at": now().isoformat(),
    }, returning=ReturnMethod.minimal).eq("id", post_id).execute()


def _event_row(post: dict, fe: FinalEvent) -> dict:
    e = fe.event
    return {
        "post_id": post["id"],
        "club_id": post["club_id"],
        "status": "pending",
        # Every row in one insert needs the same keys, so these are always present.
        "auto_approved": False,
        "reviewed_at": None,
        "name": e.event_name,
        "event_type": e.event_type.strip().lower() or "other",
        "category": e.category,
        "tags": [t.strip().lower() for t in e.tags if t.strip()],
        "cost": e.cost,
        "price": e.price if e.cost == "paid" else None,
        "has_free_food": e.has_free_food,
        "food_description": clean_food(e.food_description),
        "starts_at": _localized(e.start),
        "start_time_known": e.start_time_known,
        "ends_at": _localized(e.end),
        "location": clean_place(e.location),
        "off_campus": e.off_campus,
        "hosted_by": e.hosted_by,
        "open_to_all": e.open_to_all,
        "schedule_status": e.schedule_status,
        "confidence": min(max(e.confidence, 0.0), 1.0),
        "reason": e.reason,
        "review_notes": fe.notes,
        "extracted": e.model_dump(mode="json"),
        "model": fe.model,
    }


def _localized(dt: datetime | None) -> str | None:
    """ISO string; a datetime without an offset is taken as campus local time."""
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=LOCAL_TZ)).isoformat()
