// What the public pages filter by, kept in the URL so a filtered view can be
// shared: ?day=tomorrow&time=evening&cat=social,arts&food=1&free=1&all=1&q=karaoke
// (day can also be a date picked from the calendar: ?day=2026-10-17). Members also get
// &follow=1 (followed clubs only) and &fits=1 (only events that fit their class schedule);
// for anyone signed out those two do nothing.

import { categoryOf, isCategory, type Category } from "@/lib/categories";
import type { PublicEvent } from "@/lib/events";
import { activeBlocks, clashesWithSchedule, type BusyBlock } from "@/lib/schedule";
import { ASSUMED_LENGTH_MINUTES } from "@/lib/status";
import { addDays, minutesIntoDay, toLocalInputs } from "@/lib/time";

export const TIME_PRESETS = {
  morning: { label: "Morning", from: "06:00", to: "12:00" },
  afternoon: { label: "Afternoon", from: "12:00", to: "17:00" },
  evening: { label: "Evening", from: "17:00", to: "24:00" },
} as const;
export type TimePreset = keyof typeof TIME_PRESETS;

export const DAYS = { today: "Today", tomorrow: "Tomorrow", week: "Next 7 days" } as const;
export type Day = keyof typeof DAYS;
/** How far the day picker reaches: this week and the five after it. */
export const PICKER_WEEKS = 6;

export type Filters = {
  day: Day | "date"; // "date": the day in `date`, picked from the calendar
  date: string; // "YYYY-MM-DD" when day is "date", otherwise ""
  time: TimePreset | "custom" | null; // null: any time
  from: string; // "HH:MM", used when time is "custom"
  to: string;
  categories: Category[]; // empty: every category
  food: boolean; // only events with free food
  freeEntry: boolean; // only events that cost nothing to attend
  limited: boolean; // also show events limited to a group
  followed: boolean; // members: only clubs they follow
  fits: boolean; // members: hide events that clash with their classes
  q: string;
};

export const DEFAULT_FILTERS: Filters = {
  day: "today",
  date: "",
  time: null,
  from: "",
  to: "",
  categories: [],
  food: false,
  freeEntry: false,
  limited: false,
  followed: false,
  fits: false,
  q: "",
};

/** The URL keys these filters own; anything else in the URL (like the week's start) is left alone. */
export const FILTER_KEYS = ["day", "time", "from", "to", "cat", "food", "free", "all", "follow", "fits", "q"] as const;

type Params = Record<string, string | string[] | undefined>;
const HHMM = /^([01]\d|2[0-4]):[0-5]\d$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseFilters(params: Params): Filters {
  const get = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  };
  const time = get("time");
  const from = get("from");
  const to = get("to");
  const custom = HHMM.test(from) && HHMM.test(to) && from < to;
  const day = get("day");
  // Only a real date: addDays would turn "2026-02-30" into March 2.
  const date = ISO_DATE.test(day) && addDays(day, 0) === day ? day : "";
  return {
    day: date ? "date" : day in DAYS ? (day as Day) : "today",
    date,
    time: time in TIME_PRESETS ? (time as TimePreset) : custom ? "custom" : null,
    from: custom ? from : "",
    to: custom ? to : "",
    categories: get("cat").split(",").filter(isCategory),
    food: get("food") === "1",
    freeEntry: get("free") === "1",
    limited: get("all") === "1",
    followed: get("follow") === "1",
    fits: get("fits") === "1",
    q: get("q").slice(0, 100),
  };
}

/**
 * A picked date as the day buttons see it: today (or a day that's over, from
 * an old link) is "today", tomorrow is "tomorrow", and later days stay picked.
 */
export function settleDay(f: Filters, today: string): Filters {
  if (f.day !== "date") return f;
  if (f.date <= today) return { ...f, day: "today", date: "" };
  if (f.date === addDays(today, 1)) return { ...f, day: "tomorrow", date: "" };
  return f;
}

/** URL parameters for these filters, leaving out defaults. */
export function filterParams(f: Filters): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.day === "date") out.day = f.date;
  else if (f.day !== "today") out.day = f.day;
  if (f.time === "custom") Object.assign(out, { from: f.from, to: f.to });
  else if (f.time) out.time = f.time;
  if (f.categories.length) out.cat = f.categories.join(",");
  if (f.food) out.food = "1";
  if (f.freeEntry) out.free = "1";
  if (f.limited) out.all = "1";
  if (f.followed) out.follow = "1";
  if (f.fits) out.fits = "1";
  if (f.q.trim()) out.q = f.q.trim();
  return out;
}

export function sameFilters(a: Filters, b: Filters): boolean {
  return JSON.stringify(filterParams(a)) === JSON.stringify(filterParams(b));
}

/** True when anything narrows the list, apart from the day. */
export function isNarrowed(f: Filters): boolean {
  return !!(f.time || f.categories.length || f.food || f.freeEntry || f.limited || f.followed || f.fits || f.q.trim());
}

/** The chosen time window in minutes after midnight, or null for any time. */
export function timeWindow(f: Filters): [number, number] | null {
  const range = f.time === "custom" ? f : f.time ? TIME_PRESETS[f.time] : null;
  if (!range) return null;
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  return [minutes(range.from), minutes(range.to)];
}

/** Start and end in minutes after its day's midnight; the end is capped at midnight. */
export function eventSpan(e: PublicEvent): [number, number] {
  const start = minutesIntoDay(e.startsAt);
  if (!e.endsAt) return [start, Math.min(start + ASSUMED_LENGTH_MINUTES, 24 * 60)];
  const sameDay = toLocalInputs(e.endsAt).date === toLocalInputs(e.startsAt).date;
  return [start, sameDay ? Math.max(minutesIntoDay(e.endsAt), start + 1) : 24 * 60];
}

/**
 * Whether the event overlaps the window, so you could drop in while you're free.
 * Events with no announced time can't be placed: "unknown".
 */
export function inWindow(e: PublicEvent, slot: [number, number] | null): boolean | "unknown" {
  if (!slot) return true;
  if (!e.startTimeKnown) return "unknown";
  const [start, end] = eventSpan(e);
  return start < slot[1] && end > slot[0];
}

/** A signed-in member's follows and class blocks, for the two members' filters. */
export type Personal = { follows: ReadonlySet<number>; busy: BusyBlock[]; today: string };

/**
 * Every filter except day and time, which the pages apply themselves. The members' filters
 * (followed clubs, fits my schedule) apply only with `personal`: signed out, they do nothing.
 */
export function matchesFilters(e: PublicEvent, f: Filters, personal?: Personal | null): boolean {
  if (f.categories.length && !f.categories.includes(e.category)) return false;
  if (f.food && !e.hasFreeFood) return false;
  if (f.freeEntry && e.cost !== "free") return false;
  if (personal && f.followed && !personal.follows.has(e.clubId)) return false;
  // Events for one group are hidden by default. A followed club's members-only events are for
  // its members, so "Followed clubs" shows those, and a highlighted one shows to everyone (its
  // card still says "Members or group only"): someone chose to promote it.
  if (!f.limited && !e.openToAll && !e.highlighted && !(personal && f.followed)) return false;
  if (personal && f.fits && clashesWithSchedule(e, activeBlocks(personal.busy, personal.today))) return false;
  return matchesSearch(e, f.q);
}

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** Every word of the query appears somewhere in the event's text. */
function matchesSearch(e: PublicEvent, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold(
    [
      e.name,
      e.clubName,
      e.clubUsername,
      e.hostedBy,
      e.location,
      e.foodDescription,
      e.hasFreeFood ? "free food" : "",
      categoryOf(e.category).label,
      e.eventType,
      ...e.tags,
    ]
      .filter(Boolean)
      .join(" "),
  );
  return words.every((w) => text.includes(w));
}

/** A club the worker follows, for pointing a search that found no events at its Instagram. */
export type TrackedClub = { name: string; username: string };

/** Up to 3 tracked clubs with every word of the search in their name or handle. */
export function clubsMatching(clubs: TrackedClub[], q: string): TrackedClub[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (q.trim().length < 3) return []; // too short to mean a club: "ma" is in half of them
  return clubs.filter((c) => words.every((w) => fold(`${c.name} ${c.username}`).includes(w))).slice(0, 3);
}

/** Earliest first, with a day's time-TBD events after its timed ones. */
/** Highlighted events first, otherwise in the order given. */
export const highlightedFirst = (events: PublicEvent[]) => [...events.filter((e) => e.highlighted), ...events.filter((e) => !e.highlighted)];

/** Events (already in order) grouped by their campus-local day, highlighted ones first within each day. */
export function groupByDay(events: PublicEvent[]): [string, PublicEvent[]][] {
  const days = new Map<string, PublicEvent[]>();
  for (const e of events) {
    const date = toLocalInputs(e.startsAt).date;
    days.set(date, [...(days.get(date) ?? []), e]);
  }
  return [...days.entries()].map(([date, list]) => [date, highlightedFirst(list)]);
}

export function byStart(a: PublicEvent, b: PublicEvent): number {
  // Campus-local "YYYY-MM-DDTHH:MM"; "~" sorts after any time.
  const key = (e: PublicEvent) => {
    const { date, time } = toLocalInputs(e.startsAt);
    return e.startTimeKnown ? `${date}T${time}` : `${date}~`;
  };
  return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}
