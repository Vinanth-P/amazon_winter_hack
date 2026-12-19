# Blanket Run live walkthrough · 19 December 2026

The team tested the password-protected Mumbai deployment in Chrome using isolated browser sessions. Five temporary Cognito identities represented one coordinator, two volunteers and two shelter staff. Donor and reporter sessions used guest links. Email invitations were suppressed and the test identities were preverified. GPS readings were simulated. The app used real API Gateway, Lambda, DynamoDB, Cognito, Amplify and Amazon Location services.

## What the browsers demonstrated

| Flow | Observed result |
| --- | --- |
| Access and onboarding | The locked website required the preview login. The coordinator signed in, created an unlisted group, used address search, added a collection point and two shelters, created a QR invitation, reviewed applications and approved members. A pending volunteer could not see a claim button. |
| Donation to receipt | A guest offered three blankets. The coordinator accepted, confirmed drop-off and saw a QR receipt. The volunteer claimed and collected the items. The shelter confirmed three. The donor saw the delivery update. |
| Tracking | The coordinator's map dot moved after a simulated position change. The shelter showed a 14-minute ETA. The donor view hid the carrier's name. The separate live link worked during the run and returned HTTP 404 after delivery. |
| Street report and pickup race | An anonymous report appeared for verification after the permission fix. Two volunteers submitted claims for one bundle. One received HTTP 200 and the other 409. The winning volunteer handed over two blankets. The public receipt omitted the private note. |
| Changing needs | A second volunteer accepted a partner invitation and sent a chat message. A shelter reduced its request from ten to four. The carrier accepted a new route. One shelter confirmed six and the other confirmed four after retrying. The donor saw all four tracking stages complete. |
| Inventory | 15 donated, 15 delivered, zero available, reserved or in transit. |
| Cleanup | Revoked invitations, removed 40 test records and five temporary identities. The board and receipt returned 404 afterward. |

## Failures found and corrected

- Amplify's preview password and Cognito both used the Authorization header on the same origin. The deployed app now contacts the API Gateway origin directly. Browser access is restricted to the Amplify origin, and the gateway's forwarded OPTIONS requests receive an empty 204 response.
- The Lambda role lacked DynamoDB BatchGetItem. The missing read was added only for the application table. The coordinator then retrieved the original guest report without resubmission.

## Follow-up checks

The tester confirmed that one signup message initiated on the deployed website reached the Gmail inbox. The browser displayed the confirmation screen. We removed the unconfirmed test registration and verified its absence. We did not enter the code or test recovery by email.

After the original walkthrough, the local suite exercised both receipt orders and concurrent confirmations against DynamoDB Local. An unchanged allocation can survive another stop's update, while changed counts and duplicate confirmations are rejected. The browser also staggers reads, backs off on failure and skips position polling when no relevant trip is in transit.

### Split delivery retest on AWS

On the locked preview at revision `8a0c444`, a donor offered three blankets. The coordinator accepted the offer and confirmed the drop-off. The first shelter reduced its request to one while the volunteer was in transit. After rerouting, two shelters confirmed one and two blankets concurrently. Both requests succeeded on the first attempt (HTTP 200). The donor saw all four stages finish and the map stopped sharing the carrier's location.

Between 22:29 and 22:32 IST on 19 December, CloudWatch recorded 244 Lambda invocations, no throttles, no execution errors and peak concurrency of seven. The browsers recorded 109 successful group board reads and no HTTP 429 or 5xx responses. This short sample does not establish peak capacity. The group, its 23 records and four temporary test identities were removed. A separate CI test exposed delayed session renewal after an offline interval. The board now leaves the token renewal timer to the session manager.

## Remaining risks and repeat checks

- With multiple active browsers, some board, people and position requests returned 503. In a ten-minute sample CloudWatch recorded ten throttles and a concurrency peak of ten, the account limit. Polling recovered. One receipt request returned 409 during rerouting and succeeded on retry. Recheck with staggered polling and real devices before a larger pilot.
- Complete account verification, GPS, spoken directions and browser notification checks on physical phones. See the [two-phone checklist](testing.md).
- Keep credentials and personal information out of recordings. Use an isolated demonstration group and show the actual AWS services, competing claims and final inventory.
