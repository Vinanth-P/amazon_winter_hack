# Local verification and optional AWS deployment

This release runs locally. The AWS files describe a small demonstration with synthetic participants. No cloud stack, hosted URL or cloud billing is needed for the steps in this section.

## Reproduce the local proof

Use Node 22, Chrome, Docker with Linux containers and the SAM CLI. In one terminal run these commands in the repository root.

```sh
npm ci
npm run db
npm run dev:local
```

If a disposable DynamoDB Local service already occupies port 18141, skip `npm run db`. Open http://127.0.0.1:5178. Sign-in is served by the local Cognito stand-in. In another terminal, use the commands below on a disposable local board. Both browser suites reset sample data. Run the race last so the receipt is still present for SAM. The separate `npm start` preview on port 5188 keeps its own database and local identity service.

```sh
npm run build
npm test
npm run standalone
npm run test:practice
npm run test:field
npm run test:ui
sam validate --lint --region ap-south-1 --template-file template.yaml
npm run proof
```

For the optional real road check in PowerShell, set `$env:LIVE_MAP='1'` before the field test. It requests street tiles and driving times for fictional public stops. Browser coordinates remain simulated. The default field test blocks map tiles and exercises the routing failure path. The proof invokes the packaged Lambda in a local container and reads the same DynamoDB Local table using `sam-env.json`. The UI suite adds a separate seven-item QR donation after the 230-item race, so the final proof can show a ledger of 237.

## Prepare an AWS demo later

The following steps are for a future decision to incur AWS charges and expose a public demo. Keep the local sign-in endpoint out of hosted builds.

1. Review the group mapping and the public Cognito identifiers in `cognito.json`. For a different pool, update these public IDs before **both** builds. Match the SAM parameters to them. No AWS secret belongs in frontend variables. Skip `auth:setup` unless intentionally provisioning or repairing demo accounts.
2. Reserve the Amplify app and branch domain, with automatic public builds disabled until the API is configured. Use its exact HTTPS origin, without a path or trailing slash, for `WebOrigin`. The SAM local default allows the local test UI.
3. Build with `npm run build`. The template packages `lambda/index.cjs`. With explicit cloud authorization, use `sam deploy --guided --template-file template.yaml --region ap-south-1`. Set a fresh stack name, enter the origin and review the changeset before confirming. The template configures API Gateway stage throttles, Lambda, the DynamoDB table, item expiry and scoped table permissions.
4. Use the stack’s `Api` output, including `/Prod`, as `VITE_API` in Amplify Hosting. The build specification rejects a missing API URL or a test Cognito endpoint. Use Node 22. Build with `amplify.yml`. Check that the domain matches `WebOrigin`. The API seeds its fictional board on first access. Local reset is disabled there.
5. Smoke-test a single synthetic offer, receipt, claim and handoff. Verify an unauthenticated stock write is refused. Confirm the release no longer points to localhost. Review billing, disable the hosting app and remove only the intended demonstration stack after judging if its data is disposable.

## Limits before a community pilot

The public board still includes fictional carrier names and stops. Shared demo credentials allow role switching by anyone with access. Authenticated views restrict offers and run chat, but demo identities provide no real-world confidentiality. Replace them with individual identities, restrict board access by organisation and purpose, and implement abuse controls for public offers. The current stage throttle is shared. A queue cap alone does not prevent spam.

Use verified collection points with opening hours, named on-duty staff, exception handling and escalation for missed pickups. Agree on location consent and retention, including logs and backups. DynamoDB expiry is asynchronous. The app enforces freshness on reads. DynamoDB Local can retain old ciphertext in a disposable table. Breaking the board into smaller records and adding monitoring are essential before scaling. Neither real emergency operations nor field deployments have been tested.
