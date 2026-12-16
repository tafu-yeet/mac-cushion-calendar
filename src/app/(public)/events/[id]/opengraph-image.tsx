import { ImageResponse } from "next/og";

import { campus } from "@/lib/campus";
import { categoryOf } from "@/lib/categories";
import { freeFoodPhrase } from "@/lib/clean";
import { getEvent } from "@/lib/events";
import { formatDay, formatTimeRange, toLocalInputs } from "@/lib/time";

// The preview card shown when an event link is shared in a chat.
//
// Building one takes about 170 ms of CPU, and search crawlers fetch it for every event page they
// visit, so Vercel's CDN keeps each card for a day (CDN_CACHE) and serves repeats without running
// this. A change to the event shows within a day, or at once after a deploy. The card reads no
// clock (no "Today", no year), so it stays right however long it's kept.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Event details";

// Browsers keep it an hour; the CDN a day, then serves the old card for up to a week while it builds a new one.
const CDN_CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await getEvent(Number(id));

  const off = event?.scheduleStatus === "cancelled" ? "Cancelled: " : event?.scheduleStatus === "postponed" ? "Postponed: " : "";
  const title = event ? off + event.name : campus.siteName;
  // Free food leads when there is some; otherwise the kind of event.
  const description = !event
    ? "Things to do on campus"
    : event.hasFreeFood
      ? freeFoodPhrase(event.foodDescription)
      : [categoryOf(event.category).label, event.cost === "paid" ? event.price : null].filter(Boolean).join(" · ");
  const highlight = description.charAt(0).toUpperCase() + description.slice(1);
  // The event's category colour, like its card on the site.
  const { bg, ink } = event ? categoryOf(event.category).tone.hex : { bg: "#ffe3ea", ink: "#7a1f3d" };
  const when = event
    ? `${formatDay(toLocalInputs(event.startsAt).date, "long")} · ${formatTimeRange(event.startsAt, event.endsAt, event.startTimeKnown)}`
    : "";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: bg, padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 28, color: ink, opacity: 0.75 }}>{event ? event.clubName : campus.siteName}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 500, color: ink, lineHeight: 1.05, letterSpacing: -1.5 }}>{title}</div>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600, color: ink }}>{highlight}</div>
          {when && <div style={{ display: "flex", fontSize: 32, color: ink }}>{when}</div>}
          {event?.location && <div style={{ display: "flex", fontSize: 28, color: ink, opacity: 0.75 }}>{event.location}</div>}
        </div>
        <div style={{ display: "flex", fontSize: 26, color: ink, opacity: 0.6 }}>{campus.siteName}</div>
      </div>
    ),
    { ...size, headers: { "Cache-Control": CDN_CACHE } },
  );
}
