# Notifications: tell people about events that match their interests

Status: proposal · 14 Dec 2026 · for Tomáš to review · builds on 06-roadmap "Proposals parked for later" §1 and v0.3–v0.4.
Nothing here is built yet; each step needs Tomáš's go-ahead and, where marked, an approved issue (CLAUDE.md).

## 1. What we want

A person says what they care about, once, and hears about a matching event **as soon as it lands on the site**, without
having to come back and look.

What they can say they care about:

| Interest | Example | Exists today as a filter? |
|---|---|---|
| Kind of event | hackathons, schools, conferences | yes (`types`) |
| Topic | quantum error correction, QML | yes (`topics`, parents include children) |
| Where | Denmark, Europe, Copenhagen, online | yes (`countries`, `continents`, `cities`, `formats`) |
| Who organises | IBM, QWorld, universities | yes (`orgs`, `orgTypes`) |
| **Sponsor / partner** | IonQ, Xanadu | **no:** `partners` exists in the schema but only 5 of 173 events fill it, and it isn't a filter |
| Practical | free, travel support, real hardware, for master's students | yes (`cost`, `travel`, `realQpu`, `audience`) |
| Words | "Qiskit", "photonic" | yes (search terms) |
| Near me | within 500 km of Copenhagen | no (would be a new filter on the coordinates events already have) |

**Key idea: a watch is a saved search.** Every view of the site is already a link (`#/list?type=hackathon&country=DK`).
"Notify me about this" saves that link. Nothing new to learn for the user, nothing new to design for interests, and
the server decides what matches with **the same filter code the site uses** (`src/lib/filters.ts`, `src/lib/url.ts`),
so what you see in the list is exactly what you get alerted about.

What counts as news for a watch:
1. **A new event** that matches (the main case).
2. **A big change** to a matching event: an expected edition gets confirmed dates, registration opens, a deadline is
   added, it's cancelled or moved.
3. Later, optional: **a reminder** 7 days before a deadline of an event the person starred.

## 2. When "immediately" happens

New events only exist once a data PR merges (Scout Mon/Wed/Fri, Refresher Sat) and the site redeploys, a few minutes
later. So "immediately" means **within about 15 minutes of the deploy**:

- A small server job runs every 15 minutes, downloads the site's own `data/events.json`, and compares it with what
  it saw last time. That gives the list of new and changed events, with no new secret in GitHub and no change to the
  agents.
- It matches each change against every watch, and sends **one message per person per deploy**, listing all their
  matches. Nobody gets 12 emails because the Scout found 12 schools.
- People who prefer it can choose a **daily or weekly digest** instead.

## 3. Channels, from cheapest to richest

| Channel | Needs from the user | Personal data we keep | Instant? | Effort |
|---|---|---|---|---|
| **A. Feed for this search** (Atom/RSS and calendar .ics) | a feed reader, calendar app, or an RSS-to-email service | none | as often as their app checks | S–M |
| **B. Email alerts** | an email address | email + watches | yes | M–L |
| **C. Push notifications** (on the phone/computer, no email) | allow notifications; on iPhone, first "Add to Home Screen" | a push address per device + watches | yes | M |

- **A** is the privacy-free start: the "Subscribe" button gives a feed link for the current search. It needs the
  same small server (feeds for *any* search can't be pre-built on a static site), but stores nothing.
- **B** is what most people expect. No passwords and no account at first: you type your email under a search,
  confirm by clicking a link (double opt-in), and every email has **Manage** and **Unsubscribe** links that work
  without logging in. A real login (magic link, later passkeys, 06-roadmap) only becomes worth it with favourites,
  "going to" and the other account features.
- **C** is closest to "notify me now" on a phone. Web push needs a web app manifest and a service worker, and on
  iPhone and iPad it works only in web apps added to the Home Screen (iOS/iPadOS 16.4 or later), where the permission
  prompt may only appear after the user taps a subscribe button. On Android and desktop browsers it works directly.

**Proposal: A, then B, then C**, each usable on its own.

## 4. Architecture

```
GitHub Pages (the site, unchanged: static)
   │  data/events.json + meta.json after every deploy
   ▼
Small server (proposal: Cloudflare Workers + D1 database)
   ├─ every 15 min: fetch events.json → diff with last snapshot → changes
   ├─ match changes × watches (same filters.ts / url.ts code as the site, bundled)
   ├─ send: email (provider API) · web push (VAPID) · nothing for feeds
   ├─ /feed?<search>       Atom / .ics for any search (channel A, stateless)
   ├─ /subscribe, /confirm, /manage, /unsubscribe   (channel B)
   └─ /push/subscribe      (channel C)
```

**Why Cloudflare Workers** (06-roadmap already leans that way): runs small TypeScript functions, has a built-in
database (D1) and timed jobs (Cron Triggers), and the free plan is enough for a long time. Today it includes 100,000
requests a day, 5 cron triggers per account, and D1 databases up to 500 MB. Alternatives: Supabase (Postgres +
functions), or a GitHub Actions cron that sends email (no database, so no self-service manage page; not recommended).

**Data we'd store** (and nothing else):

| Table | Columns |
|---|---|
| `subscribers` | id, email, confirmed_at, created_at, unsubscribe token, frequency (instant / daily / weekly), language |
| `watches` | id, subscriber id, search link (the `#/...` hash), label, created_at |
| `push` | id, watch id, endpoint + keys (per device) |
| `snapshot` | event id, fingerprint of the fields that matter, first_seen |
| `sent` | subscriber id, event id, change kind, sent_at (so nobody gets the same news twice) |

No tracking pixels, no click tracking, no analytics on emails.

**Email sending.** It must come from a domain you own (mail from a `github.io` address tends to land in spam), with
SPF and DKIM set, e.g. `alerts@<your domain>`. Candidates:
- **Resend:** developer-friendly. Its free plan sends 3,000 emails a month, at most 100 a day. US company.
- **Brevo:** Paris-based, with a free plan of 300 emails a day and EU hosting.
- **Scaleway TEM:** French, EU-hosted, 300 emails a month free, then €0.25 per 1,000.

With one message per person per deploy and about 4 deploys a week, 100 people means about 400 emails a week: inside
every free tier above. An EU provider makes the privacy page simpler.

## 5. Privacy (EU users; not legal advice)

- Tomáš is the **data controller**: a short privacy page says what is stored (section 4), why, for how long, and who
  processes it (Cloudflare, the email provider), with their data processing terms.
- **Double opt-in**, one-click unsubscribe (also via the `List-Unsubscribe` header), **delete everything** from the
  manage page, and unconfirmed sign-ups deleted after 7 days.
- Only email + watches + delivery records. No names, no IP logging in our tables.
- Feeds (channel A) need none of this.

## 6. What changes in the site

- A **bell button** next to the search box: "Notify me about this search". It shows the current filters in words
  ("Hackathons · Europe · free"), and offers *Feed*, *Email*, and (later) *Push*. This follows the design rules
  (07-design-vision): an icon first, one tap on phones, on hover on desktop.
- An "Alerts" section on the About page: what you get and how often, and a link to the privacy page.
- Each email: a short list of matching events (name, dates, place, next deadline), each linking to the event on the
  site, plus *Manage this alert* and *Unsubscribe*.

## 7. Related work it pulls in

- **Sponsors / partners as a filter (06-roadmap §3):** add a *Partners* facet (the field exists), and teach the
  Scout and Refresher to fill `partners` from events' "Sponsors" sections, each with a source. Needs Tomáš's OK for
  the agent playbooks; no schema change.
- **Near me:** a "within N km of a place" filter, computed from coordinates the events already have.
- **A "What's new" page and feed** from the same diff (useful with or without alerts).
- **Interest signals for the agents (04-data-pipeline):** how many watches exist per topic, type or country,
  counted without any personal data, can steer what the Scout looks for first.

## 8. Plan and effort (for the developer agent)

| Step | What | Needs approval for | Size |
|---|---|---|---|
| 0 | Change feed: diff each deploy's events, a "What's new" page + Atom feed | — | M |
| 1 | Worker with `/feed?<search>` (Atom + .ics); bell button → *Feed* | new deployment target, new workflow (deploy the Worker), new dependency (`wrangler` as dev tool) | M |
| 2 | Email alerts: subscribe/confirm/manage/unsubscribe, D1 tables, 15-min cron, privacy page | email provider account, domain DNS (SPF/DKIM), secrets | L |
| 3 | Partners facet + agents fill `partners`; "near me" filter | agent playbook change | M |
| 4 | Web push: manifest, service worker, push subscribe, VAPID keys | new dependency for push signing (or own small implementation), secrets | M |
| 5 | Deadline reminders for starred events (needs favourites synced to the server) | — | M |

Steps 0, 1 and 3 can be built and tested without any personal data. Each step ships with tests, as usual. The matching
runs the site's own filter code, so the existing filter tests cover it too.

## 9. Decisions for Tomáš

1. **Go ahead with A → B → C?** Or start straight with email (B)?
2. **Hosting:** Cloudflare Workers + D1 (recommended), or something else?
3. **Domain** for the server and for sending email: a subdomain of a domain you own, e.g. `alerts.` + your domain?
4. **Email provider:** EU-based (Brevo or Scaleway, simpler privacy story) or Resend (nicer developer experience,
   US)?
5. **Default frequency:** instant (per deploy) or daily digest? Proposal: instant, with digest as an option.
6. **Account-less (manage links in every email)** for now, and a real login only with favourites/social features?
   Proposal: yes.
7. **Partners:** may the agents start filling `partners` from event pages (step 3)?
