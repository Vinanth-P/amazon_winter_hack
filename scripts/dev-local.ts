// The dev server with sign-in served by a local Cognito stand-in instead of
// AWS, and routes and places from recorded Amazon Location answers unless
// LOCATION=amazon. Used by the browser tests and CI, which must not call AWS.
// For the real thing, use `npm run dev`.
import config from "../cognito.json";
import { createVerifier, useVerifier } from "../auth";
import { demoPassword } from "../model";
import { startCognitoLocal } from "./cognito-local";

process.env.LOCATION ||= "fixture";
const local = await startCognitoLocal({
  port: Number(process.env.COGNITO_LOCAL_PORT || 9229),
  password: process.env.DEMO_PASSWORD || demoPassword,
  cfg: config,
  ttl: Number(process.env.TOKEN_TTL || 3600),
});
const verifier = createVerifier(config);
verifier.cacheJwks(local.jwks);
useVerifier(verifier);
process.env.VITE_COGNITO_ENDPOINT = "http://127.0.0.1:" + local.port + "/";
console.log("Sign-in: local Cognito stand-in on 127.0.0.1:" + local.port);
await import("../dev");
