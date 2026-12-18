# How we compared pickup methods

## Same offer, three procedures

Two volunteers want one ten-blanket bundle. The first acts at time zero. We replay the second person's attempt at each whole second from 0 through 10. Every case starts with fresh inventory. The app shows the number of cases in which two volunteers commit to the same pickup.

- **Group chat.** A volunteer posts and commits if no earlier claim is visible. The delay slider controls when that first post becomes visible. A message arriving at the exact decision time is visible. At zero delay, tied attempts are processed in order.
- **Coordinator approval.** Both wait for one person to approve the first request and decline the next. The coordinator is assumed available and consistent. The model does not count their time.
- **Blanket Run.** The same two requests run through the application's actual claim rules on an isolated in-memory board. Only accepted assignments count. This model exercises serialized claim decisions. A separate concurrent DynamoDB Local test checks the database transaction under contention.

| Assumed delay | Group chat | Coordinator approval | Blanket Run |
| --- | ---: | ---: | ---: |
| 0 seconds | 0/11 | 0/11 | 0/11 |
| 1 second | 1/11 | 0/11 | 0/11 |
| 3 seconds | 3/11 | 0/11 | 0/11 |
| 5 seconds | 5/11 | 0/11 | 0/11 |
| 10 seconds | 10/11 | 0/11 | 0/11 |

At three seconds the overlapping attempts are at 0, 1 and 2 seconds. Both an attentive coordinator and an accepted reservation prevent those overlaps. The software automates the decision. The model does not claim a rate of wasted trips, time savings, or an advantage over every group. Real messaging delays, human decisions, and how often attempts overlap have not been measured.

Use **Compare pickup methods** in the landing page or the standalone practice page to change the assumption. Run `npm test` to repeat the five boundary checks and the separate database tests.

## What the database tests establish

- Twenty concurrent attempts target the same pickup. The test checks one commit and 19 rejected attempts.
- A ten-blanket pickup is split into four and six after collection. A retry with the same receipt ID cannot double-count a handoff. A changed payload with the previous ID is rejected.
- A separate test adds a second six-blanket donation. Sixteen blankets are collected before the first shelter drops its request to four. Two volunteers each have six extras. Both proposals target the same six places at Yamuna. The test checks one acceptance, one conflict, six still held by the other volunteer, and a physical return restoring only those six to stock. This scenario has **236 items** because it includes the additional donation. The main demo has **230**.
- The UI suite interrupts a shelter connection and checks that receipt confirmation pauses. This is an offline guard. There is no queued offline delivery claim.

The local exercise is designed for demonstration and usability checks. The shared board still uses selectable demo identities. Use synthetic data only.
