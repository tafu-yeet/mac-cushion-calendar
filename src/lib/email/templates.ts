// The three member emails, as HTML and plain text. Styles are inline, since some email apps
// drop style sheets; the one <style> block only adds extras for apps that keep it: the framed
// card on wide screens, and a dark mode. Every email ends with the footer Canada's anti-spam
// law (CASL) asks for: who it's from, a mailing address, a way to reach us, why they got it,
// and a one-tap unsubscribe.

import { campus } from "@/lib/campus";
import type { PublicEvent } from "@/lib/events";
import { formatTimeRange } from "@/lib/time";

import { emailDay, type DigestPicks } from "./select";
import { CHOICE_NAMES, type EmailChoice, unsubscribeUrl } from "./unsubscribe";

export type Rendered = { subject: string; html: string; text: string };
export type Recipient = { name: string | null; token: string };

// Light design: dark text on light backgrounds only. Gmail on Android ignores dark-mode styles
// and inverts the email itself; a pair of colours it can half-invert (a coloured pill with
// coloured text, a filled button) comes out unreadable, so there are none.
const MAROON = "#7a1f3d";
const CREAM = "#fff4e6";
const PINK = "#ffe3ea";
const MUTED = "#8f4d66"; // club names and the footer: still dark enough to read on cream
const RULE = "#ecd3da";
// Dark design, for apps that honour prefers-color-scheme (Apple Mail, Gmail on iPhone).
const DARK = { page: "#1d1216", card: "#2A1A1F", heading: "#F9B93B", text: "#FFF4E6", muted: "#e3bccb", rule: "#47303a" };
const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SENDER = campus.email.from.replace(/\s*<.*>$/, "");

// Mobile first: the inline styles are the phone layout (the card fills the screen, 16px at the
// sides). From 600px wide the card sits in a pink frame with rounded corners.
const STYLE = `
@media (min-width:600px){
  .frame{background:${PINK}!important}
  .frame-cell{padding:24px 16px!important}
  .card{border-radius:24px!important;padding:28px!important}
}
@media (prefers-color-scheme:dark){
  body,.frame,.card{background:${DARK.card}!important}
  .card,.text,.t{color:${DARK.text}!important}
  .h,.a,.btn{color:${DARK.heading}!important}
  .btn{border-color:${DARK.heading}!important}
  .muted{color:${DARK.muted}!important}
  .row{border-color:${DARK.rule}!important}
}
@media (prefers-color-scheme:dark) and (min-width:600px){
  .frame{background:${DARK.page}!important}
}`;

const WHY: Record<EmailChoice, string> = {
  digest: "you turned on Sunday picks",
  club_posts: "you turned on emails when clubs you follow post",
  reminders: "you tapped Remind me on this event",
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || null;

function eventLink(site: string, e: PublicEvent, medium: string): string {
  return `${site}/events/${e.id}?utm_source=email&utm_medium=${medium}`;
}

function when(e: PublicEvent): string {
  return `${emailDay(e.startsAt)}, ${formatTimeRange(e.startsAt, e.endsAt, e.startTimeKnown)}`;
}

const h1 = (text: string) => `<h1 class="h" style="margin:0 0 8px;font-size:26px;line-height:1.2;color:${MAROON}">${esc(text)}</h1>`;
const h2 = (text: string) => `<h2 class="h" style="margin:24px 0 0;font-size:18px;line-height:1.35;color:${MAROON}">${esc(text)}</h2>`;
const lead = (html: string) => `<p class="text" style="margin:0;font-size:15px;line-height:1.35;color:${MAROON}">${html}</p>`;
const eventsTable = (rows: string) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%">${rows}</table>`;

/** One event: its name (20px), then when and where (15px), then who's running it (14px). */
function eventHtml(site: string, e: PublicEvent, medium: string): string {
  const food = e.hasFreeFood ? "<strong>🍕 free food</strong> · " : "";
  return `<tr><td class="row" style="padding:14px 0;border-bottom:1px solid ${RULE}">
<p style="margin:0;font-size:20px;line-height:1.35;font-weight:700"><a class="t" href="${esc(eventLink(site, e, medium))}" style="color:${MAROON};text-decoration:none">${esc(e.name)}</a></p>
<p class="text" style="margin:4px 0 0;font-size:15px;line-height:1.35;color:${MAROON}">${food}${esc(when(e))}${e.location ? ` · ${esc(e.location)}` : ""}</p>
<p class="muted" style="margin:2px 0 0;font-size:14px;line-height:1.35;color:${MUTED}">${esc(e.hostedBy ?? e.clubName)}${e.scheduleStatus === "postponed" ? " · Postponed" : ""}</p>
</td></tr>`;
}

function eventText(site: string, e: PublicEvent, medium: string): string {
  return [`- ${e.name}${e.hasFreeFood ? " (free food)" : ""}`, `  ${when(e)}${e.location ? ` · ${e.location}` : ""}`, `  ${e.hostedBy ?? e.clubName}`, `  ${eventLink(site, e, medium)}`].join("\n");
}

function footer(site: string, to: Recipient, choice: EmailChoice) {
  const one = unsubscribeUrl(site, to.token, choice);
  const all = unsubscribeUrl(site, to.token, "all");
  const link = (href: string, text: string) => `<a class="a" href="${esc(href)}" style="color:${MAROON}">${esc(text)}</a>`;
  const html = `<p class="muted" style="margin:28px 0 0;font-size:12px;line-height:1.6;color:${MUTED}">
  You're getting this because ${WHY[choice]} on ${esc(campus.siteName)}.<br>
  ${link(one, `Unsubscribe from ${CHOICE_NAMES[choice]}`)} ·
  ${link(all, "Unsubscribe from everything")} ·
  ${link(`${site}/account`, "Your email settings")}<br>
  ${esc(SENDER)} · ${esc(campus.email.mailingAddress)} · ${link(`mailto:${campus.email.contact}`, campus.email.contact)}<br>
  A student project, not affiliated with ${esc(campus.school)}.
</p>`;
  const text = [
    "",
    "--",
    `You're getting this because ${WHY[choice]} on ${campus.siteName}.`,
    `Unsubscribe from ${CHOICE_NAMES[choice]}: ${one}`,
    `Unsubscribe from everything: ${all}`,
    `Your email settings: ${site}/account`,
    `${SENDER} · ${campus.email.mailingAddress} · ${campus.email.contact}`,
    `A student project, not affiliated with ${campus.school}.`,
  ].join("\n");
  return { html, text };
}

/** The page around every email: a single column, full width up to 600px (fixed 600 in Outlook). */
function page(title: string, body: string, foot: string): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<style>${STYLE}</style>
</head>
<body style="margin:0;padding:0;background:${CREAM};-webkit-text-size-adjust:100%">
<table role="presentation" class="frame" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:${CREAM}">
<tr><td class="frame-cell" align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px">
<tr><td class="card text" style="background:${CREAM};padding:24px 16px;font-family:${FONT};font-size:15px;line-height:1.35;color:${MAROON};text-align:left">
<p class="h" style="margin:0 0 6px;font-size:13px;line-height:1.35;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${MAROON}">${esc(campus.siteName.toLowerCase())}</p>
${body}
${foot}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

const hi = (to: Recipient) => (firstName(to.name) ? `Hi ${esc(firstName(to.name)!)},` : "Hi,");
const hiText = (to: Recipient) => (firstName(to.name) ? `Hi ${firstName(to.name)},` : "Hi,");

/** Sunday picks: the week ahead from followed clubs and interests, then free food. */
export function digestEmail(site: string, to: Recipient, digest: DigestPicks, weekOf: string): Rendered {
  // Named after the best pick, though the list itself runs in date order.
  const top = digest.top ?? digest.picks[0];
  const subject = top
    ? `This week: ${top.name}${digest.picks.length > 1 ? ` and ${digest.picks.length - 1} more` : ""}`
    : `This week: ${digest.freeFood.length} with free food`;
  const foot = footer(site, to, "digest");
  const section = (title: string, events: PublicEvent[], medium: string) =>
    events.length ? `${h2(title)}${eventsTable(events.map((e) => eventHtml(site, e, medium)).join(""))}` : "";
  const html = page(
    subject,
    `${h1("your week, picked")}
${lead(`${hi(to)} here's what's on from ${esc(emailDay(`${weekOf}T16:00:00Z`))}.`)}
${section("For you", digest.picks, "digest")}
${section("Free food this week", digest.freeFood, "digest_food")}
<p style="margin:24px 0 0"><a class="btn" href="${esc(site)}/?day=week&amp;utm_source=email&amp;utm_medium=digest" style="display:inline-block;border:2px solid ${MAROON};border-radius:999px;padding:10px 18px;font-size:15px;line-height:1.35;font-weight:700;color:${MAROON};text-decoration:none">See the whole week →</a></p>`,
    foot.html,
  );
  const text = [
    hiText(to),
    `Here's what's on from ${emailDay(`${weekOf}T16:00:00Z`)}.`,
    ...(digest.picks.length ? ["", "FOR YOU", ...digest.picks.map((e) => eventText(site, e, "digest"))] : []),
    ...(digest.freeFood.length ? ["", "FREE FOOD THIS WEEK", ...digest.freeFood.map((e) => eventText(site, e, "digest_food"))] : []),
    "",
    `The whole week: ${site}/?day=week`,
    foot.text,
  ].join("\n");
  return { subject, html, text };
}

/** New events from clubs the member follows (at most one email a day). */
export function clubPostsEmail(site: string, to: Recipient, events: PublicEvent[]): Rendered {
  const clubs = [...new Set(events.map((e) => e.clubName))];
  const subject = events.length === 1 ? `New from ${events[0].clubName}: ${events[0].name}` : `New from ${clubs[0]}${clubs.length > 1 ? ` and ${clubs.length - 1} more` : ""}`;
  const foot = footer(site, to, "club_posts");
  const html = page(
    subject,
    `${h1("new from clubs you follow")}
${lead(hi(to))}
${eventsTable(events.map((e) => eventHtml(site, e, "club_posts")).join(""))}`,
    foot.html,
  );
  const text = [hiText(to), "New from clubs you follow:", "", ...events.map((e) => eventText(site, e, "club_posts")), foot.text].join("\n");
  return { subject, html, text };
}

/** An hour before an event the member tapped Remind me on. */
export function reminderEmail(site: string, to: Recipient, e: PublicEvent): Rendered {
  const subject = `Soon: ${e.name}, ${formatTimeRange(e.startsAt, e.endsAt, e.startTimeKnown)}`;
  const foot = footer(site, to, "reminders");
  const html = page(
    subject,
    `${h1("starting soon")}
${lead(`${hi(to)} you asked us to remind you.`)}
${eventsTable(eventHtml(site, e, "reminder"))}
<p class="text" style="margin:12px 0 0;font-size:14px;line-height:1.35;color:${MAROON}">Plans change: check the club's post before you go.</p>`,
    foot.html,
  );
  const text = [hiText(to), "You asked us to remind you:", "", eventText(site, e, "reminder"), "", "Plans change: check the club's post before you go.", foot.text].join("\n");
  return { subject, html, text };
}
