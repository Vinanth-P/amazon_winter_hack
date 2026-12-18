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

/**
 * Serves InitiateAuth (USER_PASSWORD_AUTH and REFRESH_TOKEN_AUTH) and the
 * pool's JWKS on 127.0.0.1, answering like Cognito, so tests can sign in
 * without touching AWS. Accounts come from the roster in model.ts.
 */
export async function startCognitoLocal(opts: {
  port: number;
  password: string;
  cfg: { region: string; userPoolId: string; clientId: string };
  ttl?: number;
}) {
  const { createServer } = await import("node:http");
  const { account } = await import("../model");
  const keys = issuer();
  const ttl = opts.ttl ?? 3600;
  const refreshers = new Map<string, string>();
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "content-type,x-amz-target,x-amz-user-agent",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  };
  const server = createServer(async (req, res) => {
    const reply = (status: number, x: object) => {
      res.writeHead(status, { ...cors, "Content-Type": "application/x-amz-json-1.1" });
      res.end(JSON.stringify(x));
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.method === "GET" && req.url?.endsWith("/.well-known/jwks.json"))
      return reply(200, keys.jwks);
    let body = "";
    for await (const chunk of req) body += chunk;
    let x: any;
    try {
      x = JSON.parse(body || "{}");
    } catch {
      return reply(400, { __type: "SerializationException" });
    }
    const denied = () =>
      reply(400, {
        __type: "NotAuthorizedException",
        message: "Incorrect username or password.",
      });
    if (req.headers["x-amz-target"] !== "AWSCognitoIdentityProviderService.InitiateAuth")
      return reply(400, { __type: "UnknownOperationException" });
    if (x.ClientId !== opts.cfg.clientId)
      return reply(400, {
        __type: "ResourceNotFoundException",
        message: "User pool client does not exist.",
      });
    const params = x.AuthParameters ?? {};
    let username: string | undefined;
    if (x.AuthFlow === "USER_PASSWORD_AUTH") {
      const a = account(String(params.USERNAME ?? ""));
      if (!a || params.PASSWORD !== opts.password) return denied();
      username = a.username;
    } else if (x.AuthFlow === "REFRESH_TOKEN_AUTH") {
      username = refreshers.get(String(params.REFRESH_TOKEN ?? ""));
      if (!username) return denied();
    } else return reply(400, { __type: "InvalidParameterException" });
    const a = account(username)!;
    const result: Record<string, unknown> = {
      AccessToken: keys.sign(accessClaims(opts.cfg, a.username, [a.role], ttl)),
      ExpiresIn: ttl,
      TokenType: "Bearer",
    };
    if (x.AuthFlow === "USER_PASSWORD_AUTH") {
      const refresh = randomUUID();
      refreshers.set(refresh, a.username);
      result.RefreshToken = refresh;
    }
    reply(200, { AuthenticationResult: result, ChallengeParameters: {} });
  });
  await new Promise<void>((resolve) =>
    server.listen(opts.port, "127.0.0.1", resolve),
  );
  const port = (server.address() as { port: number }).port;
  return { server, port, jwks: keys.jwks };
}
