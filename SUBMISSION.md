# Blanket Run | Every blanket accounted for

On a cold evening, two volunteers may leave for the same pile of donations while a shelter receives help from another group. Blanket Run gives coordinators, volunteers and shelters a shared record of what is available, who has it and where it is needed.

In our fictional Delhi scenario, two volunteers claim the same ten blankets. One gets the pickup. When Paharganj reduces its request to four, the volunteer sees a new stop for six at Yamuna. Each shelter confirms its own receipt. The ledger shows ten delivered with no duplicate pickup. These figures describe a test scenario, not real relief outcomes.

React, TypeScript and Leaflet provide the dispatch board. The Lambda handler validates changes and uses conditional DynamoDB transactions for stock, assignments and retry receipts. We ran DynamoDB Local in Docker, tested twenty concurrent claims and verified the packaged Lambda with AWS SAM. The supplied deployment configuration uses API Gateway, DynamoDB and Amplify Hosting. We used local infrastructure for the demonstration.

## Credits and disclosure

- Built with OpenAI Codex for design, coding, testing, documentation and walkthrough production. The video uses captured Chrome screens and synthetic Microsoft Heera narration. No real volunteer footage or endorsements.
- The [Winter Hacks brief](https://www.wemakedevs.org/aws/winter) supplied the problem. The [WristHeat winner analysis](https://github.com/varad-oss/wristheat/blob/main/docs/hackathon/round2/01_WINNER_VIDEO_ANALYSIS.md) inspired the split-screen test.
- Map data and standard tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Leaflet BSD-2-Clause. Lucide ISC with Feather-derived icons under MIT. Inter, Instrument Sans and DM Mono fonts under SIL OFL 1.1.
- React, Vite and Tailwind CSS use MIT licenses. AWS SDK for JavaScript, TypeScript and Playwright use Apache-2.0. Docker, DynamoDB Local, SAM CLI, Chrome and FFmpeg were used as development tools. Dependency versions are in package-lock.json.

## Publication checklist

Verify student eligibility, team check-in and project history against the [event rules](https://www.wemakedevs.org/aws/winter/rules). Publish the source repository, upload the video to YouTube as public or unlisted, verify both links signed out and submit the links and writeup via the event form. The December 20 target is 9 PM IST, ahead of the published midnight close.


