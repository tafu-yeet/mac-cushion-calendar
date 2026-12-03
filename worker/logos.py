"""Club logos: each club's Instagram profile picture, shown on its highlighted events.

The site puts a club's picture in place of its initials on a highlighted event's
card (src/components/event-card.tsx). A club gets one once it has a highlighted
event coming up, and it's saved again after REFRESH_DAYS in case the club
changed it. Files go in the public club-logos bucket, named by club and time so
a new picture never hides behind a cached old one.

During a cycle the picture comes with the profile page the poll already loads
(run.py calls update()), so it costs no extra requests to Instagram. To fill
them in now instead of at each club's next poll:

Usage (from worker/):
    python logos.py                   clubs with a highlighted event coming up and no fresh logo
    python logos.py --club USERNAME   this club, even without a highlighted event
"""

from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

from curl_cffi import requests
from curl_cffi.requests.exceptions import RequestException
from storage3.exceptions import StorageException
from postgrest import ReturnMethod
from supabase import Client

import store
from fetchers import FetchError, profile_page

BUCKET = "club-logos"
REFRESH_DAYS = 30
LONGEST_EVENT_DAYS = 14  # an event that started this long ago has surely ended
MAX_BYTES = 1_048_576  # the bucket's own limit
TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
# Instagram serves profile pictures from its own CDN; anything else in the page is left alone.
CDN_HOSTS = ("cdninstagram.com", "fbcdn.net")


def _fresh(club: dict) -> bool:
    saved = club.get("logo_at")
    return bool(club.get("logo_path") and saved) and (
        datetime.now(timezone.utc) - datetime.fromisoformat(saved) < timedelta(days=REFRESH_DAYS)
    )


def highlighted_club_ids(sb: Client, club_id: int | None = None) -> set[int]:
    """Clubs (or just this one) with a published, highlighted event of their own that hasn't
    ended. A repost shows its host's initials, so the sharing account's picture isn't needed."""
    now = datetime.now(timezone.utc)
    query = (
        sb.table("events").select("club_id, starts_at, ends_at")
        .eq("highlighted", True).eq("status", "approved").is_("hosted_by", "null")
        .gte("starts_at", (now - timedelta(days=LONGEST_EVENT_DAYS)).isoformat())
    )
    if club_id is not None:
        query = query.eq("club_id", club_id)
    return {
        r["club_id"] for r in query.execute().data
        if datetime.fromisoformat(r["ends_at"] or r["starts_at"]) >= now
    }


def needs_logo(sb: Client, club: dict) -> bool:
    return not _fresh(club) and bool(highlighted_club_ids(sb, club["id"]))


def save(sb: Client, club: dict, url: str) -> str:
    """Download the picture straight from the CDN (no proxy, like post images) and store it."""
    host = urlparse(url).hostname or ""
    if urlparse(url).scheme != "https" or not any(host == h or host.endswith("." + h) for h in CDN_HOSTS):
        raise ValueError(f"not an Instagram CDN address: {host or url[:40]}")
    resp = requests.get(url, impersonate="chrome", headers={"Accept": store.IMAGE_ACCEPT}, timeout=store.IMAGE_TIMEOUT_S)
    resp.raise_for_status()
    content_type = resp.headers.get("content-type", "").split(";")[0].strip()
    if content_type not in TYPES:
        raise ValueError(f"not a picture ({content_type or 'no content type'})")
    if len(resp.content) > MAX_BYTES:
        raise ValueError(f"picture too big ({len(resp.content)} bytes)")

    path = f"{club['id']}-{int(time.time())}.{TYPES[content_type]}"
    sb.storage.from_(BUCKET).upload(path, resp.content, {"content-type": content_type, "upsert": "true"})
    sb.table("clubs").update({"logo_path": path, "logo_at": datetime.now(timezone.utc).isoformat()}, returning=ReturnMethod.minimal).eq("id", club["id"]).execute()
    old = club.get("logo_path")
    if old and old != path:
        try:
            sb.storage.from_(BUCKET).remove([old])
        except Exception as e:  # noqa: BLE001 - a leftover file is harmless
            print(f"  @{club['instagram_username']}: couldn't remove the old logo {old} ({e})")
    club["logo_path"], club["logo_at"] = path, datetime.now(timezone.utc).isoformat()
    return path


def update(sb: Client, club: dict, url: str | None) -> str | None:
    """After a poll: save the picture if the club needs one. Returns the new file, or None."""
    if not url or not needs_logo(sb, club):
        return None
    return save(sb, club, url)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Save clubs' Instagram profile pictures for highlighted events.")
    parser.add_argument("--club", help="this club's username, even without a highlighted event")
    args = parser.parse_args()

    sb = store.connect()
    if args.club:
        clubs = sb.table("clubs").select("*").eq("instagram_username", args.club.lower().lstrip("@")).execute().data
    else:
        ids = highlighted_club_ids(sb)
        clubs = [c for c in sb.table("clubs").select("*").in_("id", list(ids)).execute().data if not _fresh(c)] if ids else []
    print(f"{len(clubs)} club(s) to save a logo for")

    saved = 0
    for club in clubs:
        username = club["instagram_username"]
        try:
            *_, pic = profile_page.fetch(username, None, lambda a, club_id=club["id"]: store.log_attempt(sb, club_id, a))
            if not pic:
                print(f"  @{username}: no profile picture on the page")
                continue
            print(f"  @{username}: saved {save(sb, club, pic)}")
            saved += 1
        except (FetchError, ValueError, RequestException, StorageException) as e:
            print(f"  @{username}: {type(e).__name__}: {e}")
    print(f"saved {saved} logo(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
