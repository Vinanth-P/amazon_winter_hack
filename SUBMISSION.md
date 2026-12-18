# Blanket Run | Every blanket accounted for

Two volunteers can set out for the same donation. A shelter can receive other help while a delivery is already on the way. Blanket Run gives collection points, volunteers and shelters one record of what is available, who has it and what each shelter still needs.

In our fictional Delhi demo, two volunteers try to claim the same ten blankets. Only one gets the pickup. When Paharganj lowers its request to four, six remain in the volunteer’s custody. The app suggests Yamuna Night Shelter and checks capacity again when the volunteer accepts. The shelters confirm four and six separately. Ten blankets move from available to delivered, and the ledger stays at 230 items.

We built the phone and desktop views with React, TypeScript and Leaflet. A DynamoDB transaction updates the board and saves a receipt for safe retries. In a separate test against DynamoDB Local, one of twenty concurrent claims succeeded. The other nineteen conflicted. We ran the browser demo locally and used AWS SAM CLI to invoke the packaged Lambda handler, which read back the same two handoffs. The repository also includes deployment configuration for API Gateway, Lambda, DynamoDB and Amplify Hosting.

## Credits and disclosure

- We used OpenAI Codex for design, implementation, testing, documentation and video production. The walkthrough uses captured Chrome screens, excerpts from local tests and synthetic Microsoft Heera narration. All people, locations and results are illustrative.
- The [Winter Hacks brief](https://www.wemakedevs.org/aws/winter) supplied the challenge. The [WristHeat winner analysis](https://github.com/varad-oss/wristheat/blob/main/docs/hackathon/round2/01_WINNER_VIDEO_ANALYSIS.md) inspired the split-screen test.
- Map data and tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Leaflet BSD-2-Clause. Lucide ISC with Feather-derived icons under MIT. Inter, Instrument Sans and DM Mono fonts under SIL OFL 1.1.
- React, Vite, esbuild, tsx and Tailwind CSS use MIT licenses. AWS SDK for JavaScript, TypeScript and Playwright use Apache-2.0. Docker, DynamoDB Local, SAM CLI, Chrome and FFmpeg were used as development tools. Package versions are recorded in package-lock.json.


