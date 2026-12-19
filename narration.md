# Blanket Run demo narration (2:50)

## 0:00 Delhi relief night

Winter nights in Delhi move fast. Donated blankets sit at collection points, five night shelters post what they need tonight, and volunteers ride out on scooters. Every screen here uses fictional sample people and places.

## 0:15 Two volunteers tap Claim at once

Watch Aarav and Meera tap Claim on the same ten blankets at Karol Bagh Hub at the exact same moment. DynamoDB commits one reservation in a single transaction. Aarav gets the pickup, and Meera immediately sees it is already claimed.

## 0:35 Shelter cuts need mid-route

Aarav confirms pickup and heads toward Paharganj Shelter. Halfway there, another donor arrives, so Paharganj cuts its need from ten blankets to four. Within one refresh, Aarav's phone chimes and shows six extra blankets waiting for a new stop. He accepts the reroute, and the server checks capacity at Yamuna Night Shelter.

## 1:00 Ledger stays exact

Paharganj confirms four blankets, and Yamuna confirms six. Open the coordinator's inventory ledger. Available, reserved, in transit, and delivered still add up to two hundred and thirty items. Every blanket is accounted for with a receipt.

## 1:15 Email sign-up and coordinator approval

Bringing a new volunteer on board takes one minute. Nisha creates an account with her email and a six-digit code from Amazon Cognito. She stays pending until the coordinator approves her on the People screen.

## 1:30 Live run on Amazon dark map

Out on the road, Blanket Run renders a dark Amazon Location map with live car or scooter traffic and the India political view. Starting GPS adds Aarav's filtered blue dot and live minutes left, keeps the screen awake, and prompts arrival after two nearby fixes. One tap switches labels to Hindi.

## 1:55 Anonymous street report and volunteer delivery

Anyone who sees people sleeping outdoors can submit an anonymous street report with a rounded location and a note. Reports expire at ten in the morning. The coordinator verifies the spot, and a volunteer delivers blankets or returns unused stock.

## 2:15 Donor tracker, shelter ETA, and coordinator live map

As the volunteer drives, three views stay in sync. The coordinator sees moving dots on the dispatch map. The shelter sees live arrival minutes on its screen. The donor opens a four-step tracker showing progress and ETA, with zero volunteer names or volunteer coordinates exposed.

## 2:30 AWS services on screen

Everything runs on AWS. Amplify Hosting serves the web app. API Gateway HTTP API and AWS Lambda run the shared handler. DynamoDB keeps the ledger exact. Amazon Cognito handles sign-in, and Amazon Location powers maps, routes, and places.
