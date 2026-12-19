// The dev server with sign-in served by a local Cognito stand-in instead of
// AWS, and routes and places from recorded Amazon Location answers unless
// LOCATION=amazon. Used by the browser tests and CI, which must not call AWS.
// The demo accounts are approved members. Emails in coordinators.txt become
// coordinators, invited with a temporary password shown at /mailbox.
// For the real thing, use `npm run dev`.
import { existsSync, readFileSync } from "node:fs";
import config from "../cognito.json";
import { createVerifier, emails, useVerifier } from "../auth";
import { demoPassword } from "../model";
import { seedDemo, startCognitoLocal } from "./cognito-local";

process.env.LOCATION ||= "fixture";
if (process.env.LOCATION === "fixture") process.env.VITE_DEMO_ROUTES = "1";
if (process.env.SEED === "empty") process.env.VITE_EMPTY_BOARD = "1";
process.env.COORDINATORS ??= existsSync("coordinators.txt")
  ? emails(readFileSync("coordinators.txt", "utf8")).join(",")
  : "";
const local = await startCognitoLocal({
  port: Number(process.env.COGNITO_LOCAL_PORT || 9229),
  password: process.env.DEMO_PASSWORD || demoPassword,
  cfg: config,
  ttl: Number(process.env.TOKEN_TTL || 3600),
  invite: emails(process.env.COORDINATORS),
});
const verifier = createVerifier(config);
verifier.cacheJwks(local.jwks);
useVerifier(verifier);
process.env.VITE_COGNITO_ENDPOINT = "http://127.0.0.1:" + local.port + "/";
console.log("Sign-in: local Cognito stand-in on 127.0.0.1:" + local.port);
const { init, updatePeople } = await import("../api");
await init();
await updatePeople((p) => seedDemo(p, process.env.SEED === "empty"));
await import("../dev");
