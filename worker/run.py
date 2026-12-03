"""One worker cycle: fetch clubs that are due, store new posts and images, extract events.

Run it on a schedule (for example every 15 minutes). Each club is fetched only
once its polling interval has passed. Confident events that both models read
the same way are published (auto_approve.py); the rest land in the review
queue as "pending". Every LLM call is logged to llm_usage (see usage.py for
totals); EXTRACTOR picks Claude or Gemini.

Usage (from worker/):
    python run.py                  # one full cycle
    python run.py --club USERNAME  # fetch this club now, even if it isn't due
    python run.py --no-extract     # fetch and store only
    python run.py --extract-only   # only process posts waiting for extraction
    python run.py --read-now       # read waiting posts with direct calls, not in a batch (catching up)
    python run.py --retry-failed   # also re-queue posts whose extraction failed
    python run.py --reread-upcoming  # re-read posts behind upcoming, unreviewed events
    python run.py --log-dir logs   # scheduled runs: append output to logs/YYYY-MM-DD.log

Each full cycle also syncs Rubric (rubric.py, at most hourly) and merges it with
the Instagram events (merge.py, every cycle); RUBRIC_MERGE=apply saves the merge.

Each fetch also saves captions a club edited and flags events a new post says
are off; once a day every event in the next two weeks has its post checked
again (recheck.py). While a club has a highlighted event coming up, its fetch
also saves its profile picture for the site (logos.py). Registration (required, recommended, drop in) is judged for
new and changed events (registration.py).
"""

from __future__ import annotations

import argparse
import random
import sys
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

from curl_cffi.requests.exceptions import RequestException
from storage3.exceptions import StorageException
from supabase import Client

import auto_approve
import batch_reader
import bio_links
import communities
import logos
import merge
import recheck
import registration
import reposts
import rubric
import series
import store
from extractors import ExtractionError, ExtractorUnavailable, TwoStageExtractor, Usage, new_pipeline
from fetchers import Attempt, FetchError, fetch_posts, print_attempt
from settings import (
    EXTRACTOR, LOCAL_TZ, MAX_EXTRACTIONS_PER_RUN, READ_MODE, RUBRIC_ENABLED, RUBRIC_EVERY_MINUTES, RUBRIC_MERGE, WORKER_DIR,
)

CLUB_DELAY_S = (5.0, 15.0)
LOG_KEEP_DAYS = 14


def log_to_daily_file(folder: Path) -> None:
    """Send all output (including tracebacks) to folder/YYYY-MM-DD.log and drop old logs."""
    folder.mkdir(parents=True, exist_ok=True)
    cutoff = time.time() - LOG_KEEP_DAYS * 24 * 60 * 60
    for old in folder.glob("*.log"):
        if old.stat().st_mtime < cutoff:
            old.unlink()
    log = open(folder / f"{datetime.now():%Y-%m-%d}.log", "a", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = log


def fetch_club(sb: Client, club: dict) -> None:
    username = club["instagram_username"]

    def on_attempt(a: Attempt) -> None:
        print_attempt(a)
        store.log_attempt(sb, club["id"], a)

    try:
        result = fetch_posts(username, since=store.newest_post_time(sb, club["id"]), on_attempt=on_attempt)
    except FetchError as e:
        print(f"  @{username}: fetch failed ({e})")
        store.mark_checked(sb, club["id"])
        return

    new_rows = store.insert_new_posts(sb, club["id"], result.posts, result.backend)
    try:
        bio_links.update(sb, club, result.bio_links)  # the bio's links, and its Linktree page's at most daily
    except Exception as e:  # noqa: BLE001 - the links are a bonus; the posts matter
        print(f"  @{username}: couldn't save bio links ({type(e).__name__}: {e})")
    try:
        if path := logos.update(sb, club, result.profile_pic):  # only for clubs with a highlighted event coming up
            print(f"  @{username}: saved its logo ({path})")
    except Exception as e:  # noqa: BLE001 - the logo is a bonus; the posts matter
        print(f"  @{username}: couldn't save its logo ({type(e).__name__}: {e})")
    edited = store.update_captions(sb, result.posts)
    store.mark_seen(sb, [p.id for p in result.posts])
    if edited:
        print(f"  @{username}: {len(edited)} caption(s) edited since we stored them")
    for event_id, note in recheck.scan(sb, club, new_rows + edited):
        print(f"  flagged #{event_id}: {note}")
    for row in recheck.read_updates(sb, new_rows):
        print(f"  post {row['id']} mentions a cancellation or reschedule: read it even though it's a {row['media_type'] or 'skipped post'}")
    if result.backend == "primary":  # the profile page's fixed dozen; Apify returns a different set
        gone, back = store.mark_missing_posts(sb, club["id"], result.posts)
        if gone or back:
            print(f"  @{username}: {len(gone)} post(s) gone from the profile, {len(back)} back")
        try:
            reposts.after_posts_deleted(sb, gone)  # a repost already read takes the deleted post's event's place
        except Exception as e:  # noqa: BLE001 - the daily recheck flags the event for a person instead
            print(f"  @{username}: repost check failed ({type(e).__name__}: {e})")
    to_extract = [row for row in new_rows if row["extraction_status"] == "pending"]
    for row in to_extract:
        try:
            store.save_image(sb, row)
        except (RequestException, StorageException) as e:
            # Extraction still runs on the caption alone.
            print(f"  image download failed for post {row['id']}: {e}")
    store.mark_checked(sb, club["id"], result.followers)
    print(
        f"  @{username}: {len(result.posts)} posts via {result.backend}, "
        f"{len(new_rows)} new, {len(to_extract)} queued for extraction"
    )


def extract_pending(sb: Client, limit: int) -> None:
    rows = store.pending_posts(sb, limit)
    if not rows:
        print("No posts waiting for extraction.")
        return
    pipeline = new_pipeline()
    used: list[Usage] = []
    try:
        for row in rows:
            if not extract_post(sb, pipeline, row, used):
                break
    finally:
        print_usage_total(used)


def reread_upcoming(sb: Client) -> None:
    rows = store.posts_with_upcoming_unreviewed_events(sb)
    print(f"{len(rows)} post(s) to re-read")
    pipeline = new_pipeline()
    used: list[Usage] = []
    try:
        for row in rows:
            if not extract_post(sb, pipeline, row, used):
                break
    finally:
        print_usage_total(used)


def extract_post(sb: Client, pipeline: TwoStageExtractor, row: dict, used: list[Usage]) -> bool:
    """Extract one post and queue its events. Returns False if the LLM API is unavailable."""
    image = None
    if row["image_path"]:
        try:
            image = store.load_image(sb, row["image_path"])
        except StorageException as e:
            print(f"  could not load image for post {row['id']}: {e}")

    try:
        result = pipeline.extract(
            club_name=row["clubs"]["name"],
            username=row["username"],
            posted_at=datetime.fromisoformat(row["posted_at"]),
            caption=row["caption"],
            image=image,
        )
    except ExtractorUnavailable as e:
        # Affects every post (outage, rate limit, bad key), so don't mark this one failed.
        print(f"{e}; leaving the remaining posts for the next run.")
        return False
    except ExtractionError as e:
        tokens = ""
        if e.usage:
            record_usage(sb, row["id"], e.usage, used, "extract")
            tokens = f"; {describe(e.usage)}"
        print(f"  post {row['id']}: extraction failed ({e}{tokens})")
        store.mark_extraction_failed(sb, row["id"], str(e))
        return True

    for purpose, usage in result.usages:
        record_usage(sb, row["id"], usage, used, purpose)
    events = store.save_extraction(sb, row, result)
    food = sum(e["has_free_food"] for e in events)
    checked = f", rechecked by {result.verified_by}" if result.verified_by else ""
    print(
        f"  post {row['id']} ({row['permalink']}): {len(events)} event(s), {food} with free food{checked}; "
        + "; ".join(describe(u) for _, u in result.usages)
    )
    for e in events:
        when = (e["starts_at"] or "no date") + ("" if e["start_time_known"] else " (time unknown)")
        published = {"approved": " | auto-approved", "rejected": f" | rejected: {e['decision']}"}.get(e["status"], f" | queued: {e['decision']}")
        cost = e["price"] or e["cost"]
        print(
            f"    - {e['name']} | {e['category']}, {cost} | {when} | {e['location']} | "
            f"free food: {e['food_description'] or 'no'}{published}"
        )
        for note in e["review_notes"]:
            print(f"      note: {note}")
    return True


def record_usage(sb: Client, post_id: str, usage: Usage, used: list[Usage], purpose: str) -> None:
    store.log_usage(sb, post_id, usage, purpose)
    used.append(usage)


def describe(usage: Usage) -> str:
    return f"{usage.model}: {usage.input_tokens:,} in / {usage.output_tokens:,} out tokens, ~${usage.cost_usd or 0:.4f}"


def print_usage_total(used: list[Usage]) -> None:
    by_model: dict[str, list[Usage]] = defaultdict(list)
    for u in used:
        by_model[u.model].append(u)
    for model, calls in by_model.items():
        cost = sum(u.cost_usd or 0 for u in calls)
        print(
            f"{model}: {len(calls)} call(s), {sum(u.input_tokens for u in calls):,} input / "
            f"{sum(u.output_tokens for u in calls):,} output tokens, ~${cost:.4f}"
        )
    if len(by_model) > 1:
        print(f"total: ~${sum(u.cost_usd or 0 for u in used):.4f}")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Run one worker cycle.")
    parser.add_argument("--club", help="fetch this club now, even if it isn't due")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--no-extract", action="store_true", help="fetch and store only")
    group.add_argument("--extract-only", action="store_true", help="only extract waiting posts")
    parser.add_argument("--read-now", action="store_true", help="read waiting posts with direct calls now, not in a batch")
    group.add_argument(
        "--reread-upcoming", action="store_true",
        help="only re-read posts whose events are all unreviewed and include one from today on (after a prompt change)",
    )
    parser.add_argument("--retry-failed", action="store_true", help="queue failed extractions again")
    parser.add_argument("--log-dir", help="append output to a daily log in this folder (relative to worker/)")
    args = parser.parse_args()

    if args.log_dir:
        log_to_daily_file(WORKER_DIR / args.log_dir)
    print(f"=== run started {datetime.now():%Y-%m-%d %H:%M:%S}")
    try:
        return run(args)
    finally:
        print(f"=== run finished {datetime.now():%Y-%m-%d %H:%M:%S}\n")


def run(args: argparse.Namespace) -> int:
    sb = store.connect()
    if args.retry_failed:
        print(f"{store.reset_failed_extractions(sb)} failed post(s) queued for extraction again")
    if args.reread_upcoming:
        reread_upcoming(sb)
        return 0
    if not args.extract_only:
        clubs = store.due_clubs(sb, args.club)
        if args.club and not clubs:
            print(f"No club @{args.club} in the clubs table.")
            return 1
        print(f"{len(clubs)} club(s) to fetch")
        random.shuffle(clubs)
        for i, club in enumerate(clubs):
            if i:
                time.sleep(random.uniform(*CLUB_DELAY_S))
            # One club's trouble mustn't stop the rest of the run, or the reading after it.
            try:
                fetch_club(sb, club)
            except (Exception, SystemExit) as e:
                print(f"  @{club['instagram_username']}: unexpected error ({type(e).__name__}: {e}); skipping it this run")
                store.mark_checked(sb, club["id"])

    if not args.no_extract:
        expired = auto_approve.expire_stale(sb)
        if expired:
            print(f"{expired} stale pending event(s) expired")
        if READ_MODE == "batch" and EXTRACTOR == "claude" and not args.read_now:
            batch_reader.run(sb)  # half price; posts come back over the next runs
        else:
            extract_pending(sb, MAX_EXTRACTIONS_PER_RUN)
        pruned = store.prune_images(sb)
        if pruned:
            print(f"{pruned} old post image(s) deleted")
        # Weekly programs' days, before the merge, so a Rubric listing of one isn't published twice.
        try:
            changed = {k: n for k, n in series.run(sb).items() if n}
            if changed:
                print("Weekly programs:", changed)
        except Exception as e:  # noqa: BLE001
            print(f"Weekly programs stopped ({type(e).__name__}: {e}); they run again next cycle")
        sync_rubric(sb)
        # Once a day: is each event in the next two weeks still on? (flags; never cancels)
        # Either step failing leaves its work for the next cycle; it mustn't end this one.
        try:
            for event_id, note in recheck.daily(sb, fetch_club):
                print(f"  flagged #{event_id}: {note}")
        except Exception as e:  # noqa: BLE001
            print(f"Daily recheck stopped ({type(e).__name__}: {e}); it runs again next cycle")
        if EXTRACTOR == "claude":
            try:
                judged = registration.run(sb)
                if judged:
                    print(f"Registration judged for {len(judged)} event(s)")
                linked = bio_links.refresh(sb)
                if linked:
                    print(f"{linked} \"link in bio\" registration(s) given the specific link")
                clubs_tagged, events_tagged = communities.run(sb)  # for the /communities page
                if clubs_tagged or events_tagged:
                    print(f"Communities: {clubs_tagged} club(s), {events_tagged} event(s) tagged")
            except Exception as e:  # noqa: BLE001
                print(f"Registration stopped ({type(e).__name__}: {e}); it runs again next cycle")
    return 0


def sync_rubric(sb: Client) -> None:
    """Rubric's listing, at most every RUBRIC_EVERY_MINUTES, then the merge with Instagram's
    events (a report only, unless RUBRIC_MERGE is "apply"). The merge only reads what's
    stored, so it runs every cycle: a club's post published since the last Rubric sync joins
    its Rubric listing now, rather than both showing until the next sync."""
    if not RUBRIC_ENABLED:
        return
    last = sb.table("rubric_events").select("last_seen_at").order("last_seen_at", desc=True).limit(1).execute().data
    society_rows = None
    if not last or datetime.fromisoformat(last[0]["last_seen_at"]) <= store.now() - timedelta(minutes=RUBRIC_EVERY_MINUTES):
        society_rows = fetch_rubric(sb)
    today = datetime.now(LOCAL_TZ).date()
    p = merge.plan(sb, today, today + timedelta(weeks=6), society_rows)
    if RUBRIC_MERGE == "apply":
        print("  merged with Instagram:", merge.apply(sb, p))
    else:
        print(f"  merge not saved (RUBRIC_MERGE=report): {len(p.merged)} matched, {len(p.review)} to check, "
              f"{len(p.rubric_only)} Rubric only")


def fetch_rubric(sb: Client) -> list[dict] | None:
    """Reads Rubric's listing and links its clubs to ours; a refusal or outage skips it this run.
    Returns the Rubric clubs as the mapping left them, for the merge (None when skipped)."""
    try:
        result = rubric.sync(sb)
    except rubric.RubricBlocked as e:
        print(f"Rubric refused a request ({e}); not working around it, skipping Rubric this run")
        return None
    except (RequestException, RuntimeError) as e:
        print(f"Rubric unavailable ({e}); skipping it this run")
        return None
    # Clubs and Rubric clubs read once for the mapping steps and the merge, not once by each.
    clubs, socs = rubric.load_clubs(sb), rubric.load_society_rows(sb)
    rubric.map_societies(sb, clubs=clubs, socs=socs)
    bio_links.map_rubric(sb, clubs=clubs, socs=socs)  # a club's bio linking its Rubric page confirms the match
    store.mark_rubric_seen(sb)
    print(f"Rubric: {result.events} events, {len(result.new)} new, {len(result.changed)} changed, "
          f"{len(result.missing)} no longer listed ({result.requests} request(s))")
    return socs


if __name__ == "__main__":
    sys.exit(main())
