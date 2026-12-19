# First-time practice test

## Two-phone check for the locked preview

Use a clearly named test group and consenting testers. The preview password opens the website. Each tester then signs in with their own account. Keep passwords, codes and private links out of the results. Use fictional items and public meeting points. No real street reports are needed.

1. On a laptop, the group owner sets up a collection point and a nearby shelter, then approves one volunteer and one shelter account. On phone A, the volunteer signs in. On phone B, shelter staff request one blanket. The owner records one test blanket.
2. On phone A, claim and confirm pickup. Allow location, start GPS and enable voice. From a safe pedestrian area, have a second person observe the screen while the tester moves. The car and scooter routes are not walking directions. Check that the coordinator sees the position change and phone B shows an ETA.
3. On phone A, tap repeat and listen for an audible instruction. Mute, repeat and re-enable voice. Switch away briefly and verify GPS sharing pauses. Return to the app and verify a fresh fix arrives. Record the device, operating system and browser.
4. Phone B confirms receipt once. Verify one delivered item, zero in transit and no active tracking dot. Check the donor receipt without a staff login. Revoke any outstanding invitations.

| Device and browser | Location and ETA | Voice and mute | Pause and resume | Receipt | Notes |
| --- | --- | --- | --- | --- | --- |
| Volunteer | | | | | |
| Shelter | | | | | |

## Independent practice session

One volunteer or classmate outside the team can do this on a laptop. The exercise needs no installation or backend. It works with a keyboard or pointer. Run a separate session for each participant. The app only records the elapsed time of practice actions in memory. It does not identify a participant, upload results or measure real deliveries.

## Preparation

Run `npm run build` and `npm run standalone` from a fresh install, then open `dist/practice.html`. The submission kit already contains a copy called `practice.html`. Open it directly in a browser. If the phone's file viewer cannot execute JavaScript, use a desktop browser or serve that file on a static HTTPS host. The shared app's `?practice` link runs the same exercise in one tab.

## Read this aloud

> May we use anonymous timing notes to improve a student prototype? You can stop at any point. You’re collecting ten blankets at Karol Bagh. The shelter may change what it needs. See whether you can account for all ten and find the final receipt. Use the other roles when you need to. Tell me what you think is happening.

Do not coach the person through the buttons. If they ask for help, mark the step as assisted. When the request changes, ask where the surplus is and who can confirm delivery. At the end, ask them to identify how many blankets reached each shelter and to describe one confusing moment.

## Record the result

With permission, choose **Save timings** after both receipts. The file contains cumulative milliseconds for the practice steps, plus the quantities received. The timer begins when the participant presses Start practice. The demand reduction is automatic immediately after pickup. Subtract the pickup time from the reroute time to measure how long the decision took in this exercise. A refresh restarts the session.

| Session | Device | Finished unaided? | Start to claim | Pickup to revised route | Named both quantities? | Help or confusion |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | | | | | | |
| 02 | | | | | | |
| 03 | | | | | | |

Include unfinished attempts in the denominator. Keep only notes you have permission to use. A statement such as “two of three testers finished without hints” is appropriate only if a test actually found that. Do not count automated browser sessions as people. No independent participant results are included in this package.

## Optional manual comparison

Use two people and a coordinator in a private, fictional exercise. Give them a ten-blanket offer, a reduction to four and a second shelter needing six. Run once with their usual coordination procedure and once with the shared app. Alternate the order for the next group. Record the count of duplicate commitments before departure, time until both people see the new request, and whether the final count reconciles. Ask for consent before keeping any notes. Keep these observations separate from the app’s timing simulation.
