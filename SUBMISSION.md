# Blanket Run: Every donated blanket, accounted for

## Who it is for

Blanket Run is built for coordinators at Delhi winter-relief collection points, volunteers who carry supplies, night shelters that receive deliveries, and donors who want proof that their items reached a shelter.

## The problem

Two volunteers can leave for the same donation. A shelter can receive supplies from another group while a volunteer is already on the road. Chat groups and spreadsheets do not stop double claims or warn a carrier when a shelter cuts its request, and donors rarely learn where their blankets went.

## What we built

Blanket Run gives collection points, volunteers, and shelters one live record of available stock, active runs, and remaining shelter needs.

In our fictional Delhi walkthrough, two volunteers tap **Claim pickup** on the same 10 blankets at once. Only one gets the reservation, and the other sees why. Volunteers can hold one reserved pickup at a time so one person cannot lock the board. When Paharganj Shelter cuts its need from 10 to 4 after pickup, the carrier hears a chime, feels a vibration on supported phones, and sees that 6 blankets need a new stop. Accepting the reroute assigns those 6 blankets to Yamuna Night Shelter after a fresh server capacity check. Both shelters confirm receipt separately, moving 10 blankets from available to delivered while the ledger stays at 230 items.

The app covers the full nightly workflow across four roles:

- **Account sign-up and group roles.** Anyone can register with an email address and a 6-digit confirmation code. New accounts stay pending until a coordinator approves them on the **People** screen, assigns them as a volunteer or shelter staff member, promotes co-leads, or suspends access. Sessions survive brief offline drops and renew automatically when the connection returns.
- **Coordinator setup and places.** On a fresh board (`SEED=empty`), the coordinator sets up the first collection point and shelter by searching addresses with Amazon Places (`GetPlace` storage lookups). Coordinators can add, edit, and retire places without losing past receipts, and link shelter staff accounts directly from each place. A dispatch alert highlights the next run or request that needs coordinator attention.
- **Live maps, traffic routing, and volunteer GPS.** A lazy-loaded MapLibre GL map renders Amazon dark and light styles with the India political view (`political-view=IND`) and Hindi street labels when the volunteer toggles Hindi (with Noto Sans Devanagari bundled). Routes use Amazon Location live traffic for car or scooter travel, with Hindi turn-by-turn step data and a 5-minute in-memory cache for routes and Delhi address searches. During a run, client-side GPS filtering drops readings worse than 75 m accuracy or faster than 120 km/h, smooths the dot, triggers an off-route reroute after two fixes beyond 80 m (at most once per 60 seconds), and prompts arrival after two nearby fixes within 60 m while keeping delivery handoff manual. Screen Wake Lock keeps the display on while visible, and hiding the tab pauses GPS and position uploads until the volunteer returns.
- **Live run tracking and donor privacy.** Active carriers upload server-authorized live positions to `pos#<runId>` in DynamoDB with a 10-minute TTL that is deleted immediately when a run ends. Coordinators see moving dots on the dispatch map and can tap any dot for run details. Shelters see an "Arriving in X min" live map for incoming runs. Donors open a tracking code or QR link to view a 4-step timestamped progress tracker and ETA, with zero volunteer names or volunteer coordinates in the page or API responses. Volunteers can also create revocable `?follow=<token>` share links (30-minute TTL, returning HTTP 404 once the delivery finishes).
- **Guest offers and anonymous street reports.** Guests can offer donations without an account; stock changes only after a coordinator confirms physical arrival. Guests can also submit anonymous rounded street reports for people sleeping outdoors. Reports expire at 10:00 IST, with a cap of 40 open reports and 3 submissions per hour per client. A coordinator or a volunteer within 200 m verifies a report into a delivery stop, where the carrier confirms handoff or selects **Nobody here** to return the items to stock.
- **Board scaling and archive.** Finished donation families archive automatically to `track#<code>` items after 2 hours, keeping the live board compact. Polling supports `?rev=N` short-circuiting and gzip compression above 1 KB. Operation and expiry records carry a 7-day TTL, and `npm run night-sim` measures board size and request load across simulated screens.

## Where AWS fits

- **Amazon Cognito** handles email sign-up with 6-digit codes, password sign-in, and token refresh. The API verifies every Cognito ID token and checks group membership and approval on every staff action. Local tests run against a local Cognito stand-in.
- **AWS Lambda and API Gateway HTTP API** run the shared TypeScript API handler (`lambda/index.cjs`). The deployment script configures per-route throttles on the HTTP API: 2 requests per second on `/places/{proxy+}`, 5 per second on `/route`, and 100 per second on all other routes.
- **Amazon DynamoDB** stores the versioned board, operation receipts, archived `track#<code>` journeys, street reports, `pos#<runId>` live positions, and share tokens. Every ledger write uses `TransactWriteItems` with a conditional revision check so retries are idempotent and only 1 of 20 simultaneous claims succeeds.
- **Amazon Location Service** powers dark and light vector maps (`political-view=IND`), live-traffic car and scooter routing (`GeoRoutesClient`), and Delhi address search and place storage (`GeoPlacesClient`).
- **AWS Amplify Hosting, CloudWatch, SNS, and AWS Budgets** host the web app, rewrite `/api/*` to the HTTP API, alert on Lambda errors, and support an optional monthly spend budget.
- **Deployment status.** `scripts/deploy.ts` (`npm run deploy`) plans and applies all resources through the AWS CLI and passes offline tests against a fake CLI. Cloud deployment is currently on hold locally awaiting operator approval, so all verification in this submission ran locally against DynamoDB Local, a local Cognito stand-in, and recorded Amazon Location fixtures.

## Automated checks

All automated suites run locally with blanked AWS credentials and make zero live AWS calls. Full command outputs are in [test-results.txt](test-results.txt).

- `npm test` runs `unit-test.ts`, `test.ts`, and `deploy-test.ts`. It covers the claim race (1 committed, 19 conflicts), the 10 to 4 and 6 split, idempotent retries, archiving to `track#<code>`, `?rev=N` and gzip responses, Cognito ID token verification, server-authorized live positions and donor privacy, street report expiry and caps, and the offline `npm run deploy` plan and throttle checks.
- `npx tsx place-test.ts` checks Amazon Location place search, `GetPlace` storage lookups, and coordinator setup from an empty board.
- `npm run build`, `npm run standalone`, and `npm run test:practice` check TypeScript, Vite bundling, the Lambda bundle, and the offline single-file practice page.
- `npm run test:setup` exercises empty-board setup, place search, shelter linking, street report submission, coordinator verification, street delivery, and **Nobody here** return.
- `npm run test:b4`, `npm run test:gps`, `npm run test:field`, `npm run test:ui`, and `npm run demo:story` run Chrome end-to-end checks for live coordinator dots, shelter ETA maps, donor 4-step tracking privacy, revocable share tokens, GPS filtering and arrival prompts, donor offers, paired travel, email sign-up and approval, offline session recovery, and the full demo walkthrough.

## What was cut and current limits

- **Navigation.** The active trip displays upcoming turns and offers spoken prompts in English or Hindi using browser speech synthesis. Coverage depends on the route's step data and device voices. The night safety SOS alert remains outside this release.
- **Not yet deployed on AWS.** `npm run deploy` has been verified offline against a fake AWS CLI and is held locally until the operator runs it. Cognito default email delivery to Gmail inboxes (limited to about 50 emails per day by AWS) and actual Amazon Location monthly billing remain untested until deployment.
- **No field trial yet.** No real NGO, volunteer, or shelter has tested the app in Delhi. GPS accuracy, phone battery use, and Wake Lock behavior at night are tested with simulated fixes rather than real phones on the road.
- **Single-item board.** Active inventory and runs live in one versioned DynamoDB item (archived journeys, reports, and positions live in separate items). That keeps transactions exact for one city group, but a large multi-city network should partition the board by zone.
- **Foreground updates only.** Route-change alerts and GPS uploads work while the browser tab stays open in the foreground.

## Comparison and evidence

[Eleven simulated pickup races](docs/comparison.md) with a 3-second message delay produce 3 double commitments for immediate group-chat dispatch, compared with 0 for coordinator approval and 0 for Blanket Run. With instant messages, all three tie. This models coordination rules only and claims no field outcome.

## Credits and disclosure

- **AI tools used.** We used **OpenAI Codex**, **Anthropic Claude Code**, and **Google Antigravity** for design, implementation, testing, documentation, and demo scripting. All sample people, collection points, shelters, and donations are fictional, GPS inputs are simulated, and all test results in `test-results.txt` are measured locally.
- **Brief and inspiration.** The [Winter Hacks brief](https://www.wemakedevs.org/aws/winter) supplied the challenge. The [WristHeat winner analysis](https://github.com/varad-oss/wristheat/blob/main/docs/hackathon/round2/01_WINNER_VIDEO_ANALYSIS.md) inspired the split-screen race test.
- **Maps, libraries, and fonts.** Map rendering uses MapLibre GL (BSD-3-Clause) with Amazon Location Service map styles, routes, and places (and OpenStreetMap streets for the offline-friendly local preview, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL). AWS SDK for JavaScript (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-geo-routes`, `@aws-sdk/client-geo-places`), `aws-jwt-verify`, TypeScript, and Playwright use Apache-2.0. React, Vite, esbuild, tsx, Tailwind CSS, and `qrcode` use MIT. Lucide uses ISC with Feather-derived icons under MIT. Inter, Instrument Sans, Manrope, Noto Sans Devanagari, and DM Mono fonts use SIL OFL 1.1. Docker, DynamoDB Local, AWS CLI, SAM CLI, Chrome, and FFmpeg were used as development tools. Exact package versions are recorded in `package-lock.json`.
