"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { MouseEvent } from "react";

import { BigDate, DateStats } from "@/components/big-date";
import { EventCard } from "@/components/event-card";
import { FilterBar, useFilters } from "@/components/filter-bar";
import { useNow } from "@/components/use-now";
import { usePersonal } from "@/components/use-personal";
import { byStart, matchesFilters, type Filters } from "@/lib/filters";
import { addDays, dateParts, mondayOf } from "@/lib/time";

import { CalendarHeader, calendarHref, dayLabel, shortDay } from "../calendar-header";
import type { WeekDay } from "../week/types";
import { DayTimeline } from "./day-timeline";

/**
 * One day on an hour timeline, with the rest of its week a tap away. The server sends the whole week, so
 * moving to another day of it (the day buttons, the arrows, Today) happens here, with the address
 * updated, instead of asking the server to render the same week again. Another week loads as a page.
 */
export function DayBrowser({
  days,
  date: serverDate,
  today,
  now: serverNow,
  fromUrl,
}: {
  days: WeekDay[]; // the week containing `date`
  date: string;
  today: string;
  now: number;
  fromUrl: Filters;
}) {
  const [filters, update] = useFilters(fromUrl);
  const inWeek = (d: string) => days.some((x) => x.date === d);
  // The address says which day: Next keeps useSearchParams in step with pushState below and with
  // Back and Forward, which can also bring back an earlier week. No date means today.
  const asked = useSearchParams().get("date") ?? today;
  const date = inWeek(asked) ? asked : serverDate;
  const now = useNow(serverNow);
  const { personal, mine } = usePersonal(today);
  const shown = days.map((d) => ({ ...d, events: d.events.filter((e) => matchesFilters(e, filters, personal)).sort(byStart) }));
  const selected = shown.find((d) => d.date === date) ?? shown[0];
  const timed = selected.events.filter((e) => e.startTimeKnown);
  const untimed = selected.events.filter((e) => !e.startTimeKnown);
  // Cancelled events stay listed, marked, but don't count.
  const live = selected.events.filter((e) => e.scheduleStatus !== "cancelled");
  const withFood = live.filter((e) => e.hasFreeFood).length;
  // A timeline can't bump anything: its place is its time. So they also go on top of it, as cards.
  const highlighted = selected.events.filter((e) => e.highlighted);

  const day = (d: string) => calendarHref("day", d === today ? null : d, filters);
  // A plain click on a day of this week: show it here. Other weeks, and a click to open a new tab, load the link.
  const pick = (d: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!inWeek(d) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (d !== date) window.history.pushState(null, "", day(d));
  };
  const monday = mondayOf(date);
  const isToday = date === today;

  return (
    <div className="flex flex-col gap-5">
      <CalendarHeader
        view="day"
        weekHref={calendarHref("week", monday === mondayOf(today) ? null : monday, filters)}
        dayHref={day(date)}
        todayHref={day(today)}
        onToday={pick(today)}
        atToday={isToday}
        prev={{ label: shortDay(addDays(date, -1)), href: day(addDays(date, -1)), onClick: pick(addDays(date, -1)) }}
        current={dayLabel(date, today)}
        next={{ label: shortDay(addDays(date, 1)), href: day(addDays(date, 1)), onClick: pick(addDays(date, 1)) }}
      />

      <div className="flex items-end justify-between gap-4">
        <BigDate date={date} today={today} label={isToday ? `${dateParts(date).weekday} · Today` : undefined} />
        <DateStats
          stats={[
            { value: live.length, label: `event${live.length === 1 ? "" : "s"}` },
            { value: withFood, label: "with free food" },
          ]}
        />
      </div>

      <nav aria-label="Days this week" className="grid grid-cols-7 gap-1.5">
        {shown.map((d) => {
          const active = d.date === date;
          return (
            <Link
              key={d.date}
              href={day(d.date)}
              onClick={pick(d.date)}
              aria-current={active ? "date" : undefined}
              className={`flex flex-col items-center rounded-2xl py-2 text-xs transition-colors ${
                active
                  ? "bg-maroon text-cream"
                  : d.isToday
                    ? "bg-panel text-maroon ring-1 ring-maroon"
                    : "bg-panel/60 text-maroon/80 hover:bg-panel"
              }`}
            >
              <span className="font-medium">{d.weekday}</span>
              <span className="font-display text-lg font-semibold leading-tight">{d.dayOfMonth}</span>
              <span
                className={`mt-0.5 size-1.5 rounded-full ${d.events.length ? (active ? "bg-gold" : "bg-maroon/50") : "bg-transparent"}`}
              />
            </Link>
          );
        })}
      </nav>

      <FilterBar filters={filters} update={update} mine={mine} />

      {highlighted.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Highlighted events">
          {highlighted.map((e) => (
            <EventCard key={e.id} event={e} now={now} />
          ))}
        </section>
      )}

      <section className="rounded-[32px] bg-panel p-4 shadow-sm sm:p-6">
        <h1 className="mb-5 font-display text-xl font-semibold lowercase">{selected.label}</h1>
        {timed.length ? (
          <DayTimeline date={date} events={timed} now={isToday ? now : null} />
        ) : (
          <p className="rounded-[28px] bg-canvas px-5 py-10 text-center text-sm text-maroon/75">
            {untimed.length ? "Nothing with a set time yet." : "Nothing announced for this day yet."}
          </p>
        )}
      </section>

      {untimed.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="px-1 font-display text-base font-semibold">No time announced yet</h2>
          {untimed.map((e) => (
            <EventCard key={e.id} event={e} now={now} />
          ))}
        </section>
      )}
    </div>
  );
}
