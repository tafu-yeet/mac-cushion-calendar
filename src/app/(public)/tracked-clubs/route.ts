import { connection } from "next/server";

import { getClubs } from "@/lib/clubs";
import type { TrackedClub } from "@/lib/filters";

/**
 * Every club the worker follows. Its own route so it only loads when a search finds nothing, not with
 * every page. Read from the cached club list the other pages share, so it costs no query of its own.
 */
async function trackedClubs(): Promise<TrackedClub[]> {
  return (await getClubs()).filter((c) => c.active).map((c) => ({ name: c.name, username: c.username }));
}

export async function GET() {
  await connection(); // at request time, so a deploy doesn't need the database to be up
  return Response.json(await trackedClubs(), { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
