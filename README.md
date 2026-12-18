# Blanket Run

**Two volunteers try to pick up the same ten blankets. Halfway to the shelter, the request falls to four. Who has the other six, and where should they go?**

Blanket Run is one live record for winter relief in Delhi. Collection points log donations, night shelters post what they need tonight, and volunteers claim pickups. Only one volunteer gets a bundle. When a shelter's need drops mid-route, the carrier is alerted and offered another shelter for the extra items. Every handoff ends in a receipt that the donor can follow with a tracking code. All people, places and donations in the demo are fictional.

[![CI](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml/badge.svg)](https://github.com/Vinanth-P/amazon_winter_hack/actions/workflows/ci.yml) [Winter Hacks writeup](SUBMISSION.md) · [Verification results](test-results.txt) · [Demo narration](narration.md)

![Landing page with the headline "Every donated blanket, accounted for" and an example donation receipt](docs/landing.png)

## Who it's for

| Role | What they do in Blanket Run |
| --- | --- |
| Coordinator | Logs donations at collection points, gives donors a tracking code and watches the whole ledger |
| Volunteer | Claims a pickup, collects it, is alerted when a shelter's need changes, then delivers or returns the items |
| Night shelter | Posts and edits tonight's needs, then confirms what arrives |
| Donor | Follows a donation from collection point to shelter with a code, without an account |

## What the demo proves

| Check | Observed result |
| --- | --- |
| 20 simultaneous claims on one bundle | 1 reservation and 19 conflicts |
| Request drops from 10 to 4 after collection | 4 stay allocated, 6 wait in the volunteer's care, and the volunteer is alerted within one refresh |
| Two shelters confirm receipt | Paharganj receives 4, Yamuna receives 6 |
| Inventory | Available blankets fall from 50 to 40, delivered blankets rise from 0 to 10, and the ledger stays at 230 items |
| Sign-in | Changes need a valid Amazon Cognito token. A volunteer's token can't confirm a shelter's receipt, and a forged or expired token is refused |
| Donor tracking | The donation's page lists each step, with volunteers shown only as "a volunteer" |

[test-results.txt](test-results.txt) has the full output of each run.

## Try it locally

Use Node 22.12 or newer, npm, and Docker with Linux containers and Compose v2. In Windows PowerShell use npm.cmd if script execution is disabled.

```sh
npm ci
npm run db
npm run dev
```

Open http://127.0.0.1:5178 and choose **Sign in**. Sign-in uses the project's Amazon Cognito user pool, so you need internet access but no AWS credentials. Every demo account uses the password shown on the sign-in page.

| Role | Accounts |
| --- | --- |
| Coordinator | Ananya Singh |
| Volunteer | Aarav, Meera, Rahul, Isha, Kavya, Dev, Riya, Kabir, Asha |
| Shelter | Paharganj Shelter, Yamuna Night Shelter, Mandir Marg Home, Nizamuddin Shelter, Gole Market Home |

Each browser tab keeps its own sign-in, so you can be a volunteer in one tab and a shelter in another. To work without AWS, run `npm run dev:local` instead of `npm run dev`. It serves sign-in from a local stand-in for Cognito with the same accounts and password.

For a two-minute solo run with no database or sign-in, open http://127.0.0.1:5178/?practice. `npm run standalone` saves the same practice as a single file, `dist/practice.html`, that works offline. Docker publishes the database on loopback port 18141. Stop the web server with Ctrl+C and the database with `docker compose down`. The named volume keeps the data.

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

- Accounts live in an Amazon Cognito user pool in ap-south-1 (Mumbai). Public sign-up is off. `npm run auth:setup` uses the AWS CLI to create or repair the pool, a public web client, the Coordinator, Volunteer and Shelter groups and one account per app identity. It writes the public pool and client IDs to `cognito.json`.
- The browser signs in with Cognito directly, keeps the tokens for that tab only and renews them before they expire.
- Every change sends the access token. The API checks the token's signature against the pool's public keys, and its issuer, client and expiry, with AWS's `aws-jwt-verify`. It also checks that the user is in the group for their role. Who is acting comes from the token, never from the request.
- The engine then enforces who may do what. Only the volunteer holding a run can collect, reroute or return it, and only the receiving shelter can confirm a delivery.

These limits are deliberate for a judged demo. Reading the board is public, because the landing and tracking pages use it. The demo password is published so anyone can try every role. A signed-in user could use Cognito's API to change their own demo password or delete their account; running `npm run auth:setup` again restores every account.

## How the data moves

```mermaid
flowchart LR
    U[Browser: React + Leaflet] -->|sign in| C[Amazon Cognito]
    U -->|reads and token-signed changes| N[Node adapter, local]
    U -->|SAM local invoke or API Gateway| L[AWS Lambda]
    N --> H[Shared TypeScript handler]
    L --> H
    H -->|verify access token| C
    H -->|conditional transaction| D[(DynamoDB Local or DynamoDB)]
    F[Amplify Hosting] -. hosts .-> U
```

The app fetches GET /board every two seconds. Each change carries a client UUID and the signed-in user's access token. A consistent read supplies the version for a DynamoDB TransactWriteItems operation, which writes the complete board and a unique operation receipt together. Conflicts cause a fresh read and validation. Identical committed operations return the original result. Changed payloads with reused IDs are rejected.

For this small group the board is one versioned item holding points, needs, bundles, runs with their custody logs, and the latest 60 events. It is about 6 KB today. One item serializes writes, which keeps the ledger exact, but DynamoDB limits an item to 400 KB, so split the board before using it for a large network. Operation receipts are stored outside the board. Expiry cleanup runs on reads and writes. A demand decrease releases whole uncollected claims first, then reduces picked-up allocations, leaving the excess with the volunteer. A reroute requires a current proposal. A return creates an available bundle at the original point and stays on the original donor's journey.

The displayed distances are approximate straight lines from pickup, ranked after urgency and before age. Map curves are illustrative. No real addresses, navigation or personal information are required.

## Project map

| File | What it does |
| --- | --- |
| `model.ts` | Board types, sample data, the sign-in roster and ledger counts |
| `engine.ts` | Every state change, its permission checks, the custody log and the ledger check |
| `api.ts` | HTTP handler shared by the local server and Lambda: routes, sign-in check, DynamoDB transactions and retries |
| `auth.ts` | Cognito access-token verification and mapping a token to an app identity |
| `journey.ts` | Tracking codes, donation journeys and status lines |
| `alert.ts` | Spots a route change for a volunteer, and the chime and vibration |
| `session.ts` | Browser sign-in with Cognito and per-tab sessions |
| `main.tsx` | The signed-in app: dispatch, inventory, runs, shelters and dialogs |
| `landing.tsx`, `track.tsx`, `parts.tsx` | Landing page and sign-in, the donor's tracking page and donation receipt, and shared pieces |
| `practice.tsx`, `comparison.ts` | Solo practice mode and the pickup-method comparison |
| `map.tsx`, `art.tsx`, `style.css` | Map, illustrations and styles |
| `dev.ts` | Local server for the API and the web app |
| `scripts/auth-setup.ts` | Creates or repairs the Cognito pool and demo accounts |
| `scripts/cognito-local.ts`, `scripts/dev-local.ts` | Local Cognito stand-in for tests and offline work |
| `unit-test.ts`, `test.ts` | Engine, journey, sign-in and DynamoDB tests |
| `browser.cjs`, `practice-test.cjs` | Chrome end-to-end tests |
| `receipt.ts` | Checks the 4 + 6 receipt in a SAM response |
| `template.yaml`, `amplify.yml`, `compose.yaml` | AWS SAM, Amplify Hosting and DynamoDB Local configuration |

## Verification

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

The invocation reads the same board as the local demo. A 200 response contains the serialized board. In testing the local runtime logged a next-invocation shutdown message after returning the successful response. For optional single-session testing run `sam local start-api --region ap-south-1 --env-vars sam-env.json --port 3019 --warm-containers EAGER` and in another terminal `npm run sam-ui`. Open port 5179. On the test machine SAM serialized requests and timed out under five polling sessions. Use port 5178 for the live race.

## Deploy a disposable AWS demo

Use an AWS account with deployment permissions. Review billing and access before deploying. The demo has open CORS, a public board and demo accounts that share a published password, so anyone can sign in and change fictional data. Do not put real donors or relief operations on it. Give each person their own account, and add rate limits and restricted origins, before a pilot.

1. Run `npm run build` then `sam deploy --guided --template-file template.yaml --region ap-south-1`. Choose a unique stack name, review the proposed IAM resources and record the Api output including /Prod.
2. Connect the repository to Amplify Hosting. Set VITE_API to that output without a trailing slash, select Node 22 and use amplify.yml. Rebuild after any URL change. Amplify publishes dist. No AWS secret belongs in Vite variables.
3. Open the hosted URL, inspect GET /board and verify a synthetic claim. Cloud data seeds on the first read. The reset endpoint is disabled in AWS.
4. Remove the Amplify app and run `sam delete --stack-name YOUR_STACK --region ap-south-1` after the demo if no longer needed. This removes stack data.

The API verifies Cognito tokens with the pool in `cognito.json`, which the Lambda bundle includes; set the template's `UserPoolId` and `ClientId` parameters to use another pool. The video shows a local browser race and a separate SAM invocation reading the resulting receipt. The app itself has not been deployed; sign-in uses the live Cognito pool.

## Limits and next steps

- The board is one DynamoDB item, which keeps the ledger exact. Split it per collection point or per night before a large network.
- Reading the board is public, and demo accounts share a published password. A real pilot needs one account per person, rate limits and restricted origins.
- The route-change alert reaches volunteers while the app is open. Push notifications would reach a phone in a pocket.
- Distances are straight lines. There is no routing or GPS.
- Next: SMS receipts for donors, Hindi, and more item types.
