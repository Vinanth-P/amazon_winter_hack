# Blanket Run

[Open Blanket Run](https://blanketrun-india.amplify.app/) · [Try the practice run](https://blanketrun-india.amplify.app/?practice)

**Two volunteers try to pick up the same ten blankets. Halfway to the shelter, the request falls to four. Who has the other six, and where should they go?**

Blanket Run is a shared dispatch board for winter relief groups across India. Collection points log donations, night shelters post what they need tonight, and volunteers claim pickups. Only one volunteer gets a bundle. When a shelter cuts its request mid-route, the carrier gets an alert and a suggested shelter for the extra items. Every handoff ends in a receipt that the donor can follow with a tracking code. All people, places, and donations in the demo are fictional.

[![CI](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml/badge.svg)](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml) [Winter Hacks writeup](SUBMISSION.md) · [Verification results](test-results.txt) · [Demo narration](narration.md)

[Run locally](#open-the-local-demo) · [Try the race](#try-the-race) · [Architecture](#how-the-data-moves) · [Verification](#verification)

Earlier build · [Download the 2:59 demo video](docs/Blanket-Run-Winter-Hacks.mp4) · [Download captions](docs/Blanket-Run-Winter-Hacks.srt)  
The recording shows an earlier release. The current app adds email sign-up, self-service relief groups anywhere in India, Amazon Location, live run tracking, street reports, bilingual notifications, messages and voice calls, an Android build, and the Fieldwork redesign.

![Fieldwork landing page with a forest-green blanket delivery illustration, guest actions, and the live Delhi inventory](docs/landing.png)

## Current release

**Fieldwork** is the default visual design throughout Blanket Run. Warm ivory backgrounds, forest-green navigation, serif headings and illustrated inventory totals give the public site and staff workspaces a consistent identity. An evening mode uses deep green surfaces and amber actions for night shifts.

- **Dispatch** brings inventory totals, a priority request or run, an interactive map, live activity, and active deliveries onto one screen.
- **Volunteer** uses a mobile-first map and pickup/drop-off flow with fixed bottom navigation, English or Hindi, large handoff controls, and an expandable trip sheet.
- **Shelters and donors** get incoming-delivery status, receipt confirmations, donation tracking, and guest reporting forms.
- **Relief groups** have isolated boards, expiring QR invitations, coordinator approval, ownership transfer, and a bilingual notification center.
- **Anywhere in India.** A group sets its operating area by GPS or city search with a 1–500 km radius, and places and street reports outside it are refused.
- **Messages and calls** give each group a group chat, a volunteers room, coordinator announcements, a chat per delivery and direct messages, plus peer-to-peer WebRTC audio calls with no audio stored on AWS.
- **Android build** wraps the same interface and keeps GPS, spoken turns and route-change alerts running in the background during a run.

![Fieldwork coordinator dispatch board showing inventory, the Delhi map, priority actions, activity, and active runs](docs/dispatch.png)

[Local proof and AWS deployment](docs/aws.md) · [Comparison method](docs/comparison.md) · [Usability exercise](docs/testing.md)

## Who it is for

| Role | What they do in Blanket Run |
| --- | --- |
| Coordinator | Sets up groups and places, approves members, reviews guest reports and offers, and prioritizes live runs |
| Volunteer | Claims pickups from a phone, navigates in English or Hindi, handles route changes, and confirms street handoffs or returns |
| Night shelter | Posts and edits tonight's needs, sees assigned pickups before GPS connects, then a live dot and ETA, and confirms what arrives |
| Donor | Offers items at a public point, saves a private link, and follows a 4-step delivery tracker without an account |

## What the demo proves

| Check | Observed result |
| --- | --- |
| 20 simultaneous claims on one bundle | 1 reservation and 19 conflicts |
| Request drops from 10 to 4 after collection | 4 stay allocated, 6 wait in the volunteer's care, and the volunteer gets an alert within one refresh |
| Two shelters confirm receipt | Paharganj receives 4, Yamuna receives 6 |
| Inventory | Available blankets fall from 50 to 40, delivered blankets rise from 0 to 10, and the ledger stays at 230 items |
| Sign-in and roles | The API verifies a Cognito ID token and checks membership on every staff action. Pending sign-ups wait for coordinator approval, and a volunteer cannot confirm a shelter receipt. |
| Live tracking and donor privacy | Coordinators see moving dots, shelters see live ETA, and donor `/api/track` responses show 4-step progress and ETA with no volunteer names or GPS coordinates. The road preview uses only public stops |

[test-results.txt](test-results.txt) has the full output of each automated suite.

## Set up a group anywhere in India

Open **Start or join a relief group**, then **Start a relief group**. Choose **Use my location** or search for a city, landmark or PIN code and select a result. A group can cover a radius of 1–500 km. Its center is rounded to two decimal places. Leave the area blank for nationwide search without a group radius. Coordinators can change it later in **People**.

Add a collection point and a shelter in **Places**. At the site, use **Use my current location** to save a precise pin, or select an address manually. Choose public handoff points because anyone with the group link can see those pins. The service area applies to new places and street reports. To move the area, keep all active permanent places inside the radius or retire them first.

The local live preview needs Docker, an AWS login with Amazon Location access and an existing Cognito preview configuration. In PowerShell, use the following commands to keep board data local and use real address search, map tiles and routes. AWS calls may incur charges.

```powershell
$env:LOCATION = "amazon"
$env:MAPS = "amazon"
npm run start:email
```

Open [the group picker](http://127.0.0.1:5188/?groups) on the same computer. GPS needs permission. Location quality and route coverage vary. The Delhi example is still available in **Practice**.

## Open the local demo

Use Node 22.12 or newer, npm, and Docker with Linux containers and Compose v2. From a fresh checkout, run these commands in the project folder. In Windows PowerShell, use `npm.cmd` if script execution is disabled.

```sh
npm ci
npm start
```

Open **http://127.0.0.1:5188**. Sign in with the displayed local demo password. The preview uses a local sign-in service, persistent DynamoDB Local data in `br-preview-data`, and recorded or simulated route estimates. MapLibre displays [OpenStreetMap](https://www.openstreetmap.org/copyright) streets over the internet, and address suggestions come from a small set of Delhi and Ahmedabad examples. The preview works without AWS credentials. Stop the app with Ctrl+C, then run `docker compose -p blanket-preview stop` to stop the preview database.

For an empty group, set `SEED=empty` before `npm start` (in PowerShell, `$env:SEED="empty"`). That selects a separate table. Sign in as Ananya, add **Karol Bagh** as a collection point and **Paharganj** as a shelter, then open **Places** to edit the shelter and link its staff account. Unset `SEED` and restart to return to the sample board.

To compare the original design proposals on the same sample board, open [the coordinator style comparison](http://127.0.0.1:5188/?styles=compare) while the local server is running. The separate [pickup-method comparison](http://127.0.0.1:5188/?compare) models group chat, coordinator approval, and Blanket Run.

The [verification workflow](docs/aws.md) uses separate test boards.

| Role | Accounts |
| --- | --- |
| Coordinator | Ananya Singh |
| Volunteer | Aarav, Meera, Rahul, Isha, Kavya, Dev, Riya, Kabir, Asha |
| Shelter | Paharganj Shelter, Yamuna Night Shelter, Mandir Marg Home, Nizamuddin Shelter, Gole Market Home |

Each browser tab keeps its own sign-in, so you can open a volunteer in one tab and a shelter in another. The optional `npm run dev` command signs in against the configured Amazon Cognito user pool.

For a two-minute solo run, open [the practice walkthrough](http://127.0.0.1:5188/?practice). Build and export the practice for offline judging or a workshop with these commands.

```sh
npm run build
npm run standalone
```

Open `dist/practice.html` directly. The standalone walkthrough needs neither sign-in nor a database.

## A one-blanket walkthrough

1. Open **Donate blankets or jackets**. A guest can offer one blanket or a sized jacket without an account. Choose a demo collection point manually, search an area by address, or run a one-time distance check on the device. Confirm that the items are usable and yours to give, then save the private link.
2. In another tab, sign in as **Ananya Singh**. The dashboard shows pending drop-offs. Accept or decline an offer. Acceptance reserves no stock, and the donor can cancel before receipt. Open offers expire at the end of the selected day in Delhi.
3. At the hub, check the short code on the donor's screen and compare the physical items to the offer. Choose **Confirm drop-off** only for an exact, usable delivery. Both people now see a tracking receipt. A walk-in without an offer can use **Add donation** at the desk.
4. In a third tab, sign in as **Aarav** and claim the single blanket. Expand **Going solo** to invite **Meera**. In another tab, Meera can join or decline. Paired volunteers and the coordinator share a run chat with the last 12 messages. Only Aarav can collect, reroute, or return the bundle. Calling opens the device dialer with a known number.
5. Confirm pickup and allow location access when prompted. Choose **Voice on** to hear directions. In a shelter session, **Paharganj Shelter** confirms receipt. Reopen the donor link and choose **Track my donation**. Chat and live location end with the run.

The roster and points are fictional. Do not take supplies to these map pins or enter real contact details. Closed offers may be pruned seven days after their due day.

## Driving and live location

- For a multi-stop run, start on the fresh sample board as Aarav and choose **Claim 2 stops** on the 16 blankets at Rajendra Place. One transaction reserves 10 for Paharganj and 6 for Yamuna. If a reserved allocation drops before collection, the entire reservation releases. After collection, excess stays with the carrier until rerouted or returned.
- Maps render lazily with MapLibre GL using Amazon dark and light styles (`political-view=IND`), switching street labels to Hindi with bundled Noto Sans Devanagari when Hindi mode is on. Routes use Amazon Location live-traffic car or scooter estimates, cached for 5 minutes. [Google Maps directions](https://developers.google.com/maps/documentation/urls/get-started) opens external turn-by-turn navigation.
- GPS starts on confirmed pickup for the carrier. Switching workspace tabs keeps it active. Hiding the browser pauses it. **Stop GPS** pauses sharing for the run in this tab until **Start GPS** is selected. The browser filters out fixes with accuracy worse than 75 m or jumps faster than 120 km/h, smooths the dot, triggers an off-route reroute after two fixes beyond 80 m (at most once per 60 seconds), and shows an arrival prompt after two fixes within 60 m. No GPS reading transfers stock.
- A turn banner follows the current leg. **Voice on**, **Repeat instruction** and **Mute** control the device's speech engine. English and Hindi pronunciation depend on installed voices. The recorded Karol Bagh to Paharganj route includes turns. Simulated straight lines have no turn instructions. Use **External navigation** for optional Google Maps directions.
- Keep the trip visible. Hiding it pauses spoken guidance, GPS updates and live position uploads. The browser requests Screen Wake Lock when supported.
- While GPS is active, the carrier's browser sends server-authorized position updates to `POST /api/positions/<runId>`. Positions live in DynamoDB under `pos#<runId>` with a 10-minute TTL and are deleted immediately when the run ends.
- Coordinators see live moving dots for active runs on the dispatch map and can tap any dot to open run details. Receiving shelters see an **Arriving in X min** live map for each incoming run.
- Choosing **Share trip** creates a revocable `?follow=<token>` link backed by a server token with a 30-minute TTL. Anyone with that link can view the live run until the volunteer stops sharing or the delivery completes, after which the token returns HTTP 404.
- To use live Amazon Location locally, set `LOCATION=amazon` before starting the preview with configured AWS credentials. Map, route, and address requests can incur AWS charges. The offline practice file makes no network requests.

## If someone is sleeping outdoors

Choose **Report people in the cold** from the landing page. A guest can submit a rounded phone location or search a nearby landmark, estimate group size, and choose what is needed without entering names or identifying details. Reports expire at 10:00 IST. The API caps open reports at 40 and limits each client to 3 reports per hour.

A coordinator on **Dispatch**, or an approved volunteer within 200 m of the report, can verify it into a street delivery stop. Volunteers claim and pick up supplies for that stop just like a shelter. At the stop, the carrier confirms the handoff or chooses **Nobody here** and confirms **Confirm return to stock** once the items are back at the collection point. Public boards and donor tracking never expose the street coordinates or report note.

![Fieldwork mobile volunteer app showing a mapped pickup and delivery, filters, and the claim action](docs/roads.png)

## Try the race

1. Sign in as Ananya Singh. Open the account menu and choose **Reset local demo** before a fresh run.
2. Open two more tabs and sign in as Aarav and Meera. In both, choose **Claim pickup** on the urgent **10 blankets** at Karol Bagh Hub before the next refresh. One volunteer gets it. The other sees "Already claimed. Choose another pickup below."
3. The winner confirms pickup. In a fourth tab, sign in as Paharganj Shelter and change the blanket request from 10 to 4.
4. The volunteer hears a chime, feels a vibration on supported phones, and sees "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop". Accept the new route to Yamuna Night Shelter.
5. Paharganj confirms 4. Sign out, sign in as Yamuna Night Shelter, and confirm 6. Check the volunteer's receipt and the coordinator's inventory: 230 items, none lost.

## Follow a donation

When a coordinator adds a donation, a receipt shows its 8-character tracking code, a QR code, and a link. Donors open the link, or enter the code on the landing page, to see a 4-step timestamped progress view (Donated, Claimed, Collected, Delivered), an active ETA and route overview when items are moving, and every verified delivery stop. The page refreshes automatically.

The `/api/track/<code>` response sanitizes all volunteer fields. Volunteer names and live volunteer coordinates never appear in the donor page or its network responses. Finished donation families archive automatically to `track#<code>` items after 2 hours so tracking links keep working after the live board clears old runs.

![Fieldwork donation tracking page showing 4 blankets delivered to Paharganj Shelter and 6 to Yamuna Night Shelter](docs/tracker.png)

## Coordinator handbook

### Start or join a relief group

1. Choose **Start or join a relief group**. Sign in or create an account and verify your email. You can use one account for multiple groups.
2. Choose **Start a relief group**, enter its name and confirm. You become owner and coordinator of that group alone. Each group starts empty and unlisted. Add a collection point and shelter under **Places**.
3. In **People**, create an expiring invitation. Share its link, QR code or code privately. **Revoke all invitations** invalidates outstanding codes. Existing members keep their access.
4. Applicants choose **Join as a volunteer** or **Register a shelter**. A coordinator reviews requests in **People** and assigns shelter staff to a specific shelter. A code alone grants no staff access. Coordinators can reject applications, suspend access or promote approved members. Only the owner can transfer ownership to another approved coordinator.
5. Use the guest links in **People** for donations and street reports. Share tracking links in full so they open the right group. Guest links are accessible to anyone who has them. There is no public directory or organization verification. A localhost QR code or link works only on the computer running the preview.

### AWS operator setup

Follow these steps to run Blanket Run for a real volunteer group on your own AWS account. Full resource details and flags are in [docs/aws.md](docs/aws.md).

1. **Optional legacy board access.** Only the original single board uses `coordinators.txt`. Leave it absent for self-service groups. Each listed address can receive an invitation when running the setup below.
2. **Create or update the Cognito user pool.** Run `npm run auth:setup`. It configures the `blanket-run-accounts` pool, invites the emails in `coordinators.txt`, and writes pool IDs to `cognito.json`.
3. **Preview the cloud resources.** Run `npm run deploy -- --plan` to inspect what will be created without changing AWS.
4. **Deploy to AWS.** Set `ALARM_EMAIL` for error alerts and apply the deployment:

```sh
ALARM_EMAIL=you@example.org npm run deploy -- --yes --lock
```

Confirm the Amazon SNS email subscription to receive Lambda error alerts. The command above password-protects the website. Add `--budget` for the optional $10 monthly AWS Budget alert.
5. **Set up your first places.** Create your group as above and use **Places** to manage collection points and shelters.
6. **Approve your team.** Volunteers and shelter staff sign up with their email and a 6-digit code. Open **People** to approve each person as a volunteer or shelter staff member, promote co-leads, or suspend access.
7. **Estimate usage.** See the [illustrative workload](docs/aws.md#rough-monthly-cost). Include actual Amazon Location usage and browser preflight requests when forecasting costs.

## How sign-in works

- **Demo signup** with `npm start` or `npm run dev:local` uses test accounts. It displays the six-digit code directly in the dialog and sends no email. Use fictional details. The sign-in simulator forgets its test accounts when it restarts.
- **Real email on localhost** uses `npm run start:email`. Stop the demo server first since both use port 5188. On a new machine, an authorized AWS operator can run `npm run auth:setup -- --local-email` once to create or reuse the Cognito signup pool and public browser client. This can incur AWS charges. The IDs are saved in the ignored file `.env.cognito-preview.json`. No invitations are sent by this setup step. Cognito stores real accounts and sends signup and reset codes. The app, a separate initially empty board, and membership approvals stay local.
- **Notifications** in the bell include membership decisions, new offers, urgent requests, chat, collection deadlines and approaching volunteers. Choose English or Hindi, mute categories, open related actions or mark notices read. History and preferences live in this browser, scoped by group and account. The app detects updates while open. Optional browser alerts require permission and an open tab. There is no closed-browser push, offline event replay or operational email delivery.
- Applicants stay pending until a coordinator approves them on **People**. Unapproved users cannot claim pickups or request paid route estimates.
- The browser signs in with Cognito directly, keeps tokens in `sessionStorage` for that tab, and renews them before expiry (surviving brief offline drops).
- The API verifies the Cognito ID token on every write and private read, and resolves the current role from the group membership record.
- Anonymous reads omit volunteer names, unverified street reports, and street coordinates. Team chat is restricted to run participants and coordinators.

## How the data moves

```mermaid
flowchart LR
    U[React and MapLibre GL] -->|sign in| C[Amazon Cognito]
    U -->|vector tiles| M[Amazon Location Maps]
    U -->|reads and token-signed changes| N[Node adapter, local]
    U -->|API Gateway HTTP API| L[AWS Lambda]
    N --> H[Shared TypeScript handler]
    L --> H
    H -->|verify ID token| C
    H -->|routes and places, 5-min cache| G[Amazon Location Routes and Places]
    H -->|conditional transaction| D[(DynamoDB Local or DynamoDB)]
    F[Amplify Hosting] -. hosts .-> U
```

Signed-in boards poll for new revisions. Group requests use `/g/<group>/board?rev=<N>` at the API Gateway origin on AWS, with `/api` as the local development prefix. Unchanged revisions return a compact response, and JSON payloads over 1 KB are gzip-compressed when the client supports gzip. Each ledger write carries a client UUID and runs inside a DynamoDB `TransactWriteItems` call that updates the versioned board and writes an operation receipt (with a 7-day TTL) together. Retries with the same operation ID return the original result, while conflicting revisions reload and revalidate.

Active points, shelters, needs, bundles, runs, and the latest 60 events live in one versioned board item per group (`group#<id>#board`) so inventory stays exact. Group membership, invitations, ownership and scoped guest links keep relief groups independent. Separate DynamoDB items store archived donation journeys (`track#<code>`), active street reports (`report#<id>` with 10:00 IST expiry), server-authorized live positions (`pos#<runId>` with 10-minute TTL, deleted on run end), and revocable share tokens (`share#<token>` with 30-minute TTL).

## Project map

| File | What it does |
| --- | --- |
| `model.ts` | Board types, sample data, sign-in roster, and ledger counts |
| `engine.ts` | State transitions, permission checks, custody log, street report rules, and ledger invariants |
| `api.ts` | Shared HTTP handler for local Node and Lambda: routes, ID token check, DynamoDB transactions, archiving, live positions, share tokens, and gzip |
| `auth.ts`, `people.tsx` | Cognito ID token verification, group membership, and coordinator approval screen |
| `groups.tsx`, `group-store.ts`, `scope.ts` | Group creation, membership, expiring invitations, ownership transfer, and scoped API paths |
| `notifications.tsx`, `priority.ts` | Bilingual notification center and the next dispatch action |
| `location.ts`, `roads.ts`, `street.tsx`, `map-view.tsx` | Amazon Location routes and place search, 5-minute cache, lazy MapLibre GL maps, and Hindi street labels |
| `gps.ts`, `RideMap.tsx`, `TripStops.tsx`, `Rider.tsx` | Volunteer GPS filtering and smoothing, arrival prompt, Wake Lock, route stops, and mobile volunteer screens |
| `positions.ts`, `travel.tsx`, `map.tsx` | Live position helpers, revocable `?follow=` page, paired runs, run chat, and coordinator live map |
| `places.tsx`, `report.tsx` | Empty-board coordinator setup, place editing and retirement, and anonymous street reports |
| `journey.ts`, `track.tsx`, `parts.tsx` | Tracking codes, donation journeys, 4-step donor tracker, and donation receipt with QR code |
| `alert.ts`, `volunteer.ts` | Route-change chime and vibration alerts, and Hindi volunteer labels |
| `session.ts`, `landing.tsx`, `intake.tsx` | Browser Cognito sign-in, per-tab sessions, landing page, and guest donation offers |
| `main.tsx`, `Delivery.tsx`, `art.tsx` | Signed-in app shell, dispatch, inventory, runs, shelters, and illustrations |
| `style.css`, `fieldwork.css`, `front.css`, `rider.css` | Shared Fieldwork palette, type, responsive public views, and mobile volunteer layout |
| `CoordinatorStyles.tsx`, `coordinatorStyles.css` | Interactive Fieldwork, Night Shift, and Kindred design previews |
| `practice.tsx`, `comparison.ts` | Offline solo practice mode and pickup-method comparison |
| `dev.ts`, `scripts/start.ts`, `scripts/dev-local.ts`, `scripts/cognito-local.ts` | Local server, preview runner, and local Cognito stand-in |
| `scripts/auth-setup.ts`, `scripts/deploy.ts` | Cognito pool setup and AWS CLI deployment script |
| `scripts/night-sim.ts`, `scripts/story-demo.cjs` | Nightly polling load simulator and full video-story Chrome walkthrough |
| `unit-test.ts`, `test.ts`, `deploy-test.ts`, `place-test.ts` | Unit, DynamoDB Local, offline deploy, and place search tests |
| `browser.cjs`, `field-test.cjs`, `practice-test.cjs`, `scripts/b4-test.cjs`, `scripts/gps-test.cjs`, `scripts/setup-test.cjs`, `scripts/group-flow.cjs` | Chrome end-to-end tests |
| `receipt.ts`, `template.yaml`, `amplify.yml`, `compose.yaml` | Local SAM receipt check, AWS SAM template, Amplify config, and DynamoDB Local setup |

## Verification

All automated suites run with blanked AWS credentials against DynamoDB Local, the local Cognito stand-in, and recorded Amazon Location fixtures.

- `npm test` runs `poll-test.ts`, `unit-test.ts`, `test.ts`, and `deploy-test.ts` in an isolated DynamoDB Local table. It tests custody logs, journeys, archiving to `track#<code>`, `?rev=N` and gzip, Cognito ID tokens, 20-way claim concurrency, live positions, street reports, group creation and isolation, invitation expiry and revocation, ownership and role checks, notification transitions, and the offline `npm run deploy` plan and throttles.
- `npx tsx place-test.ts` verifies Amazon Places search, `GetPlace` storage lookups, and empty-board setup.
- `npm run build` runs TypeScript type-checking, Vite production bundling, and the Lambda bundle (`lambda/index.cjs`).
- `npm run standalone` then `npm run test:practice` build and verify the offline `dist/practice.html` file with zero network requests.
- `npm run test:setup` starts an isolated empty board, sets up places by address search, links shelter staff, and verifies anonymous street report submission, verification, delivery, and **Nobody here** return.
- Against a running `npm run dev:local` server (disposable board, since browser tests reset sample data):
  - `npm run test:groups` exercises mobile group creation, invitation signup, volunteer and shelter approval, rejection, notification history, revocation, ownership transfer and independent boards in the local simulator.
  - `npm run test:b4` verifies live coordinator moving dots, shelter "Arriving in X min" live map, donor 4-step progress and ETA with zero volunteer names or coordinates in `/api/track`, and revocable `?follow=<token>` share links returning 404 after delivery.
  - `npm run test:gps` simulates 20 GPS fixes along a route, checks filtering, smoothing, recenter, two-fix arrival prompt, and tab visibility pause and resume.
  - `npm run test:field` checks donor address search, guest donation intake, paired volunteer travel, chat, multi-stop routes, and mobile layouts.
  - `npm run test:ui` signs in across five browser tabs and checks wrong-password errors, seven phone widths, the simultaneous claim race, 20-second offline session recovery, the mid-route 10 to 4 and 6 split, offline receipt blocking, donor tracking, email sign-up with coordinator approval, and forged token rejection.
  - `npm run demo:story` walks through the full video shot list in phone-sized Chrome windows (`PACE_MS=150` for fast checks, default `1200` for recording, optional `CAPTURE` folder for keyframe screenshots, optional `BASE_URL` for a deployed site).
- `npm run proof` (run after `npm run test:ui`) reads the board through the packaged Lambda with AWS SAM CLI and checks the 4 and 6 receipt.

GitHub Actions runs the build, unit, DynamoDB, practice, setup, groups, India location selection, GPS, B4, field, and UI suites on pushes and pull requests through `.github/workflows/ci.yml`.

For the Fieldwork redesign, the production build and offline practice test passed. The live local preview was checked across coordinator, volunteer (English and Hindi), shelter, group, notification, login and guest form screens, with responsive viewport checks from 320 to 1440 pixels. See [the recorded verification results](test-results.txt) for the earlier functional and concurrency suites.

## AWS SAM

Install AWS SAM CLI and keep Docker running. From the project directory, run these commands after `npm ci`. The local template uses Docker Desktop's `host.docker.internal`. On Linux, set `DB_URL` in `sam-env.json` to a reachable database endpoint inside your Docker network.

```sh
npm run db
npm run init
npm run build
sam local invoke Dispatch --region ap-south-1 --env-vars sam-env.json -e event.json
```

This reads the development board on port 18141. The persistent `npm start` preview uses its own table on port 18145. A 200 response contains the serialized public board. For single-session local API testing, run `sam local start-api --region ap-south-1 --env-vars sam-env.json --port 3019 --warm-containers EAGER` and `npm run sam-ui` in another terminal on port 5179.

## AWS preview and pilot limits

The password-protected Mumbai deployment uses individual Cognito accounts. In the [19 December live check](docs/live-check-2026-12-19.md), two volunteers claimed the same bundle and only one succeeded. A shelter reduced its request from ten blankets to four, and another shelter received the other six. Across three test runs, all 15 blankets reached their destinations.

GPS was simulated. One receipt needed a retry and concurrent test sessions triggered Lambda throttling. Physical-device testing and an NGO pilot remain open. See the [AWS guide](docs/aws.md) for setup and monitoring.
