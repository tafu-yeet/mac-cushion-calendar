import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { createPublicClient } from "@/lib/supabase/public";

// The admin's club actions call updateTag(CLUBS_TAG), so an added, paused or deleted club shows
// on the next request instead of after the hour.
export const CLUBS_TAG = "clubs";

const PAGE = 1000;

/** A club (or office) the worker follows, as its public page shows it. */
export type Club = {
  id: number;
  name: string;
  username: string; // Instagram handle, lowercase: the page is /clubs/[username]
  communities: string[]; // campus.config.json "communities" (worker/communities.py)
  active: boolean; // still followed; paused clubs keep their page so old event links work
};

/**
 * Every club, A to Z. One cached list (about 900 rows) serves the directory, every club page, the
 * account page, the sitemap and /tracked-clubs. Like getEventsBetween, two layers: this instance's
 * memory for ten minutes, then Vercel's shared cache for an hour, so Supabase sees it about once an
 * hour instead of once per new instance (about 700 calls a day).
 */
export async function getClubs(): Promise<Club[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 600, expire: 86400 });
  cacheTag(CLUBS_TAG);
  return sharedClubs();
}

async function sharedClubs(): Promise<Club[]> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  cacheTag(CLUBS_TAG);
  // In pages of 1,000, Supabase's most rows per call: past that a single call would quietly drop clubs.
  const supabase = createPublicClient();
  const data = [];
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await supabase
      .from("clubs")
      .select("id, name, instagram_username, communities, active")
      .order("name")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Couldn't load the club list: ${error.message}`);
    data.push(...page);
    if (page.length < PAGE) break;
  }
  return data.map((c) => ({
    id: c.id,
    name: c.name || c.instagram_username,
    username: c.instagram_username,
    communities: c.communities ?? [],
    active: c.active,
  }));
}

/** The club with this Instagram handle, or null. */
export async function getClub(username: string): Promise<Club | null> {
  const handle = decodeURIComponent(username).toLowerCase();
  return (await getClubs()).find((c) => c.username === handle) ?? null;
}

/**
 * How far back a club's page and calendar feed reach: the page counts recent events (is the
 * club active?), and the feed keeps events that just happened in people's calendars.
 */
export const CLUB_PAST_DAYS = 30;
