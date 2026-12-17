## Two volunteers. One bundle.

It's a winter evening in Delhi. Two volunteers are heading for the same ten blankets. Halfway through the trip, the shelter says it only needs four. Where do the other six go?

## One board for the whole network

Blanket Run connects collection points, shelters, and volunteers. Here, a coordinator can see the stock on hand, the bundles already promised, and what's actually moving. This demonstration uses fictional locations and donations.

## 230 donated items, tracked by category

Every donation starts at a collection point. We keep blankets separate from jackets, and match jackets by size. Watch the first row. There are fifty blankets available, and none of our ten have left yet.

## Two browser sessions • the same 10 blankets

Aarav and Meera open separate browser sessions. Both see the same urgent pickup from Karol Bagh. The list ranks matches by urgency, estimated distance and request age. They both press Claim pickup.

## One claim succeeds. The other volunteer sees alternatives.

Aarav wins the claim on the left. Meera gets a conflict message, and can choose another pickup. A single conditional transaction reserves the bundle and the space at the shelter together.

## 10 blankets leave the collection point

Aarav confirms collection. On the right, the shelter sees ten blankets coming. A reservation would expire after fifteen minutes. Once collected, these blankets stay with the volunteer until a handoff or return.

## Another donor arrives at Paharganj

Now someone walks into the shelter and donates six more blankets independently. The shelter changes its outstanding request from ten to four.

## 4 still needed • 6 in the volunteer’s custody

Look at the volunteer's screen. Six blankets need a destination. They haven't magically gone back into stock. Blanket Run finds a second shelter that can take all six.

## The volunteer accepts a second stop

Aarav accepts the revised route. The server checks that the second shelter still has room. If no shelter could accept them, the blankets would stay with Aarav until he confirmed a physical return.

## Paharganj confirms 4

The first shelter acknowledges four. That receipt comes from the receiving shelter's view. If the connection drops, confirmation is paused.

## Yamuna confirms 6

Yamuna confirms the remaining six. The volunteer now has a timestamped record of both handoffs. Retrying a confirmation cannot count the same delivery twice.

## The total stays at 230

Compare the ledger. Available stock fell by ten, delivered stock rose by ten, and the donated total stayed exactly the same.

## AWS SAM • local Lambda invocation • DynamoDB Local

The browser demo uses a local Node server with the same TypeScript handler. Here's a separate invocation through AWS SAM, reading the actual receipt from Dynamo D B Local. The deployment template connects API Gateway to Lambda. Amplify can host the web app.

## One winner out of 20 concurrent claims

We also raced twenty requests against one bundle in Dynamo D B Local. One committed. Nineteen conflicted. We checked competing routes, retries, expired claims, and returns.

## Every blanket accounted for

Ten blankets collected. Four delivered to one shelter, six to another. One duplicate pickup prevented in this scenario. That's Blanket Run. Every blanket accounted for.

