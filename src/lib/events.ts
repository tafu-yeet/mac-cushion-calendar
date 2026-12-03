import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import type { Category } from "@/lib/categories";
import { cleanFood, cleanPlace } from "@/lib/clean";
import { similarNames } from "@/lib/duplicates";
import { createPublicClient } from "@/lib/supabase/public";

/** An approved event as the public site shows it. */
export type PublicEvent = {
  id: number;
  name: string;
  category: Category;
  eventType: string;
  tags: string[];
  hasFreeFood: boolean;
  foodDescription: string | null;
  cost: "free" | "paid" | "unknown";
  price: string | null;
  startsAt: string; // UTC ISO; public events always have a date
  endsAt: string | null;
  startTimeKnown: boolean;
  location: string | null;
  offCampus: boolean; // away from campus: listed in its own section
  hostedBy: string | null;
  openToAll: boolean;
  clubId: number;
  clubName: string;
  clubUsername: string;
  clubLogo: string | null; // the club's Instagram profile picture (worker/logos.py saves it for highlighted events' clubs)
  permalink: string | null; // the Instagram post; null when there's none, or it was deleted
  addedByHand: boolean; // events.source "manual": no post, so its Instagram button opens the club's profile
  rubricUrl: string | null; // the event's listing on Rubric, the MSU's club platform (tickets, sign-up)
  // Still on? Cancelled and postponed events stay listed, marked, until their date has passed.
  scheduleStatus: "scheduled" | "cancelled" | "postponed";
  // From the caption first, then Rubric (worker/registration.py); unknown shows nothing.
  registration: "required" | "recommended" | "drop_in" | "unknown";
  registrationWhere: "rubric" | "link_in_bio" | "form" | "qr_code" | "at_the_door" | "other" | null;
  registrationUrl: string | null;
  // A note for visitors that a person wrote by hand, e.g. a cap or a giveaway. The worker's own
  // registration_note (the words it decided from) stays in the admin.
  signUpNote: string | null;
  checkedAt: string | null; // when its post or Rubric listing was last seen still there
  // Why it may be off or changed, while the worker's flag waits for a person (null when nothing's in doubt).
  headsUp: string | null;
  // Who it's for (campus.config.json "communities"): its club's plus its own (worker/communities.py).
  communities: string[];
  // One day of a weekly program (worker/series.py): the days it runs (ISO, 1 is Monday), its last
  // day, and the post or page that announced it. Null for one-off events.
  weekly: { days: number[]; until: string; sourceUrl: string | null } | null;
  // An admin's pick, bumped to the top of its day: a test of whether that gets it more traction (admin Stats).
  highlighted: boolean;
};

// The admin's review actions call updateTag(EVENTS_TAG), so approvals show up
// on the next request instead of after the cache lifetime.
export const EVENTS_TAG = "events";

const COLUMNS = `id, club_id, name, category, event_type, tags, has_free_food, food_description, cost, price, starts_at, ends_at, start_time_known, location, off_campus, hosted_by, open_to_all,
  ticket_url, schedule_status, registration, registration_where, registration_url, registration_note, reviewed_fields, checked_at, flags, communities, highlighted, source,
  clubs (name, instagram_username, communities, logo_path), posts (permalink, deleted_at), event_series (days, ends_on, source_url)`;

type Row = {
  id: number;
  club_id: number;
  name: string;
  category: string;
  event_type: string;
  tags: string[];
  has_free_food: boolean;
  food_description: string | null;
  cost: string;
  price: string | null;
  starts_at: string | null;
  ends_at: string | null;
  start_time_known: boolean;
  location: string | null;
  off_campus: boolean;
  hosted_by: string | null;
  open_to_all: boolean | null;
  ticket_url: string | null;
  schedule_status: string;
  registration: string;
  registration_where: string | null;
  registration_url: string | null;
  registration_note: string | null;
  reviewed_fields: string[] | null;
  checked_at: string | null;
  flags: string[];
  communities: string[];
  highlighted: boolean;
  source: string;
  clubs: { name: string; instagram_username: string; communities: string[]; logo_path: string | null } | null;
  posts: { permalink: string; deleted_at: string | null } | null;
  event_series: { days: number[]; ends_on: string; source_url: string | null } | null;
};

/**
 * What visitors should know when the worker has doubts about an event that a person
 * hasn't settled yet (worker/recheck.py, merge.py, visitors' reports). Clearing the
 * flags in the admin, or marking the event cancelled or postponed, replaces it.
 */
function headsUp(flags: string[] | null): string | null {
  const f = new Set(flags ?? []);
  if (f.has("instagram_post_deleted")) return "The club deleted its post about this event, so it may be cancelled or changed.";
  // "Update", not "cancellation": the post may as well say an event is back on.
  if (f.has("possibly_cancelled") || f.has("rubric_cancelled")) return "The club posted an update that may affect this event.";
  // Published events stay up when they leave Rubric (worker/merge.py); this says why to check.
  if (f.has("rubric_missing")) return "The club took this event off Rubric, so it may be cancelled or changed.";
  if (f.has("reported_cancelled")) return "Visitors told us this event may be cancelled.";
  if (f.has("caption_changed")) return "The club edited its post since we read it, so details may have changed.";
  return null;
}

/** A file in the public club-logos bucket, served straight from Supabase Storage. */
const logoUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/club-logos/${encodeURIComponent(path)}`;

function toPublicEvent(r: Row): PublicEvent {
  return {
    id: r.id,
    name: r.name,
    category: r.category as Category,
    eventType: r.event_type,
    tags: r.tags,
    hasFreeFood: r.has_free_food,
    foodDescription: r.has_free_food ? cleanFood(r.food_description) : null,
    cost: r.cost as PublicEvent["cost"],
    price: r.price,
    startsAt: r.starts_at!,
    endsAt: r.ends_at,
    startTimeKnown: r.start_time_known,
    location: cleanPlace(r.location),
    offCampus: r.off_campus,
    hostedBy: r.hosted_by,
    openToAll: r.open_to_all ?? true,
    clubId: r.club_id,
    clubName: r.clubs?.name ?? "A McMaster club",
    clubUsername: r.clubs?.instagram_username ?? "",
    clubLogo: r.clubs?.logo_path ? logoUrl(r.clubs.logo_path) : null,
    // A deleted post would be a dead link; the event itself still stands.
    permalink: r.posts && !r.posts.deleted_at ? r.posts.permalink : null,
    addedByHand: r.source === "manual",
    rubricUrl: r.ticket_url,
    scheduleStatus: r.schedule_status as PublicEvent["scheduleStatus"],
    registration: r.registration as PublicEvent["registration"],
    registrationWhere: r.registration_where as PublicEvent["registrationWhere"],
    registrationUrl: r.registration_url,
    signUpNote: (r.reviewed_fields ?? []).includes("registration_note") ? r.registration_note : null,
    checkedAt: r.checked_at,
    headsUp: r.schedule_status === "scheduled" ? headsUp(r.flags) : null,
    communities: [...new Set([...(r.clubs?.communities ?? []), ...(r.communities ?? [])])],
    weekly: r.event_series ? { days: r.event_series.days, until: r.event_series.ends_on, sourceUrl: r.event_series.source_url } : null,
    // A cancelled event isn't worth bumping.
    highlighted: r.highlighted && r.schedule_status !== "cancelled",
  };
}

// How complete a listing is, to pick which of several copies to keep.
const detail = (e: PublicEvent) =>
  Number(e.startTimeKnown) + Number(!!e.endsAt) * 2 + Number(!!e.location) + Number(!!e.foodDescription) + Number(!!e.price);

/**
 * One listing per event: a club that posts the same event twice (a flyer,
 * then a reminder) gets copies with the same start and near-identical
 * names. Keeps the most complete copy.
 */
function collapseCopies(events: PublicEvent[]): PublicEvent[] {
  const kept: PublicEvent[] = [];
  for (const e of events) {
    const i = kept.findIndex((k) => k.clubId === e.clubId && k.startsAt === e.startsAt && similarNames(k.name, e.name));
    if (i === -1) kept.push(e);
    else if (detail(e) > detail(kept[i]) || (detail(e) === detail(kept[i]) && e.id < kept[i].id)) kept[i] = e;
  }
  return kept;
}

/**
 * Approved events starting in [fromIso, toIso), earliest first, one listing per event.
 *
 * Two layers, because each serverless instance has its own memory and starts empty: this
 * instance's memory for a minute, then Vercel's shared cache (sharedEventsBetween) for five.
 * Supabase sees each range about once per five minutes however many instances run, where
 * before every instance asked once a minute (about 5,400 calls a day). Admin edits clear
 * both layers through EVENTS_TAG.
 */
export async function getEventsBetween(fromIso: string, toIso: string): Promise<PublicEvent[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
  cacheTag(EVENTS_TAG);
  return sharedEventsBetween(fromIso, toIso);
}

async function sharedEventsBetween(fromIso: string, toIso: string): Promise<PublicEvent[]> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  cacheTag(EVENTS_TAG);

  const { data, error } = await createPublicClient()
    .from("events")
    .select(COLUMNS)
    .eq("status", "approved")
    .gte("starts_at", fromIso)
    .lt("starts_at", toIso)
    .order("starts_at");
  if (error) throw new Error(`Couldn't load events: ${error.message}`);
  return collapseCopies((data as Row[]).map(toPublicEvent));
}

// One club's events and one event: many different keys, each asked rarely, so these stay in
// each instance's memory only (a shared cache would mostly store entries nobody reads again).

/** One club's approved events starting from fromIso, earliest first: its page and its calendar feed. */
export async function getClubEvents(clubId: number, fromIso: string): Promise<PublicEvent[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  cacheTag(EVENTS_TAG);

  const { data, error } = await createPublicClient()
    .from("events")
    .select(COLUMNS)
    .eq("status", "approved")
    .eq("club_id", clubId)
    .gte("starts_at", fromIso)
    .order("starts_at")
    .limit(300);
  if (error) throw new Error(`Couldn't load club ${clubId}'s events: ${error.message}`);
  return collapseCopies((data as Row[]).map(toPublicEvent));
}

/** One approved event, or null if it doesn't exist or isn't public. */
export async function getEvent(id: number): Promise<PublicEvent | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  cacheTag(EVENTS_TAG);

  if (!Number.isInteger(id) || id <= 0) return null;
  const { data, error } = await createPublicClient()
    .from("events")
    .select(COLUMNS)
    .eq("id", id)
    .eq("status", "approved")
    .not("starts_at", "is", null)
    .maybeSingle();
  if (error) throw new Error(`Couldn't load event ${id}: ${error.message}`);
  return data ? toPublicEvent(data as Row) : null;
}

/** These approved events, by id, earliest first (for member emails: not cached, so a cancellation shows at once). */
export async function getEventsByIds(ids: number[]): Promise<PublicEvent[]> {
  if (!ids.length) return [];
  const { data, error } = await createPublicClient()
    .from("events")
    .select(COLUMNS)
    .in("id", ids.slice(0, 500))
    .eq("status", "approved")
    .not("starts_at", "is", null)
    .order("starts_at");
  if (error) throw new Error(`Couldn't load events by id: ${error.message}`);
  return (data as Row[]).map(toPublicEvent);
}
