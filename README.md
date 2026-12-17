# Blanket Run

A mobile winter relief dispatch demo for Delhi. All volunteers, locations and donation records are fictional. See [the submission writeup](SUBMISSION.md), [narration](narration.md) and [test output](test-results.txt).

## Start locally

Use Node 22.14 or newer, npm and Docker with Linux containers and Compose v2. Run from the project directory. In Windows PowerShell use npm.cmd if script execution is disabled.

```sh
npm ci
npm run db
npm run dev
```

Open http://127.0.0.1:5178 in two browser windows. No cloud credentials are needed. The first start downloads DynamoDB Local. Map tiles require internet access. Inventory and dispatch still work if tiles are unavailable. Docker publishes the database on loopback port 18141. Stop the web server with Ctrl+C and the database with `docker compose down`. The named volume retains data.

## Try the race

1. Open the profile menu in the upper right. As coordinator, choose **Reset local demo** before a fresh rehearsal. This replaces the demo board for all sessions. Use synthetic data only.
2. Select Aarav in one window and Meera in another. Choose the urgent **10 blankets** at Karol Bagh Hub in both before the next refresh. The winner can confirm pickup. The other sees alternatives. Use the automated test below for reliably simultaneous clicks.
3. Open a third window as Paharganj Shelter. After pickup, change the outstanding blanket request from 10 to 4. Save. The volunteer will see six still in custody and a suggestion for Yamuna Night Shelter.
4. Accept the new route. As Paharganj confirm four received. Switch the third window to Yamuna Night Shelter and confirm six. Check the volunteer's receipt and coordinator inventory. Blanket stock starts at 50 available and ends at 40. Delivered blankets increase from zero to ten. The full ledger stays at 230.
5. For another scenario use Coordinator → Inventory → Add point, then Add donation. Use a shelter profile to add or edit demand. Each donation creates one indivisible pickup bundle. For smaller pickups enter multiple donations. A collected bundle can be divided between destinations.

## How the data moves

```mermaid
flowchart LR
    A[React + Leaflet] -->|local /api| B[Node adapter]
    A -->|SAM local invoke or API Gateway| C[Lambda]
    B --> D[Shared TypeScript handler]
    C --> D
    D -->|conditional transaction| E[(DynamoDB Local or DynamoDB)]
    F[Amplify Hosting] -. hosts .-> A
```

The app fetches GET /board every two seconds. Mutations carry a client UUID, role and actor. The server authorizes transitions against the selected demo identity. A consistent read supplies the version for a DynamoDB TransactWriteItems operation. It writes the complete board and a unique operation receipt together. Conflicts cause a fresh read and validation. Identical committed operations return the original result. Changed payloads with reused IDs are rejected.

For this small group the board is one versioned item with logical collections of points, needs, bundles, runs and the most recent 60 events. This intentionally serializes writes and has a 400 KB DynamoDB item limit. Split the aggregate before using it for a large network. Operation receipts persist outside the board. Expiry cleanup runs on reads and writes. A demand decrease releases whole uncollected claims first, then reduces picked-up allocations, leaving excess in custody. A reroute requires a current proposal. Only the receiving shelter can acknowledge a drop. A return creates an available bundle at the original point.

The displayed distances are approximate straight lines from pickup, ranked after urgency and before age. Map curves are illustrative. No real addresses, navigation or personal information are required.

## Verification

With the database running, use `npm test` for an isolated DynamoDB Local table and deterministic clock tests. Each invocation creates a separate local test table. Run `npm run build` for TypeScript checks, the web build and Lambda bundle.

With the primary dev server and Google Chrome running, `npm run test:ui` **resets the local demo board** and exercises five browser contexts including mobile, two competing claims, redistribution, an offline receipt attempt and both handoffs. It leaves the final receipt visible. The test expects the map and app to load within 15 seconds.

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

Use an AWS account with deployment permissions. Review billing and access before deploying. The demo has open CORS and selectable identities. Anyone with the endpoint can change fictional data. Do not put real donors or relief operations on it. Add authenticated users, role and site binding, rate limits and restricted origins before a pilot.

1. Run `npm run build` then `sam deploy --guided --template-file template.yaml --region ap-south-1`. Choose a unique stack name, review the proposed IAM resources and record the Api output including /Prod.
2. Connect the repository to Amplify Hosting. Set VITE_API to that output without a trailing slash, select Node 22 and use amplify.yml. Rebuild after any URL change. Amplify publishes dist. No AWS secret belongs in Vite variables.
3. Open the hosted URL, inspect GET /board and verify a synthetic claim. Cloud data seeds on the first read. The reset endpoint is disabled in AWS.
4. Remove the Amplify app and run `sam delete --stack-name YOUR_STACK --region ap-south-1` after the demo if no longer needed. This removes stack data.

Cloud deployment has not been performed. The video uses the local adapter for the browser race and a separate SAM invocation for the backend read.

