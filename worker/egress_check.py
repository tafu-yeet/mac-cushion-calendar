"""How much one worker cycle reads from Supabase, measured against the real database with every
write blocked. Nothing is saved: update, insert, upsert, delete, rpc and storage calls are only
counted. Rubric and Claude are not called (the Rubric step replays the stored listing).

Usage (from worker/):
    python egress_check.py          rows and KB per step and per call, then the writes it skipped

Before and after, from Supabase's own logs (Supabase bills the bytes these calls send):
  1. Organization > Usage > Egress shows the bytes per day. Note the daily figure for a few days
     before a change ships and a few days after.
  2. Calls and rows per query, for the last 24 hours. Run this on the project's edge logs (the
     Supabase MCP query_logs tool, or ask Claude to run it); `ua` splits the worker (python) from
     the website:

       select
         replaceOne(log_attributes['request.path'], '/rest/v1/', '') as tbl,
         decodeURLComponent(extract(log_attributes['request.search'], 'select=([^&]*)')) as sel,
         if(log_attributes['request.headers.user_agent'] like 'python%', 'py', 'web') as ua,
         count() as calls,
         sum(if(match(log_attributes['response.headers.content_range'], '^[0-9]+-[0-9]+'),
            toInt64OrZero(extract(log_attributes['response.headers.content_range'], '-([0-9]+)'))
            - toInt64OrZero(extract(log_attributes['response.headers.content_range'], '^([0-9]+)')) + 1,
            0)) as rows_total
       from logs
       where source = 'edge_logs' and log_attributes['request.method'] = 'GET'
         and log_attributes['request.path'] like '/rest/v1/%'
       group by tbl, sel, ua
       order by rows_total desc
       limit 45

     For writes, use request.method in ('POST', 'PATCH', 'DELETE'): a write that asks for its
     rows back shows a content_range; one sent with returning=minimal shows none.
  3. Bytes per call: rows from (2) times the KB per row this script prints for the same query.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from datetime import datetime, timedelta

import bio_links
import communities
import merge
import registration
import rubric
import series
import store
from settings import LOCAL_TZ

READS: list[tuple[str, str, int, int]] = []  # (step, table, rows, bytes)
BLOCKED: dict[tuple[str, str, str], int] = defaultdict(int)
STEP = ["setup"]


class Result:
    def __init__(self, data=None, count=None):
        self.data, self.count = data if data is not None else [], count


class Blocked:
    """A write: chains like a query, runs nothing, answers as if no row was touched."""

    def __init__(self, table: str, action: str):
        self.table, self.action = table, action

    @property
    def not_(self):
        return self

    def __getattr__(self, name):
        return lambda *a, **k: self

    def execute(self):
        BLOCKED[(STEP[0], self.table, self.action)] += 1
        return Result([], 0)


class Measured:
    """A read: runs as usual and records its rows and its size as JSON."""

    def __init__(self, builder, table: str):
        self.b, self.table = builder, table

    @property
    def not_(self):
        return Measured(self.b.not_, self.table)

    def __getattr__(self, name):
        attr = getattr(self.b, name)
        if not callable(attr):
            return attr

        def call(*a, **k):
            out = attr(*a, **k)
            return Measured(out, self.table) if hasattr(out, "execute") else out
        return call

    def execute(self):
        r = self.b.execute()
        size = len(json.dumps(r.data, separators=(",", ":"), ensure_ascii=False).encode()) if r.data else 0
        READS.append((STEP[0], self.table, len(r.data or []), size))
        return r


class ReadOnlyTable:
    def __init__(self, real, name: str):
        self.real, self.name = real, name

    def select(self, *a, **k):
        return Measured(self.real.select(*a, **k), self.name)

    def __getattr__(self, action):  # update, insert, upsert, delete
        return lambda *a, **k: Blocked(self.name, action)


class ReadOnlyClient:
    def __init__(self, real):
        self.real = real

    def table(self, name: str):
        return ReadOnlyTable(self.real.table(name), name)

    def rpc(self, name, *a, **k):
        return Blocked(name, "rpc")

    @property
    def storage(self):
        raise RuntimeError("storage is off in egress_check")


class StoredRubric:
    """Rubric's listing as last stored, so the sync step reads what a quiet cycle reads."""

    requests = 0

    def __init__(self, listing: list[dict]):
        self.listing = listing

    def societies(self):
        return []

    def events(self):
        return self.listing

    def details(self, eid, fresh):
        return {}


def step(name: str):
    STEP[0] = name
    print(f"\n== {name}")


def no_claude(*a, **k):
    raise RuntimeError("egress_check: Claude is not called")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sb = ReadOnlyClient(store.connect())

    step("due_clubs")
    print(f"{len(store.due_clubs(sb))} club(s) due")

    step("pending_posts")
    print(f"{len(store.pending_posts(sb, 50))} post(s) waiting to be read one at a time")

    step("rubric listing (replayed, not counted)")
    stored = rubric.fetch_all(lambda a, b: sb.table("rubric_events").select("eid, search")
                              .is_("missing_since", "null").order("eid").range(a, b))
    STEP[0] = "rubric.sync"
    out = rubric.sync(sb, StoredRubric([r["search"] for r in stored]))
    print(f"{out.events} listed, {len(out.new)} new, {len(out.changed)} changed, {len(out.back)} back")

    step("rubric mapping")
    clubs, socs = rubric.load_clubs(sb), rubric.load_society_rows(sb)
    print("map_societies:", rubric.map_societies(sb, clubs=clubs, socs=socs))
    print("map_rubric:", bio_links.map_rubric(sb, clubs=clubs, socs=socs))

    step("merge, after a Rubric sync")
    today = datetime.now(LOCAL_TZ).date()
    p = merge.plan(sb, today, today + timedelta(weeks=6), socs)
    print(f"{len(p.merged)} merged, {len(p.review)} to check, {len(p.rubric_only)} Rubric only")
    print("apply would:", merge.apply(sb, p))

    step("merge, a cycle without a Rubric sync")
    merge.plan(sb, today, today + timedelta(weeks=6))

    step("series")
    print(series.run(sb, apply=False))

    step("registration")
    todo, _, found = registration.load(sb, everything=False)
    print(f"{len(todo)} event(s) to judge, {len(found)} Rubric listing(s) read in full")

    step("communities")
    communities.ask = no_claude
    print("clubs:", communities.tag_clubs(sb, None, False, False), "events:", communities.tag_events(sb, None, False, False))

    print("\n== reads, by step")
    by_step = defaultdict(lambda: [0, 0, 0])
    for s, _, rows, size in READS:
        by_step[s][0] += 1
        by_step[s][1] += rows
        by_step[s][2] += size
    for s, (calls, rows, size) in by_step.items():
        print(f"  {s:40} {calls:3} call(s) {rows:6} rows {size / 1024:8.1f} KB")
    total = sum(size for *_, size in READS)
    print(f"  {'all':40} {len(READS):3} call(s) {sum(r for _, _, r, _ in READS):6} rows {total / 1024:8.1f} KB")
    print("\n== reads, each call")
    for s, table, rows, size in READS:
        print(f"  {s:40} {table:18} {rows:5} rows {size / 1024:8.1f} KB")
    print("\n== writes skipped")
    for (s, table, action), n in BLOCKED.items():
        print(f"  {s:40} {action:7} {table:18} x{n}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
