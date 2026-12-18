# Blanket Run

A browser-based winter relief workspace for Delhi built with React, TypeScript, Leaflet, Lambda and DynamoDB. Coordinators receive donations and monitor assignments, volunteers take custody of specific bundles, and shelters adjust demand and acknowledge receipt. The demonstration uses fictional locations, and each coordinator, volunteer and shelter signs in with Amazon Cognito. Donors follow a donation with a tracking code, without an account.

The primary proof is that simultaneous attempts produce only one pickup and a changing request leaves every collected item assigned, held or confirmed. The shared ledger drives every count. On phones a volunteer should be able to follow a revised route and see who confirmed each handoff. Only a carrier in transit can share an encrypted, expiring live link. Donors can offer single items. Coordinators admit verified stock and oversee voluntary pairs. Each run keeps one carrier accountable.
