# Blanket Run

**Two volunteers try to pick up the same ten blankets. Halfway to the shelter, the request falls to four. Who has the other six, and where should they go?**

Blanket Run is one live record for winter relief in Delhi. Collection points log donations, night shelters post what they need tonight, and volunteers claim pickups. Only one volunteer gets a bundle. When a shelter's need drops mid-route, the carrier is alerted and offered another shelter for the extra items. Every handoff ends in a receipt that the donor can follow with a tracking code. All people, places and donations in the demo are fictional.

[![CI](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml/badge.svg)](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml) [Winter Hacks writeup](SUBMISSION.md) · [Verification results](test-results.txt) · [Demo narration](narration.md)

Earlier build · [Download the 2:59 demo video](docs/Blanket-Run-Winter-Hacks.mp4) · [Download captions](docs/Blanket-Run-Winter-Hacks.srt)  
This recording predates email sign-up, group setup, Amazon Location and street reports.

![Landing page with the headline "Every donated blanket, accounted for" and an example donation receipt](docs/landing.png)

[Local proof and AWS preparation](docs/aws.md) · [Comparison method](docs/comparison.md) · [Usability exercise](docs/testing.md)

## Who it's for

| Role | What they do in Blanket Run |
| --- | --- |
| Coordinator | Reviews guest offers, checks physical arrivals and supervises the whole network |
| Volunteer | Claims one or more stops, travels solo or with a partner, handles changes and returns |
| Night shelter | Posts and edits tonight's needs, then confirms what arrives |
| Donor | Offers items at a public point, saves a private link and follows a verified delivery without an account |

## What the demo proves

| Check | Observed result |
| --- | --- |
| 20 simultaneous claims on one bundle | 1 reservation and 19 conflicts |
| Request drops from 10 to 4 after collection | 4 stay allocated, 6 wait in the volunteer's care, and the volunteer is alerted within one refresh |
| Two shelters confirm receipt | Paharganj receives 4, Yamuna receives 6 |
| Inventory | Available blankets fall from 50 to 40, delivered blankets rise from 0 to 10, and the ledger stays at 230 items |
| Sign-in | The API verifies a Cognito ID token and checks membership on every staff action. A volunteer cannot confirm a shelter receipt. |
| Donor tracking | The donation's page lists each step, with volunteers shown only as "a volunteer" |

[test-results.txt](test-results.txt) has the full output of each run.

## Open the local demo

Use Node 22.12 or newer, npm and Docker with Linux containers and Compose v2. From a fresh checkout, run the following in the project folder. In Windows PowerShell use npm.cmd if script execution is disabled.

```sh
npm ci
npm start
```

Open **http://127.0.0.1:5188**. Sign in with the displayed local demo password. The preview uses a local sign-in service, persistent DynamoDB Local data in `br-preview-data`, and recorded or simulated route estimates. MapLibre displays [OpenStreetMap](https://www.openstreetmap.org/copyright) streets over the internet. Address suggestions come from a small Delhi test set. The preview works without AWS credentials. Stop the app with Ctrl+C, then run `docker compose -p blanket-preview stop` to stop the preview database.

For an empty group, set `SEED=empty` before `npm start` (PowerShell `$env:SEED="empty"`). This selects a separate table. As Ananya, add **Karol Bagh** as a collection point and **Paharganj** as a shelter. In **Places**, edit the shelter and link its staff account. Staff can now post needs. Use synthetic details throughout. Unset `SEED` and restart to return to the sample board.

The [verification workflow](docs/aws.md) uses separate test boards.

| Role | Accounts |
| --- | --- |
| Coordinator | Ananya Singh |
| Volunteer | Aarav, Meera, Rahul, Isha, Kavya, Dev, Riya, Kabir, Asha |
| Shelter | Paharganj Shelter, Yamuna Night Shelter, Mandir Marg Home, Nizamuddin Shelter, Gole Market Home |

Each browser tab keeps its own sign-in, so you can be a volunteer in one tab and a shelter in another. The optional `npm run dev` command signs in against the configured Amazon Cognito user pool.

For a two-minute solo run with no database or sign-in, open http://127.0.0.1:5188/?practice. `npm run standalone` saves the same practice as a single file, `dist/practice.html`, that works offline.

## A one-blanket walkthrough

1. Open **Offer a donation**. A guest can give one blanket or a sized jacket without creating an account. Choose a demo collection point manually or use a one-time distance check on the device. Confirm that the items are usable and yours to give. If you found a blanket, first establish who owns it. Save the private link.
2. In another tab sign in as **Ananya Singh**. One coordinator oversees this network of four points, nine volunteers and five shelters. The dashboard shows pending drop-offs. Accept or decline an offer. Acceptance reserves no stock. The donor can cancel before receipt. Open offers expire at the end of the selected day in Delhi.
3. At the hub, check the short code on the donor’s screen and compare the actual items to the offer. Use **Confirm drop-off** only for an exact, usable delivery. For a mismatch, the donor cancels and resubmits the correct count. Both people now see a tracking receipt. A walk-in without an offer can still use **Add donation** at the desk.
4. In a third tab sign in as **Aarav** and claim the single blanket. Expand **Going solo** to invite **Meera**. In another tab, Meera can join or decline. Paired volunteers and the coordinator have a run chat with the last 12 messages. Only Aarav can collect, reroute or return the bundle. Calling uses a known number in the device dialer. No call service or public contact list is involved.
5. Confirm pickup. Choose **Plan road route** or open Google Maps. In a shelter session, **Paharganj Shelter** confirms the actual receipt. Reopen the donor link and choose **Track my donation**. The donor sees the receiving shelter. Chat and access to the latest location end with the run.

The roster and points are fictional. Do not take supplies to these map pins or enter real contact details. The private offer link allows cancellation and is separate from the donor tracking code. Save the tracking code after handoff. Closed offers may be pruned seven days after their due day.

## Driving and live location

- For a multi-stop example, start on the fresh sample board as Aarav. Choose **Claim 2 stops** on the 16 blankets at Rajendra Place. No one shelter has room. One transaction reserves ten for Paharganj and six for Yamuna. A conflicting request change invalidates a stale plan. If a reserved allocation is cut before collection the entire reservation releases. After collection, excess always remains with the carrier.
- The dispatch map and trip screen show the active stops. With Amazon Location enabled, the app requests car or scooter routes and traffic estimates. The trip follows the selected stop order. [Google Maps directions](https://developers.google.com/maps/documentation/urls/get-started) opens separate navigation.
- The assigned volunteer can choose **Start GPS** for the current trip. The app rejects fixes with accuracy worse than 75 m and implausible jumps. Two nearby readings show an arrival prompt. No GPS reading transfers stock. **Share live location** issues a separate private link. The browser encrypts fixes with a key in the URL fragment. Anyone with the complete link can see the location. Keep it private.
- Hiding the tab pauses sharing. Returning resumes it while the trip and sharing session are still active. Stop sharing, leave the trip or finish the delivery to end sharing. A fix expires after 75 seconds. Sharing also ends after 30 minutes.
- To use live Amazon Location locally, explicitly set `LOCATION=amazon` before starting the preview with configured AWS credentials. Map, route and address requests can incur charges. The offline practice file makes no external requests.

## If someone is sleeping outdoors

Choose **Report people in the cold**. A guest can use a rounded phone location or a nearby landmark, estimate the group size and choose what is needed. Leave out names and identifying details. Reports expire at 10 am IST. A coordinator or a volunteer within 200 m can turn a report into a delivery stop. At the stop, the carrier confirms the handoff. If nobody is there, confirm the return only after the items are back at the collection point. Public tracking shows a generic street receipt.

![Multi-stop drive from Rajendra Place to two Delhi shelters](docs/roads.png)

## Try the race

1. Sign in as Ananya Singh. Open the account menu and choose **Reset local demo** before a fresh run. This resets the board for every session.
2. Open two more tabs and sign in as Aarav and Meera. In both, choose the urgent **10 blankets** at Karol Bagh Hub before the next refresh. One volunteer gets it. The other sees "Already claimed. Choose another pickup below." The automated browser test makes truly simultaneous clicks.
3. The winner confirms pickup. In a fourth tab, sign in as Paharganj Shelter and change the blanket request from 10 to 4.
4. The volunteer hears a chime, feels a vibration on phones that support it, and sees "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop". Accept the new route to Yamuna Night Shelter.
5. Paharganj confirms 4. Sign out, sign in as Yamuna Night Shelter and confirm 6. Check the volunteer's receipt and the coordinator's inventory: 230 items, none lost.

For another scenario, use Coordinator → Inventory → Add point, then Add donation. Use a shelter account to add or edit needs. Each donation is one pickup bundle. A collected bundle can be split between shelters.

## Follow a donation

When the coordinator adds a donation, a receipt shows its tracking code, a QR code and a link. Donors open the link, or enter the code on the landing page, to see where their items are now and every step they took. The page refreshes on its own. The sample donation's code is on the landing page under **Track a donation**. Signed-in users see the same custody history in each run's details.

![Tracking page for a donation delivered as 4 to Paharganj Shelter and 6 to Yamuna Night Shelter](docs/tracker.png)

## How sign-in works

- The local sign-in service simulates email registration. New users wait for approval. Coordinators can approve volunteers, link shelter staff and suspend access. `npm run auth:setup` configures real Cognito and invites the listed coordinators. It changes cloud resources and is separate from the local preview.
- The browser signs in with Cognito directly, keeps the tokens for that tab only and renews them before they expire.
- The API verifies the Cognito ID token and resolves the current role from the group membership record. Guests can submit reports and offers. A private offer link allows withdrawal.
- The carrier can collect, reroute and return a bundle. Shelter staff confirm deliveries at their own shelter. At verified street stops the assigned carrier confirms instead.

The local demo accounts share a password. Use fictional people and locations. Anonymous reads omit volunteer names, unverified reports and street locations. Team chat is restricted to participants and coordinators.

## How the data moves

```mermaid
flowchart LR
    U[React and MapLibre] -->|sign in| C[Amazon Cognito]
    U -->|reads and token-signed changes| N[Node adapter, local]
    U -->|SAM local invoke or API Gateway| L[AWS Lambda]
    N --> H[Shared TypeScript handler]
    L --> H
    H -->|verify ID token| C
    H -->|conditional transaction| D[(DynamoDB Local or DynamoDB)]
    F[Amplify Hosting] -. hosts .-> U
```

The app fetches GET /board every two seconds. Each ledger operation carries a client UUID. Only an authenticated coordinator can convert an offer into a donation. A consistent read supplies the version for a DynamoDB TransactWriteItems operation, which writes the complete board and a unique operation receipt together. Conflicts cause a fresh read and validation. Identical committed operations return the original result. Changed payloads with reused IDs are rejected.

For this small group the board is one versioned item holding points, needs, bundles, runs with their custody logs, and the latest 60 events. One item serializes writes, which keeps the ledger exact, but DynamoDB limits an item to 400 KB, so split the board before using it for a large network. Operation receipts are stored outside the board. Expiry cleanup runs on reads and writes. A demand decrease releases whole uncollected claims first, then reduces picked-up allocations, leaving the excess with the volunteer. A reroute requires a current proposal. A return creates an available bundle at the original point and stays on the original donor's journey.

Pickup rankings use urgency, direct distance and age. A single shelter that fits is preferred, then a split is offered if the combined capacity covers the entire bundle. Driving routes are calculated separately. The board API excludes guest offers for non-coordinators and limits pairing data and chat to participants and the coordinator. Location writes use a separate expiring DynamoDB item.

## Project map

| File | What it does |
| --- | --- |
| `model.ts` | Board types, sample data, the sign-in roster and ledger counts |
| `engine.ts` | Every state change, its permission checks, the custody log and the ledger check |
| `api.ts` | HTTP handler shared by the local server and Lambda: routes, sign-in check, DynamoDB transactions and retries |
| `auth.ts`, `people.tsx` | ID token verification, group membership and approvals |
| `places.tsx`, `report.tsx` | Coordinator setup and public street reports |
| `gps.ts`, `RideMap.tsx`, `map-view.tsx` | GPS filtering, trip progress and the shared map |
| `journey.ts` | Tracking codes, donation journeys and status lines |
| `alert.ts` | Spots a route change for a volunteer, and the chime and vibration |
| `session.ts` | Browser sign-in with Cognito and per-tab sessions |
| `main.tsx` | The signed-in app: dispatch, inventory, runs, shelters and dialogs |
| `landing.tsx`, `track.tsx`, `parts.tsx` | Landing page and sign-in, the donor's tracking page and donation receipt, and shared pieces |
| `practice.tsx`, `comparison.ts` | Solo practice mode and the pickup-method comparison |
| `intake.tsx`, `field.css` | Guest offers, coordinator intake and mobile styles |
| `roads.ts`, `map.tsx`, `street.tsx` | Routing, stop order, dispatch and turn-by-turn links |
| `travel.tsx`, `positions.ts` | Paired runs, messages, dialer links and encrypted positions |
| `art.tsx`, `style.css` | Illustrations and styles |
| `dev.ts` | Local server for the API and the web app |
| `scripts/auth-setup.ts` | Creates or repairs the Cognito pool and demo accounts |
| `scripts/cognito-local.ts`, `scripts/dev-local.ts` | Local Cognito stand-in for tests and offline work |
| `unit-test.ts`, `test.ts` | Engine, journey, sign-in and DynamoDB tests |
| `browser.cjs`, `practice-test.cjs` | Chrome end-to-end tests |
| `receipt.ts` | Checks the 4 + 6 receipt in a SAM response |
| `template.yaml`, `amplify.yml`, `compose.yaml` | AWS SAM, Amplify Hosting and DynamoDB Local configuration |

## Verification

- `npm run test:setup` starts an isolated empty board, links a shelter, and tests delivery and return at verified street stops.
- `npm run test:field` checks donor intake, team travel and location sharing. `npm run test:gps` exercises a simulated journey and checks arrival and foreground sharing. Both reset the sample test board.

- `npm test` runs the unit tests and the DynamoDB Local tests in an isolated table. The unit tests cover the custody log, journeys, tracking codes, the roster and token checks. The DynamoDB tests also check that the token's identity overrides the request.
- `npm run build` runs TypeScript checks, the web build and the Lambda bundle.
- `npm run test:ui` needs `npm run dev:local` running and Google Chrome installed. **It resets the local demo board several times**, so use a disposable board. It signs in through the page in five tabs and checks:
  - the wrong-password message and seven phone widths;
  - a seeded volunteer's reroute, and a reset while another session has a run open;
  - the two-volunteer race and the route-change alert;
  - offline receipt blocking and the final ledger;
  - the donor's tracking page and the donation receipt;
  - a forged session being sent back to sign in.

  It never signs in to the real Cognito pool. Set `CAPTURE` to a folder to save screenshots.
- `npm run standalone` then `npm run test:practice` check the offline practice page, which must make no network requests.
- `npm run proof`, run after the browser test, reads the board through the packaged Lambda with AWS SAM CLI and checks the 4 + 6 receipt.

GitHub Actions runs the build, unit, DynamoDB, practice and browser tests on every push. The workflow is in `.github/workflows/ci.yml`.

## AWS SAM

Install AWS SAM CLI and keep Docker running. From the project directory run the following after npm ci. The local template uses Docker Desktop's host.docker.internal. On Linux set DB_URL in sam-env.json to a reachable database endpoint inside your Docker network.

```sh
npm run db
npm run init
npm run build
sam local invoke Dispatch --region ap-south-1 --env-vars sam-env.json -e event.json
```

This invocation reads the development board on port 18141. The persistent `npm start` preview uses its own table on port 18145. A 200 response contains the serialized public board. For optional single-session testing run `sam local start-api --region ap-south-1 --env-vars sam-env.json --port 3019 --warm-containers EAGER` and in another terminal `npm run sam-ui`. Open port 5179. On the test machine SAM serialized requests and timed out under five polling sessions. Use the Node adapter for the live race.

## AWS preparation and pilot limits

See [the deployment and verification guide](docs/aws.md). No cloud deployment was made for this release. Shared accounts, fictional stops and one versioned board make this a local demonstration. No independent volunteer study has been run.
