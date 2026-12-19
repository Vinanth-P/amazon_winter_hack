# Local verification and AWS deployment

The tests and the local proof run on your machine with no AWS account. `npm run deploy` puts the same app on AWS, and it changes nothing until you pass `--yes`.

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

## Mumbai preview status

The [19 December walkthrough](live-check-2026-12-19.md) used the password-protected deployment in `ap-south-1`. Five preverified Cognito identities and guest browsers exercised the real API. The tester confirmed delivery to Gmail for the local preview and for a separate signup through the deployed website. The temporary registration was deleted before code entry. No operational email or closed-browser push test was performed.

The SNS subscription is confirmed. Its CloudWatch alarm watches Lambda execution errors. Check the separate `Throttles` and `ConcurrentExecutions` metrics too. A ten-minute sample recorded ten throttles at a peak concurrency of ten. No budget alert was enabled in this deployment.

## Deploy to AWS

`scripts/deploy.ts` calls the AWS CLI directly, with no CloudFormation stack. It reads what exists, prints one line per resource, and with `--yes` creates or updates only what differs. Every call names the region, which is `ap-south-1` unless you set `DEPLOY_REGION`.

1. Sign in with the AWS CLI as a user that can create the resources in the table below.
2. Leave `coordinators.txt` absent for self-service groups. Only use this ignored file to invite designated coordinators for the legacy board, one email per line.
3. Run `npm run auth:setup`. It creates or updates the `blanket-run-accounts` user pool, invites those coordinators and writes the pool's IDs to `cognito.json`. The Lambda function reads its IDs from there. The deploy looks the pool up by ID, and `--yes` stops before any change while `cognito.json` names a pool with another name, such as the older admin-only demo pool. `--plan` only prints a warning.
4. Preview the changes. This command only reads.

	```sh
	npm run deploy -- --plan
	```

5. Set `ALARM_EMAIL` to the address that receives alarm and budget emails, then deploy. In PowerShell, run `$env:ALARM_EMAIL='you@example.org'` first.

	```sh
	ALARM_EMAIL=you@example.org npm run deploy -- --yes --lock
	```

6. Open the subscription email from Amazon SNS and confirm it. Alarms reach you only after that.
7. Open the address on the last line, `https://main.<app id>.amplifyapp.com`.

Every `--yes` run builds the site and the Lambda bundle, uploads the Lambda code, and uploads `dist/` to Amplify, even when no resource changed. The final build gets the API Gateway endpoint as `VITE_API`, plus `VITE_LOCATION_KEY` and `VITE_LOCATION_REGION`. The map key, IDs and URLs go to `.deploy.json`, which git ignores. `ALARM_EMAIL` is never written to a file in the repo.

During a locked preview, Amplify uses the Authorization header for the website password. The browser sends the Cognito bearer token directly to API Gateway on a separate origin. Gateway allows browser requests from the exact Amplify site origin. The API is reachable independently, so Lambda still checks identity and group permissions for private operations. After deploying, sign in and load **My groups** to verify both logins.

The gateway uses GET, PATCH and POST routes so browser preflights can terminate at the gateway. During migration the deployer creates the two write routes before narrowing the legacy ANY route to GET. Lambda still handles OPTIONS for older installations. Check a signed-in group read and a shelter edit after deploying.

These flags change what `--yes` does:

- `--budget` adds a $10 monthly cost budget that emails at 80% of actual spend and at 100% of forecast spend. Without it, the plan prints the budget as skipped.
- `--lock` enables Amplify basic authentication with a generated password saved in `.deploy.json`. Keep that file private and preserve it between deployments. Use `--lock` explicitly on each private preview deployment.
- `--name <name>` names every resource from `<name>` in place of `blanket-run`, so a second group can run its own copy in the same account.

`template.yaml` and `amplify.yml` are not used by this script. `npm run proof` still uses `template.yaml` locally.

### What the script creates

The script creates these resources in this order. Names assume the default `--name blanket-run`.

| Resource | Name | Settings |
| --- | --- | --- |
| DynamoDB table | `blanket-run` | On demand, key `pk`, TTL on `expiresAt` |
| IAM role | `blanket-run-lambda` | Inline policy for this table, five Amazon Location reads and its own log group |
| Lambda function | `blanket-run` | `lambda/index.cjs`, Node.js 22, arm64, 512 MB, 10 s, no reserved concurrency |
| HTTP API | `blanket-run` | One Lambda integration, payload format 1.0. Both group and legacy routes have separate throttles for place searches (2 requests/s) and routes (5 requests/s), each with burst 10. Default stage limits are 100 requests/s with burst 200. |
| Amplify Hosting app | `blanket-run`, branch `main` | Hosts the frontend. The deployed browser calls Gateway directly. A compatibility rewrite for `/api/<*>` remains. |
| Amazon Location API key | `blanket-run-maps` | Map tiles, styles, glyphs, sprites and static maps, from the Amplify address, `http://localhost:*` and `http://127.0.0.1:*`, no expiry. If AWS rejects that action list with a ValidationException, the script retries with tiles and static maps only and keeps such a key on later runs |
| SNS topic | `blanket-run-alarms` | Email subscription to `ALARM_EMAIL` |
| CloudWatch alarm | `blanket-run-errors` | Lambda `Errors` of 5 or more in 5 minutes |
| AWS Budgets budget | `blanket-run` | Only with `--budget` |

The Lambda environment is `TABLE`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COORDINATORS` when `coordinators.txt` exists, `SEED=empty` and `LOCATION_REGION`.

### Rough monthly cost

This historical estimate assumes one board poll every two seconds, 30 screens, four hours a night and 30 nights. The model uses 1,800 board requests per screen-hour and three read units for a 12 KB board. It excludes membership and position polling, browser preflights and other traffic. Actual costs depend on the account, usage and region.

| Item | Busy month | Label and basis |
| --- | --- | --- |
| Requests | 6.5 million | Inferred from 2-second polling. Night-sim measured 16.67 requests a second for 30 screens. |
| HTTP API | $6.50 | Guess at $1.00 a million requests. The first million each month is free for 12 months. |
| Lambda | $1.10 | Guess at $0.20 a million requests after 1 million free. Compute stays inside the free 400,000 GB-seconds if the average call takes under 100 ms (guess). |
| DynamoDB | $3.20 | Reads $2.70, a guess at $0.14 a million read units for 19.4 million units. Writes $0.50, inferred from 200 runs a night with 5 writes each, at 26 write units for each transactional write of the 12 KB board, priced at a guessed $0.70 a million. |
| Amplify Hosting | $0.30 | Inferred from 9,120 bytes a screen a minute for unchanged polls (measured on the wire for unit A1), priced at a guessed $0.15 a GB. |
| Alarm, SNS, budget, storage | $0.00 | Guess. Each falls inside its free tier. |
| Amazon Location | Not measured | Includes tiles, routes and place lookups. A five-minute in-memory cache can serve repeat route and place requests within the same Lambda instance. |
| Total without maps | About $11 | Inferred. That is $0.003 a screen-hour, so 10 screens for 3 hours on 20 nights costs about $2. |

Most of the cost comes from polling. A 5-second poll would cut the HTTP API, Lambda and DynamoDB read costs by about 60%.

## Limits before a community pilot

The local simulator shares demo identities. The AWS preview uses individual accounts, verified group membership for private operations and guest links for unlisted groups. Treat guest links as shareable. Review abuse controls and rate limits before a broader rollout.

Use verified collection points with opening hours, named on-duty staff, exception handling and escalation for missed pickups. Agree on location consent and retention, including logs and backups. DynamoDB expiry is asynchronous. The app enforces freshness on reads. DynamoDB Local can retain old ciphertext in a disposable table. Breaking the board into smaller records and adding monitoring are essential before scaling. Neither real emergency operations nor field deployments have been tested.
