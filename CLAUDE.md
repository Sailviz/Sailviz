# SailViz

Sailing club race management: sign-on, start sequences, lap and finish recording, handicap and pursuit results, live
results screens, and sailors' own GPS activities (upload, analysis, social feed). Runs as a web app and as a Tauri
app (Windows and Android). Trackable (`Z:\Trackable`, separate repo) supplies LoRa trackers; SailViz is an ordinary
API client of it. `HANDOVER.md` describes that connection. Where it and this file disagree about SailViz, trust this
file, then the code.

## Never touch production

- Test only locally or on `dev.sailviz.com` / `api.dev.sailviz.com`. Never open, call or deploy to `sailviz.com` or
  `api.sailviz.com`.
- Don't run `Production-BuildandDeploy.ps1` or any `*:prod*` script. The user deploys, to dev as well.
- **Generated config is sticky.** `packages/{db,auth,queue,activity}` bake `src/config.ts` into `dist`, for whichever
  environment was built last. After a production build, `pnpm --filter worker dev` uses the production database (its
  `predev` doesn't rebuild `db`), and the web app alone uses the production auth server. `pnpm dev:dev:web` starts all
  three at once, so the worker can load the old `db` build before the API's `predev` replaces it.
  - Before running anything, check the `DATABASE_URL` host in `packages/db/dist/config.js` (print the host only) and
    `BASE_URL` in `packages/auth/src/config.ts`.
  - If either is production, run `pnpm --filter @sailviz/db build` and `pnpm --filter @sailviz/auth build` with
    `NODE_ENV` unset. That gives development config.

| | Local (`development`) | dev.sailviz.com (`test`) | Production |
|---|---|---|---|
| API | `localhost:3000` | 192.168.3.185 | 192.168.3.15 |
| Web | `localhost:5173` | 192.168.3.42 | 192.168.3.16 |
| Worker | local | 192.168.3.44 | 192.168.3.46 |
| MySQL | 192.168.3.193 | **same as local** | 192.168.3.18 |
| InfluxDB bucket (192.168.3.108) | `activities-dev` | `activities-dev` | `activities` |
| Queue prefix (Redis 192.168.3.25) | `DEV_` | `TEST_` | `PROD_` |
| MinIO (`assets.sailviz.com`), bucket `sailviz` | shared | shared | **shared** |
| Trackable | `api.dev.trackable.uk` | same | **same** |

- Local and dev share one database: a local schema push or data change shows on dev straight away.
- MinIO is shared with production. Uploading an activity or image from local or dev writes to production's bucket.
  Small test uploads are fine, but **never delete or overwrite anything in it**, including your own test files.

## Layout (pnpm workspace)

- `apps/api` (`@sailviz/api`): Express 5 + oRPC on port 3000, plus a `ws` server on 4001 for the start horn.
  - `src/contract.ts`: the oRPC contract, and **the source of truth for the API**. The web imports it from source
    through a tsconfig path, so changes show up as type errors there.
  - `src/contract-implement.ts`: maps the contract to handlers in `src/routes/*`.
  - `src/orpc.ts`: login and club checks, laid out like Trackable (`authed`, `adminOnly`, `requireOrg`,
    `requireOrgOwner`, `assertOrgOwns`).
    The only place that calls `implement()`; route files import `base` (public) or `authed` from it.
    `src/raceAccess.ts`: who may run a race, including the demo exception and sailors entering themselves.
  - `src/trackable.ts`: the only place that calls Trackable. `trackableFor(orgId)` gives a client using that club's key.
    `src/routes/trackable.ts`: what the web may ask for through it.
  - `src/raceTracking.ts`: creates, starts and stops the Trackable event of a race, keeps its boats in
    step, and gets their tracks for the replay (`components/layout/RaceReplay.tsx`).
  - `src/buoyTracking.ts`: asks moveable buoys' trackers where they are and saves it. `src/course.ts`: keeps a race's
    own copy of its buoys' positions once it has started.
  - `src/raceActivities.ts`: turns uploaded tracker logs into activities. `src/trackableWebhook.ts`: hears about them.
    `src/activityTrack.ts`: where an activity's track is stored.
  - `src/liveTracking.ts`: where a race's boats are now, for the live map. All viewers of a race share one stream from
    Trackable, opened for the first and closed after the last. In memory, so it needs a single API process.
  - `src/routes/updater.ts`: desktop app updates, served from MinIO.
- `apps/web`: Vite, React 19, TanStack Router/Query, shadcn, react-leaflet. `src/routeTree.gen.ts` is generated.
  - `routes/HRace`: handicap race control. `routes/PRace`: pursuit. `routes/SignOn`: club sign-on.
    `routes/Demo`: practice mode. `routes/club`, `routes/Cast`: public results and screens.
  - `routes/Dashboard` (club) and `routes/dashboard` (home, me) are both in git, differing only by case. Windows
    shows one folder; Linux would show two. Keep each file's tracked path when editing.
- `apps/worker`: BullMQ worker that runs activity analysis.
- `apps/desktop`: Tauri 2 wrapper around the web build. The Android app reads trackers over NFC.
- `packages/db`: Prisma 6 (MySQL) and the client, which adds includes to `user` and `organization` finds.
- `packages/auth`: better-auth 1.4 server and client. Tauri signs in with a bearer token from `localStorage`.
- `packages/activity`: GPX parsing and analysis (wind, tacks, gybes, laps, legs). `packages/queue`: BullMQ.
- `packages/types`: zod 4 schemas shared by the API and web.

Data: MySQL for everything relational, InfluxDB for activity positions (tag `activityId`), MinIO for GPX files, images
and desktop releases.

## Run, check, deploy

- Dev: `pnpm dev:dev:web` (API, web and worker). Read the config warning above first.
- Typecheck: `npx tsc --noEmit -p .` in `packages/*`, `apps/api` and `apps/worker`; in `apps/web`,
  `npx tsc --noEmit -p tsconfig.app.json`. On 2026-12-24 all passed except `packages/activity`: a worker build with
  `NODE_ENV=test` or `production` leaves its `src/config.ts` empty, because only `.env.development` exists there.
  `pnpm --filter @sailviz/activity generateConfig` fixes that.
- The API and worker load the packages from `dist`, so rebuild a package after changing it. The web reads `types`,
  `auth` and the API contract from source.
- Prisma: `pnpm prismagenerate`, `pnpm prismapush` (`db push`, no migrations). Push reads `packages/db/.env`, the
  shared dev database: ask first. If `db push` can't make a change safely, write a SQL script with its run order.
- `src/config.ts` files are generated from `.env.<NODE_ENV>`, gitignored, and **contain secrets**. Don't print or
  edit them, and leave them out of wildcards.
- Keep every `@orpc/*` package on the same exact version: mixed versions break the peer dependencies.
- Dev deploy: `Test-BuildandDeploy.ps1`, run by the user. It doesn't install packages on the servers: after a dependency
  change, run `npm install` in the API server's folder too. Before debugging dev, ask what is deployed there.
- **No test code in the repo**: no test files, configs or dependencies. Check logic with throwaway `tsx` scripts
  outside the repo. The Cypress folder is old; don't extend it.

## Working with the user

- **Never run `git commit`.** One feature at a time; check the previous one is committed before starting the next.
- Show a plan before changing code. Ask design questions, numbered continuously across messages, each with a
  recommendation. Don't re-ask answered ones.
- After each change: typecheck, say what was and wasn't tested, and list deploy steps.
- Don't change the Trackable repo from here unless asked.

## Conventions

- Contract first: `contract.ts`, then the handler, then the web.
- `new ORPCError("CODE", { message })`. Existing calls such as `new ORPCError("Org not found")` pass the message as
  the code, which gives a 500.
- Web: 4 spaces, single quotes, no semicolons, width 175 (`apps/web/.prettierrc`). API and packages: Prettier
  defaults. Don't reformat whole files.
- Units: race and lap times are unix **seconds**; `Activity.startTime`/`endTime` are seconds; positions and analysis
  times are **ms**. `Race.Time` is a string, compared as text.
- The active club is `session.session.activeOrganizationId`. Platform admins have `user.role` = `admin`. The old
  `admin-id` club gives no rights; the web only hides it.
- Comments explain why, in plain sentences.

## Decisions (and why)

- **Races:** any member of the club can run them, using their active club. Other clubs' records are `NOT_FOUND`.
  Public pages (results, cast) keep their open reads.
- **Sailors without membership** can enter themselves and edit only that entry, not its scoring, until the start
  sequence begins. Clubhouse screens use a shared club login, which the API can't tell from the race officer's, so
  only the web closes sign-on there.
- **Phone sign-on** (`/c/<slug>`, `routes/signOn.ts`, `phone-sign-on-page.tsx`): the address is on clubs' posters, so a slug never changes. It has
  its own public routes, because `result.create` needs a login; both save through `entries.ts`. Off for a club until `orgData.phoneSignOn` is on.
- **A phone only shows "You're signed on" for a successful answer from the server**; anything else is "NOT SIGNED ON", because clubs may use
  the list for safety. The phone makes a secret token for each entry, so trying again after losing the answer gives the same entry. It also
  proves later whose entry it is. Only a hash is kept, in `EntryClaim`: never in `Result`, which is sent to browsers.
- **Saving phone entries to an account:** a phone without a login keeps its entries' tokens (`lib/phoneEntries.ts`). `signOn.entries` shows what
  they are, and `signOn.claim` links them, once each. My Results claims the chosen ones when it opens, so signing up, logging in and GitHub
  all work the same way. The entry's club becomes a favourite if they have none yet. The club sign-on screen does none of this.
- **Logged-in sailors** sign on at the same page with their saved boat filled in (`signOnProfile`). "This is me" is a switch, because parents
  sign on children: only entries with it on are linked to the account.
- **Logins last 90 days** from the last weekly renewal. The cookie cache lasts 7 days, because a login is only renewed when it runs out.
- **The sign-on QR code** (Settings, club owners only) holds nothing but the club's address on this site (`VITE_BASE_URL`), so one from
  localhost or dev must not go on a poster. The PNG is drawn with a whole number of pixels per square, to print sharply.
- **Lists of entries reload every 5 seconds until the first fleet has its start time** (`lib/entriesRefresh.ts`), for entries made on phones.
- **Practice mode** (`/Demo`) may run races in `globalConfig.demoSeriesId` without membership.
- **Platform admins** use better-auth's admin role, as Trackable does. Easier to maintain alike. `adminOnly` reads the
  role from the database, so removing it works at once. Every page under `/admin` is guarded by `routes/admin/route.tsx`.
- **Boats and flags** without an `orgId` are standard ones, shared by all clubs and changed only by platform admins.
  Clubs add their own (`boat.org.*`, `flag.org.*`). `BoatOverride` holds a club's handicap for a boat.
- **Activities:** anyone logged in can see them and their GPS tracks; the public can't. Only the owner changes them.
- **Stored files:** the server always works out file names (`gpxKey`, `imageKey`), never the browser. `image.getURL` is
  public, so it only gives links to images. Club images need a club owner, public ones a platform admin.
- **Club roles** are owner and member (better-auth's club `admin` role isn't used). Owners change settings: everything in
  the web's Settings menu, checked by `requireOrgOwner` in the API and `OwnerOnly` in the web. Members run races. The
  shared clubhouse login should be a member.
- **Stripe ids** are only for the club's own members. `stripe.org` is public, for the live results page, but gives others only the plan and its
  status.
- **People** can only change their own account, profiles, likes and follows. `user.update` ignores the email.
- **Trackable:** contract tag `contract-v1.2.0`; the dev Trackable everywhere for now. Boat cards should show tracker
  status.
- **Race tracking:** the server makes a race's event when the race is added, and only the server sets `trackableEventId`.
  It starts with the start sequence and stops when results are calculated (handicap), submitted (pursuit) or the race is
  abandoned. Resetting a race leaves its event running. A race added while Trackable was down gets its event from the
  race's page, only before the start; not from the race screens, where the trackers picked at sign-on are already lost.
- **If tracking can't start**, the club's `trackableWaitToStart` decides: start anyway (default) or hold the sequence.
  Both show a pop-up; a held race can still be started without tracking. Earlier races holding a tracker are only
  stopped if someone presses the button.
- **Boats in Trackable:** only boats with a tracker are added to the race's event, and only the server sets
  `trackableParticipantId`. The web sends `trackerId` with `result.create`/`update` (left out: no change, null: take it
  off). It can change until the race starts. The entry is always saved; `trackingError` says what Trackable refused.
- `result.update` runs for every pursuit position, so it only calls Trackable when the helm, sail number, tracker or race changed.
- **Handicap finishes** use `result.finish`, which saves the finishing lap and the finish time together. With only the lap saved, a
  reload would show the boat as still racing, at the bottom of the race screen.
- **Race screens** change laps, finishes and retirements before they are saved. `use-race-saves.ts` holds back reloads until they are,
  or cards jump back to where they were for a moment.
- **Race replay:** every boat with a tracker or an uploaded track on one clock, opening at the first gun and going back 5 minutes.
  Each boat uses its tracker's high-res log, else its sailor's GPX, else its live points, and an icon shows which. A button by each
  boat opens its activity (laps, tacks). Every logged point is sent. Races without Trackable have a replay if anyone uploaded a track.
- **Uploads in the replay** end when the tracked boats do. Without tracked boats, 5 minutes after the last finish, or 3 hours after the
  gun. If Trackable is down they are still shown, and `trackingError` says why the others are missing.
- Signing on makes an empty activity: only one with an `s3Key` has a track. Sailors upload from the results table (`TrackCell.tsx`).
- **High-res logs become activities** (`raceActivities.ts`), for entries with a SailViz user. A sailor's own upload is kept. Each
  version of a log is a new GPX file named by its content (`…-tracker-<hash>.gpx`), so nothing is overwritten and a repeat
  changes nothing. Live points are never analysed: 5 seconds apart is too far for tacks and roundings.
- **No tracker data is thrown away.** The tracker logs one row for each GPS measurement, two a second, with the time it was made, and
  SailViz uses all of them. `withPosition` only leaves out 0,0 rows, from when the GPS had no position. Logs from firmware before
  this was fixed (December 2026) repeat positions at new times, so their distances and speeds are too high: update the tracker, don't
  filter here. Analysis must go by time, never by number of points.
- **Tracker lap times** (`TrackerLapTimes.tsx`, a button on the race's page) are only shown for now, next to the recorded laps. They will
  become the actual results later, so the timing is on its own in `apps/api/src/lapTiming.ts`. Every boat with a tracker gets them, with or
  without a SailViz user. A lap ends at the first crossing of the start line after the course's marks (one of three or more may be missed), up
  to 10 m past either end. Nothing is saved.
- **Pursuit races** in the lap times page: each boat is timed from its own start (`pursuitStartTime`), and nothing counts after the pursuit
  length. The order (`apps/api/src/coursePlace.ts`) is where the boats were when time ran out: laps, then marks rounded, then distance to the
  next mark, so the marks must be in the order they are sailed. Boats within 20 m of each other on the same leg are shown as too close to call.
- **Trackable's webhook** (`trackableWebhook.ts`): one per club, made with its key when the key is saved or a race is added, and made
  again if it was removed. It isn't made from a development computer, which Trackable can't reach. "Fetch High-Res Tracks" on the
  race's page does the same by hand. It doesn't ask trackers to upload: they keep trying by themselves until it works.
- **Abandoned races** keep their entries and laps, are left out of the series results, and can't be run again: add a new
  race.
- **Buoy positions** only change when someone presses the button on the race's page, never by themselves at the start: the
  race officer has to look at the course first. A tracker answers at once if its GPS is on. One that is asleep is
  woken, and the officer presses again about a minute later. Without an answer the last known position is used, and the page says so and how old it is.
- **Once a race has started its buoys don't move.** `CourseBuoy.lat`/`lon` keep where they were (null before the start),
  because clubs reuse their buoys. Resetting the race clears them. Read a race's marks through `atRacePosition`.
- **Laps in a race** are timed at the course's two buoys marked "Start line" (`isStartLine`), whatever their names. A course
  without exactly two gives an error on the activity and no laps, never a guess. No course: marks are inferred as before.
- **Every new race's course begins with the club's start line**, if exactly two of its buoys are marked "Start line"
  (`defaultCourse`). Copying a course without a line keeps the race's own. The line's
  buoys aren't listed as part of the course: the web shows one line on the map, and "Add Start Line" if it is missing.
- Every map draws a race's course with `CourseLayer.tsx`. An activity's map gets its race from `activity.find` (`raceId`).
- Buoys' trackers are left out of the sign-on list. A tracker can be on one buoy only.
- **Live map** (`LiveRaceMap.tsx`): on the live results page and from a button on the race screens; not on Cast. Open to everyone
  unless the club turns off `publicLiveMap`: then only people whose active club it is see it. SailViz uses the club's key, so the event needn't be public in Trackable. It sends positions by result id, only
  while tracking runs, and nothing about the trackers. The replay still needs a login.
- To stop a stream from Trackable, pass its signal to `trackableFor(orgId, { stream: signal })`. Node can lose a signal inside a
  `Request`, which leaves the stream open.
- **Tracker status** on the boat cards is only for whoever runs the race. Late after 6 missed reports (at least 30 s), lost
  after 24 (at least 2 min), using the event's `positionRate`, which is set in Trackable (5 s by default).
- **Before the start** trackers are asleep and silent. "Wake Up Trackers" on the race screens turns on the GPS of the boats' and
  moveable buoys' trackers (`wakeTrackers.ts`), a second apart because they share a radio channel. They answer with their
  status, and go back to sleep by themselves after 30 minutes unless the race starts. Waking interrupts an upload, which resumes when they do. It is only sent when someone presses a
  button, so opening a page never uses up batteries.
- **Horns** (`horns.ts`, `routes/horn.ts`): a horn sends its serial number in the `X-Horn-Id` header when it connects to `ws.ts`, and a club
  owner adopts it under Settings, Hardware, while it is connected, which catches typing mistakes. The socket is for horns only: people sound
  them with `horn.sound`, which takes serial numbers and only sounds the club's own. One request sounds all the club's horns, so they sound
  together. Connections are in memory, so this needs a single API process. The firmware is in `Z:\Horn`.
- Whether a race is live is decided by `isRaceLive` (`lib/liveRace.ts`) everywhere. Abandoned races aren't.
- **Trackable keys:** each club has its own key in `TrackableConnection`, never in `orgData`, which is sent to browsers.
  Only `keyStart` (10 characters, as Trackable shows) leaves the API. The key is stored unencrypted. Club owners set it; a
  platform admin turns Trackable on for the club under `/admin/clubs`.
- Trackable refusing a key is reported as `BAD_GATEWAY`, never `UNAUTHORIZED`, which would mean the user's own login.
- All of this goes to production together, with the new Trackable.

## Trackable today

- `Race.trackableEventId` and `Result.trackableParticipantId` link the two systems.
- Types come from `@trackable/contract`, a private git package. It is a dev dependency that tsup bundles, because the
  API server can't install it. `TRACKABLE_URL` in `apps/api/.env.*` sets the address.
- Calls use the key of the club that owns the race, so sailors who aren't members can sign on with a tracker.
- The old `Tracker` table and `orgData.trackableOrgId` are out of the schema. Each database keeps them until
  `release-2-drop-old-tracker.sql` is run, after the new version is deployed there. `RELEASE.md` has the release steps.
- Trackable rules that affect SailViz: FINISHED is final; trackers can only be assigned while DRAFT; a tracker can be
  in one running event, and on one participant per event.

## Known problems

Found by reading the code on 2026-12-24. Not fixed.

- `organization.create` (admin "Create New Club") makes a club without `orgData`, which club pages expect, and ignores the
  admin account shown in the form. The admin club page lists members through better-auth, which only allows members.
- `series.delete` fails with a foreign key error for a series that has races. No page uses it.
- `userHasPermission()` in the web returns true for any logged-in user.
- In better-auth endpoints, `ctx.json(body, { status })` ignores the status and sends 200. Throw `APIError` instead.
- `auth/src/plugin.ts`: `sessionByToken` cuts the bearer header with `slice(2, 32)`, so it can't match a token.
- The session cookie cache lasts 7 days, so a revoked session may keep working that long. That includes a banned user, and
  better-auth's own admin calls after the role is removed.
- Renewing a session (about weekly for cookie logins, daily for bearer ones) fails if several requests do it at once: MariaDB error 1020, seen
  as a 500. Cookie logins mostly avoid it through the cache; bearer (Tauri) logins may not.
- `/autoLogin/$UUID` calls `authByUuid`, which the auth plugin doesn't have.
