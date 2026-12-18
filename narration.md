## One bundle, two volunteers

Ten blankets in Delhi. Two volunteers see the same pickup. Watch both press Claim. One gets the reservation. The other sees alternatives before leaving.

## What’s in stock?

The Delhi board uses fictional data. See the blanket row. Forty available, eighteen reserved including our ten, none delivered.

## Collection

The volunteer confirms collection. Paharganj sees ten blankets coming. The fifteen minute reservation ends. The volunteer now has custody.

## A change at the shelter

A donor brings six blankets directly to Paharganj. The shelter changes its outstanding request from ten to four. Watch the volunteer’s screen.

## Who has the other six?

The stripes show six blankets still in the van. Yamuna needs six. The server rechecks capacity when the volunteer accepts.

## The connection drops

While the shelter is offline, the receipt button is disabled. When the connection returns, Paharganj confirms four. Six remain on the road.

## Independent receipts

Yamuna confirms six. The volunteer sees both handoffs on one receipt. Remember the receipt code. We’ll check it against the database.

## A fair comparison

Would group chat work? In this simulation, the volunteers act zero to ten seconds apart. With immediate messages, nobody doubles up. At three seconds of delay, both commit in three of eleven cases. A single coordinator also avoids duplicates. Blanket Run automates that check.

## A second race

Now a separate test. Two volunteers already carrying supplies compete for the last six places at Yamuna. Only one reroute succeeds. The other six stay with their carrier until a physical return.

## Twenty claims

We send twenty claims to DynamoDB Local. One commits. Nineteen conflict. One transaction saves both the board and a retry receipt. Retrying a confirmation cannot double count a delivery.

## The same receipt through AWS

The browser used a local Node server. Now AWS SAM invokes the packaged Lambda against the same database. The receipt code matches. Four blankets at Paharganj and six at Yamuna.

## Every blanket accounted for

Forty blankets available, ten delivered. All two hundred and thirty items accounted for. One pickup, two shelters, and a receipt for every blanket.

## Donor drop-off

A separate trial starts with one blanket. A donor picks a hub. Only a verified drop-off adds stock and unlocks the tracking receipt.

## Two people, one carrier

Aarav invites Meera. They agree where to meet and get driving directions. Two volunteers can travel together, while one stays accountable.

