// Which events go in which member email, and when each email is due. Pure functions of their
// inputs and the clock, so they're tested on their own (src/lib/email/select.test.ts); the job
// in src/lib/email/jobs.ts loads the rows and sends.

import type { PublicEvent } from "@/lib/events";
import { matchesInterests, type Interest } from "@/lib/member-types";
import { clashesWithSchedule, type BusyBlock } from "@/lib/schedule";
import { addDays, campusDate, minutesIntoDay, toLocalInputs } from "@/lib/time";

/** The Sunday email goes out from 6 PM campus time, for the Monday-to-Sunday week ahead. */
export const DIGEST_FROM_MINUTE = 18 * 60;
export const DIGEST_MAX_PICKS = 8;
export const DIGEST_MAX_FREE_FOOD = 5;
/** No more than this many picks from one club, so one busy club can't fill the email. */
export const DIGEST_MAX_PER_CLUB = 3;

/** Too close for a reminder (the Remind button hides). Reminders go out 45 to 75 minutes ahead: the job runs
 * every 30 minutes and sends for events starting within REMINDER_WINDOW_MINUTES. */
export const REMINDER_LEAD_MINUTES = 60;
export const REMINDER_WINDOW_MINUTES = 75;

/** Club-posts emails go out between these campus times only, at most one a day. */
export const CLUB_POSTS_FROM_MINUTE = 8 * 60;
export const CLUB_POSTS_UNTIL_MINUTE = 21 * 60;
export const CLUB_POSTS_MAX = 10;

const nowIso = (nowMs: number) => new Date(nowMs).toISOString();

/**
 * When it's Sunday from 6 PM to midnight, campus time: the Monday the digest is for (its
 * dedupe key). Otherwise null. A job that misses 6 PM still sends later that evening, never
 * on Monday.
 */
export function digestWeek(nowMs: number): string | null {
  const today = campusDate(nowMs);
  if (new Date(`${today}T12:00:00Z`).getUTCDay() !== 0) return null;
  if (minutesIntoDay(nowIso(nowMs)) < DIGEST_FROM_MINUTE) return null;
  return addDays(today, 1);
}

/** Collapses a weekly program to its first day in the list, so it takes one slot. */
function firstOfEachSeries<E extends PublicEvent>(events: E[]): E[] {
  const seen = new Set<string>();
  return events.filter((e) => {
    if (!e.weekly) return true;
    const key = `${e.clubId}|${e.name.trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const startOrder = (a: PublicEvent, b: PublicEvent) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id;

/** Free food that's only for the people working the event ("lunch for volunteers"). */
const VOLUNTEERS_ONLY = /\bvolunteers?\b/i;

/**
 * Whether an event can go in a member email at all: on campus, going ahead as planned (not
 * cancelled or postponed), and not food for its volunteers. `events` are already approved:
 * getEventsBetween only loads approved ones.
 */
export const emailable = (e: PublicEvent) =>
  !e.offCampus && e.scheduleStatus === "scheduled" && !VOLUNTEERS_ONLY.test(e.foodDescription ?? "");

/** Food you could make a meal of, which ranks above snacks. */
const MEAL =
  /\b(pizza|dinner|lunch|breakfast|brunch|tacos?|hot ?dogs?|burgers?|burritos?|shawarma|wings|bbq|barbecue|pasta|curry|biryani|dumplings|sushi|sandwich(es)?|subs|poutine|ramen|meals?)\b/i;

/** "meal" (pizza, lunch, tacos...), "snack" (any other free food), or null without free food. */
export function foodKind(e: Pick<PublicEvent, "hasFreeFood" | "foodDescription">): "meal" | "snack" | null {
  if (!e.hasFreeFood) return null;
  return MEAL.test(e.foodDescription ?? "") ? "meal" : "snack";
}

/** What each thing adds to a "For you" event's score. */
export const DIGEST_SCORE = { followed: 3, interest: 2, fitsSchedule: 1, meal: 1, snack: 0.5 };

export type DigestMember = { follows: ReadonlySet<number>; interests: readonly Interest[]; busy?: readonly BusyBlock[] };

/** How well an event suits the member: their clubs, their interests, their free time, real food. */
export function digestScore(e: PublicEvent, member: DigestMember): number {
  const food = foodKind(e);
  return (
    (member.follows.has(e.clubId) ? DIGEST_SCORE.followed : 0) +
    (matchesInterests(e, member.interests) ? DIGEST_SCORE.interest : 0) +
    (member.busy?.length && !clashesWithSchedule(e, [...member.busy]) ? DIGEST_SCORE.fitsSchedule : 0) +
    (food === "meal" ? DIGEST_SCORE.meal : food === "snack" ? DIGEST_SCORE.snack : 0)
  );
}

/** `top` is the best-scored pick (the subject line names it); `picks` run in date order. */
export type DigestPicks<E extends PublicEvent = PublicEvent> = { picks: E[]; freeFood: E[]; top?: E };

/**
 * The Sunday email for one member. "For you": events from the clubs they follow or matching
 * their interests (group-only events only from followed clubs), scored by digestScore; the top
 * 8, at most 3 per club and a weekly program once, shown earliest first. Then up to 5 free-food
 * events not already picked: admins' highlighted ones first, then ones that fit their schedule,
 * then meals over snacks, shown earliest first. Nothing off campus, cancelled, postponed or
 * for volunteers only (emailable). `events` must be the week's approved events.
 */
export function selectDigest<E extends PublicEvent>(events: E[], member: DigestMember): DigestPicks<E> {
  const pool = firstOfEachSeries([...events].filter(emailable).sort(startOrder));
  const score = new Map(pool.map((e) => [e.id, digestScore(e, member)]));
  const candidates = pool
    .filter((e) => member.follows.has(e.clubId) || (e.openToAll && matchesInterests(e, member.interests)))
    .sort((a, b) => score.get(b.id)! - score.get(a.id)! || startOrder(a, b));

  const picks: E[] = [];
  const perClub = new Map<number, number>();
  for (const e of candidates) {
    if (picks.length >= DIGEST_MAX_PICKS) break;
    const n = perClub.get(e.clubId) ?? 0;
    if (n >= DIGEST_MAX_PER_CLUB) continue;
    perClub.set(e.clubId, n + 1);
    picks.push(e);
  }
  const top = picks[0];
  picks.sort(startOrder);

  const picked = new Set(picks.map((e) => e.id));
  const fits = (e: E) => !member.busy?.length || !clashesWithSchedule(e, [...member.busy]);
  const freeFood = pool
    .filter((e) => e.hasFreeFood && e.openToAll && !picked.has(e.id))
    .sort(
      (a, b) =>
        Number(b.highlighted) - Number(a.highlighted) ||
        Number(fits(b)) - Number(fits(a)) ||
        Number(foodKind(b) === "meal") - Number(foodKind(a) === "meal") ||
        startOrder(a, b),
    )
    .slice(0, DIGEST_MAX_FREE_FOOD)
    .sort(startOrder);
  return { picks, freeFood, top };
}

/** The member's Sunday email has nothing in it: don't send it. */
export const digestIsEmpty = (d: DigestPicks) => d.picks.length === 0 && d.freeFood.length === 0;

export type Reminder = { userId: string; eventId: number; startsAt: string; startTimeKnown: boolean; cancelled: boolean };

/** Reminders to send now: the event starts within the next 75 minutes, has a time, and is on. */
export function remindersDue<R extends Reminder>(reminders: R[], nowMs: number): R[] {
  return reminders.filter((r) => {
    if (!r.startTimeKnown || r.cancelled) return false;
    const minutes = (Date.parse(r.startsAt) - nowMs) / 60_000;
    return minutes > 0 && minutes <= REMINDER_WINDOW_MINUTES;
  });
}

/** Whether club-posts emails may go out now: daytime, campus time. */
export function clubPostsWindow(nowMs: number): boolean {
  const minute = minutesIntoDay(nowIso(nowMs));
  return minute >= CLUB_POSTS_FROM_MINUTE && minute < CLUB_POSTS_UNTIL_MINUTE;
}

export type NewClubEvent = { id: number; clubId: number; approvedAt: string; startsAt: string; cancelled: boolean };

/**
 * New events from followed clubs for one member's club-posts email: approved after they
 * followed the club and after they turned the email on, still to come, not cancelled, and not
 * in an earlier club-posts email. Earliest first, at most 10.
 */
export function selectClubPosts<E extends NewClubEvent>(
  events: E[],
  member: { followedAt: ReadonlyMap<number, string>; optedInAt: string; alreadySent: ReadonlySet<number> },
  nowMs: number,
): E[] {
  const now = nowIso(nowMs);
  return events
    .filter((e) => {
      const followedAt = member.followedAt.get(e.clubId);
      return (
        followedAt !== undefined &&
        !e.cancelled &&
        e.startsAt > now &&
        e.approvedAt > followedAt &&
        e.approvedAt > member.optedInAt &&
        !member.alreadySent.has(e.id)
      );
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id)
    .slice(0, CLUB_POSTS_MAX);
}

/** The dedupe key for each kind of email: the same key is never sent to a member twice. */
export const dedupeKey = {
  digest: (monday: string) => `digest:${monday}`,
  clubPosts: (nowMs: number) => `club_posts:${campusDate(nowMs)}`,
  reminder: (eventId: number) => `reminder:${eventId}`,
};

/** "Mon Nov 30" for an event's day in an email. */
export function emailDay(iso: string): string {
  const { date } = toLocalInputs(iso);
  return new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}
