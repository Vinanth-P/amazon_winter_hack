// A local stand-in for Amazon Cognito, used only by tests and the test dev
// server. It signs Cognito-shaped access tokens with a throwaway RSA key.
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";

const b64 = (x: object | Buffer) =>
  (Buffer.isBuffer(x) ? x : Buffer.from(JSON.stringify(x))).toString(
    "base64url",
  );

/** A throwaway signing key and its public JWKS. */
export function issuer(kid = "local-" + randomUUID().slice(0, 8)) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" };
  return {
    jwks: { keys: [jwk] },
    sign(claims: Record<string, unknown>) {
      const head = b64({ kid, alg: "RS256" }) + "." + b64(claims);
      return head + "." + b64(sign("RSA-SHA256", Buffer.from(head), privateKey));
    },
  };
}

/** Claims shaped like a Cognito user pool access token. */
export function accessClaims(
  cfg: { region: string; userPoolId: string; clientId: string },
  username: string,
  groups: string[],
  ttl = 3600,
) {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: randomUUID(),
    "cognito:groups": groups,
    iss: "https://cognito-idp." + cfg.region + ".amazonaws.com/" + cfg.userPoolId,
    client_id: cfg.clientId,
    origin_jti: randomUUID(),
    event_id: randomUUID(),
    token_use: "access",
    scope: "aws.cognito.signin.user.admin",
    auth_time: now,
    exp: now + ttl,
    iat: now,
    jti: randomUUID(),
    username,
  };
}
