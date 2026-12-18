# Blanket Run | Every donated blanket, accounted for

**Who it's for.** Coordinators at Delhi's winter-relief collection points, the volunteers who carry donations, the night shelters that receive them, and the donors who want to know where their blankets went.

**The problem.** Two volunteers can set out for the same donation. A shelter can get help from elsewhere while a delivery is already on the way. Chat groups and spreadsheets don't prevent the first or warn about the second, and donors rarely learn where their gift ended up.

**What we built.** Blanket Run gives collection points, volunteers and shelters one live record of what is available, who has it and what each shelter still needs.

In our fictional Delhi demo, two volunteers try to claim the same ten blankets. Only one gets the pickup. When Paharganj lowers its request to four, the carrier hears a chime, their phone vibrates, and a message says six blankets need a new stop. The app suggests Yamuna Night Shelter and checks capacity again when the volunteer accepts. The shelters confirm four and six separately. Ten blankets move from available to delivered, and the ledger stays at 230 items. The donor follows the same journey from the tracking code or QR code on their receipt, with volunteers shown only as "a volunteer".

**Where AWS fits.**

- **Amazon Cognito** signs in every coordinator, volunteer and shelter. It is a live user pool in ap-south-1 with Coordinator, Volunteer and Shelter groups. The API verifies each access token and takes the acting person from it, so a volunteer can't confirm a shelter's receipt and a forged token is refused.
- **AWS Lambda** runs the API: one TypeScript handler. We run it under Node locally, and we invoked the packaged Lambda with AWS SAM CLI, which read back the same two handoffs.
- **Amazon DynamoDB** saves every change in one TransactWriteItems call that updates the versioned board and stores an operation receipt. That makes retries safe and stops two simultaneous claims from both winning. In a test against DynamoDB Local, 1 of 20 concurrent claims succeeded and the other 19 conflicted.
- **What isn't deployed:** the repository includes deployment configuration for API Gateway, Lambda, DynamoDB and Amplify Hosting, but the app itself is not deployed. The demo runs locally against DynamoDB Local, with sign-in on the live Cognito pool.

**Evidence.** Automated tests cover:
- the race, the 10 → 4 + 6 split, safe retries, expiry and returns;
- sign-in and forged tokens;
- the custody log, donor tracking and the route-change alert.

They run in Node, against DynamoDB Local and in Chrome. Results are in test-results.txt.

**Limits.**
- The board is one DynamoDB item. That keeps the ledger exact, but it must be split before a large network.
- Reading the board is public, and the demo accounts share a published password so judges can try every role.
- Distances are straight lines.
- Alerts reach volunteers while the app is open.

## Credits and disclosure

- We used OpenAI Codex and Anthropic Claude Code for design, implementation, testing and documentation, and OpenAI Codex for video production. The walkthrough uses captured Chrome screens, excerpts from local tests and synthetic Microsoft Heera narration. All people, locations and results are illustrative.
- The [Winter Hacks brief](https://www.wemakedevs.org/aws/winter) supplied the challenge. The [WristHeat winner analysis](https://github.com/varad-oss/wristheat/blob/main/docs/hackathon/round2/01_WINNER_VIDEO_ANALYSIS.md) inspired the split-screen test.
- Map data and tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Leaflet BSD-2-Clause. Lucide ISC with Feather-derived icons under MIT. Inter, Instrument Sans and DM Mono fonts under SIL OFL 1.1.
- React, Vite, esbuild, tsx and Tailwind CSS use MIT licenses. AWS SDK for JavaScript, aws-jwt-verify, TypeScript and Playwright use Apache-2.0. The qrcode package uses MIT. Docker, DynamoDB Local, AWS CLI, SAM CLI, Chrome and FFmpeg were used as development tools. Package versions are recorded in package-lock.json.
