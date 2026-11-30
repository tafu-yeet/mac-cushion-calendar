import Link from "next/link";

import { categoryOf } from "@/lib/categories";
import type { PublicEvent } from "@/lib/events";
import { signUpFirst } from "@/lib/registration";
import { eventStatus, startsInLabel } from "@/lib/status";
import { campusDate, formatDay, formatDuration, formatTime, toLocalInputs } from "@/lib/time";
import { everyDays } from "@/lib/weekly";

import { AddToCalendar } from "./add-to-calendar";
import { ExternalIcon, PinIcon, RepeatIcon, StarIcon, TicketIcon, UtensilsIcon } from "./icons";
import { FollowButton, RemindButton } from "./member-actions";

// Words that don't help tell clubs apart in their initials.
const NAME_FILLER = new Set(["mcmaster", "mac", "the", "of", "and", "at", "for", "university", "&"]);

/** "ML" for "McMaster Linguistics Society": a stand-in for the club's avatar. */
export function clubInitials(name: string): string {
  // The first letter or digit of a word: w[0] of "🦜" is half an emoji, which renders as garbage.
  const initial = (w: string) => w.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase();
  const words = name.split(/[\s@()\-]+/).filter((w) => w && !NAME_FILLER.has(w.toLowerCase()) && initial(w));
  return (words.length ? words : [name]).slice(0, 2).map((w) => initial(w) ?? "").join("");
}

/**
 * The club's circle beside the title: its Instagram profile picture on a highlighted event
 * (worker/logos.py saves those), its initials otherwise. A repost shows the host's initials,
 * since the saved picture is the account that shared it.
 */
export function ClubAvatar({ event, className }: { event: PublicEvent; className: string }) {
  const host = event.hostedBy ?? event.clubName;
  if (event.highlighted && event.clubLogo && !event.hostedBy) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a small public file from Supabase Storage; next/image would need the host allow-listed for no gain
      <img src={event.clubLogo} alt="" title={host} loading="lazy" decoding="async" className={`shrink-0 rounded-full bg-current/15 object-cover ${className}`} />
    );
  }
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-current/15 font-display font-semibold ${className}`} title={host} aria-hidden="true">
      {clubInitials(host)}
    </span>
  );
}

/** "On now" or "Starts in 25 min" from the current time; nothing otherwise (the start time says it). */
export function StatusBadge({ event, now, className }: { event: PublicEvent; now: number; className: string }) {
  const status = eventStatus(event, now);
  if (status.kind === "live") {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold ${className}`}>
        <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />
        On now
      </span>
    );
  }
  if (status.kind === "soon") {
    return <span className={`rounded-full px-2 py-0.5 font-semibold ${className}`}>{startsInLabel(status.minutes)}</span>;
  }
  return null;
}

/** "Cancelled" in red, or "Postponed" in amber: the event stays listed so people who saw it learn it's off. */
export function ScheduleBadge({ status, size = "sm" }: { status: PublicEvent["scheduleStatus"]; size?: "sm" | "lg" }) {
  if (status === "scheduled") return null;
  const tone = status === "cancelled" ? "bg-red-600 text-white" : "bg-amber-300 text-amber-950";
  const box = size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs";
  return (
    <span className={`inline-flex items-center rounded-full font-bold uppercase tracking-wide ring-1 ring-white/50 ${tone} ${box}`}>
      {status === "cancelled" ? "Cancelled" : "Postponed"}
    </span>
  );
}

/** "Check before you go" while there's reason to doubt the event (see headsUp in lib/events.ts). */
export function HeadsUpBadge({ event, size = "sm" }: { event: PublicEvent; size?: "sm" | "xs" }) {
  if (!event.headsUp) return null;
  const box = size === "xs" ? "px-1.5 py-px text-[10px]" : "px-2 py-0.5 text-xs";
  return (
    <span className={`inline-flex items-center rounded-full bg-white/90 font-bold text-amber-950 ring-2 ring-amber-500 ${box}`} title={event.headsUp}>
      Check before you go
    </span>
  );
}

/** "Recurring": one day of a weekly program. */
export function RecurringBadge({ event, className = "px-2 py-0.5 text-xs" }: { event: PublicEvent; className?: string }) {
  if (!event.weekly) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-semibold ring-1 ring-current/40 ${className}`} title={everyDays(event.weekly.days, true)}>
      <RepeatIcon className="size-3 shrink-0" />
      Recurring
    </span>
  );
}

/** "Highlighted": an admin's pick, bumped to the top of its day. */
export function HighlightBadge({ event, className }: { event: PublicEvent; className: string }) {
  if (!event.highlighted) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-bold ${className}`}>
      <StarIcon className="size-3 shrink-0" />
      Highlighted
    </span>
  );
}

/** A highlighted event: a thick dark outline (`className` matches the card's corners), and a "Highlighted" tab on top of it, like a folder's. */
export function HighlightFrame({ event, className = "rounded-[28px]", children }: { event: PublicEvent; className?: string; children: React.ReactNode }) {
  if (!event.highlighted) return children;
  return (
    <div className="flex flex-col">
      <p className="ml-6 flex w-fit items-center gap-1.5 rounded-t-2xl bg-plum px-4 pt-1.5 pb-1 font-display text-sm font-semibold text-cream">
        <StarIcon className="size-4 shrink-0 fill-gold text-gold" />
        Highlighted
      </p>
      <div className={`shadow-lg ring-4 ring-plum ${className}`}>{children}</div>
    </div>
  );
}

/** The event's Instagram post, or the club's profile for an event added by hand (it has no post). */
export const instagramLink = (event: PublicEvent) =>
  event.permalink ?? (event.addedByHand && event.clubUsername ? `https://www.instagram.com/${event.clubUsername}/` : null);

/** The posting club's name, linking to its page (its other events, and Subscribe). */
export function ClubLink({ event }: { event: PublicEvent }) {
  if (!event.clubUsername) return <>{event.clubName}</>;
  return (
    <Link href={`/clubs/${event.clubUsername}`} className="underline decoration-current/35 underline-offset-2 hover:decoration-current">
      {event.clubName}
    </Link>
  );
}

/** Whether a card shows a registration badge: "RSVP" when it's required, "Drop in" when the club said so. */
export const hasRegistrationBadge = (event: PublicEvent) => event.registration === "required" || event.registration === "drop_in";

export function RegistrationBadge({ event, className, isToday = false }: { event: PublicEvent; className: string; isToday?: boolean }) {
  if (event.registration === "required") {
    // On the day, spots may be gone: say it plainly so nobody walks over for nothing.
    return isToday && signUpFirst(event) ? (
      <span className={`rounded-full bg-current/15 font-bold ${className}`} title="Registration required: check sign-up is still open before you go">
        Sign-up needed
      </span>
    ) : (
      <span className={`rounded-full bg-current/15 font-bold ${className}`} title="Registration required">
        RSVP
      </span>
    );
  }
  if (event.registration === "drop_in") {
    return <span className={`rounded-full ring-1 ring-current/40 ${className}`}>Drop in</span>;
  }
  return null;
}

/**
 * A card in the event's category colour: big title, then the start, how long
 * it runs, and the end. `now` drives the "On now" / "Starts in" badge.
 */
export function EventCard({ event, now, showDate = false }: { event: PublicEvent; now: number; showDate?: boolean }) {
  const category = categoryOf(event.category);
  const duration = event.startTimeKnown ? formatDuration(event.startsAt, event.endsAt) : null;
  const date = formatDay(toLocalInputs(event.startsAt).date, "short", campusDate(now));
  const instagram = instagramLink(event);

  const off = event.scheduleStatus !== "scheduled";

  const card = (
    <article data-seen-event={event.id} className={`rounded-[28px] p-5 ${category.tone.card}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium">
            {off ? <ScheduleBadge status={event.scheduleStatus} /> : <StatusBadge event={event} now={now} className={category.tone.accent} />}
            <HeadsUpBadge event={event} />
            <span className="opacity-90">{category.label}</span>
            <RecurringBadge event={event} />
            {event.weekly && <span className="opacity-90">{everyDays(event.weekly.days)}</span>}
          </p>
          <h3 className={`mt-1.5 font-display text-2xl font-semibold leading-[1.1] ${event.scheduleStatus === "cancelled" ? "line-through decoration-2" : ""}`}>
            <Link href={`/events/${event.id}`} className="hover:underline">
              {event.name}
            </Link>
          </h3>
        </div>
        <ClubAvatar event={event} className="size-10 text-xs" />
      </div>

      <p className="mt-1 text-sm opacity-90">
        {event.hostedBy ? (
          <>
            {event.hostedBy} · shared by <ClubLink event={event} />
          </>
        ) : (
          <ClubLink event={event} />
        )}
      </p>

      {(event.hasFreeFood || event.cost !== "unknown" || !event.openToAll || hasRegistrationBadge(event)) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-medium">
          {event.hasFreeFood && (
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${category.tone.accent}`}>
              <UtensilsIcon className="size-4 shrink-0" />
              <span className="first-letter:uppercase">{event.foodDescription ?? "Free food"}</span>
            </span>
          )}
          {event.cost !== "unknown" && (
            <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 ring-1 ring-current/40">
              <TicketIcon className="size-4 shrink-0" />
              {event.cost === "free" ? "Free" : (event.price ?? "Paid entry")}
            </span>
          )}
          <RegistrationBadge event={event} className="px-3 py-1" isToday={toLocalInputs(event.startsAt).date === campusDate(now)} />
          {!event.openToAll && <span className="rounded-full px-3 py-1 ring-1 ring-current/40">Members or group only</span>}
        </div>
      )}
      {event.signUpNote && <p className="mt-2 text-sm font-semibold">{event.signUpNote}</p>}

      <p className="mt-3 flex items-start gap-1.5 text-sm opacity-90">
        <PinIcon className="mt-0.5 size-4 shrink-0" />
        <span>
          {event.location ?? "Location not announced"}
          {event.offCampus && <span className="ml-2 rounded-full px-2 py-px text-xs font-semibold ring-1 ring-current/40">Off campus</span>}
        </span>
      </p>

      {/* Long times on a narrow phone: the end drops to its own line rather than running off the card. */}
      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div>
          <p className="font-display text-[1.65rem] font-medium leading-none whitespace-nowrap">
            {event.startTimeKnown ? formatTime(event.startsAt) : "Time TBD"}
          </p>
          <p className="mt-1 text-xs opacity-90">{showDate ? `${date} · Start` : "Start"}</p>
        </div>
        {duration && <span className={`mb-4 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${category.tone.chip}`}>{duration}</span>}
        {event.startTimeKnown && event.endsAt && (
          <div className="ml-auto text-right">
            <p className="font-display text-[1.65rem] font-medium leading-none whitespace-nowrap">{formatTime(event.endsAt)}</p>
            <p className="mt-1 text-xs opacity-90">End</p>
          </div>
        )}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {event.scheduleStatus !== "cancelled" && <AddToCalendar eventId={event.id} className={category.tone.button} />}
        {instagram && (
          <a
            href={instagram}
            data-tap="instagram"
            data-tap-event={event.id}
            data-club-id={event.clubId}
            data-club-name={event.clubName}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-current/40 hover:bg-current/10"
          >
            Instagram
            <ExternalIcon className="size-3.5" />
          </a>
        )}
        {event.rubricUrl && (
          <a
            href={event.rubricUrl}
            data-tap="tickets"
            data-tap-event={event.id}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-current/40 hover:bg-current/10"
          >
            {event.cost === "paid" || (event.registration === "required" && event.registrationWhere === "rubric") ? "Tickets" : "Rubric"}
            <ExternalIcon className="size-3.5" />
          </a>
        )}
        {event.scheduleStatus === "scheduled" && (
          <RemindButton eventId={event.id} startsAt={event.startsAt} timeKnown={event.startTimeKnown} now={now} className="ring-1 ring-current/40 hover:bg-current/10" />
        )}
        <FollowButton clubId={event.clubId} clubName={event.clubName} className="ring-1 ring-current/40 hover:bg-current/10" />
      </div>
    </article>
  );
  return <HighlightFrame event={event}>{card}</HighlightFrame>;
}
