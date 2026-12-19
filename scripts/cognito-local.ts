// A local stand-in for Amazon Cognito, used only by tests and the test dev
// server. Users live in memory, tokens are signed with a throwaway RSA key,
// and every email it would send appears at GET /mailbox.
import { createHash, generateKeyPairSync, randomInt, randomUUID, sign } from "node:crypto";
import { accounts, type People } from "../model";

type Cfg = { region: string; userPoolId: string; clientId: string };
type User = {
  sub: string;
  email: string;
  name: string;
  password: string;
  confirmed: boolean;
  verified: boolean;
  invited?: boolean;
  code?: string;
  reset?: string;
};
export type Mail = { to: string; kind: "signup" | "reset" | "invite"; code: string; at: number };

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

/** The same sub for an email every time, so a restart keeps the people list valid. */
export function subOf(email: string) {
  const h = createHash("sha256").update(email.toLowerCase()).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), "4" + h.slice(13, 16), "8" + h.slice(17, 20), h.slice(20, 32)].join("-");
}

/** Claims shaped like a Cognito user pool ID token. */
export function idClaims(
  cfg: Cfg,
  u: { sub: string; email: string; name: string; verified: boolean },
  ttl = 3600,
) {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: u.sub,
    aud: cfg.clientId,
    email_verified: u.verified,
    token_use: "id",
    auth_time: now,
    iss: "https://cognito-idp." + cfg.region + ".amazonaws.com/" + cfg.userPoolId,
    "cognito:username": u.sub,
    origin_jti: randomUUID(),
    event_id: randomUUID(),
    exp: now + ttl,
    iat: now,
    jti: randomUUID(),
    name: u.name,
    email: u.email,
  };
}

/** Claims shaped like a Cognito user pool access token. */
export function accessClaims(cfg: Cfg, sub: string, ttl = 3600) {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub,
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
    username: sub,
  };
}

/** The demo accounts as approved members. Returns null when they already are. */
export function seedDemo(people: People, empty = false): People | null {
  const next = { ...people };
  let changed = false;
  for (const a of accounts) {
    const sub = subOf(a.email),
      old = people[sub];
    if (empty && old) continue;
    if (old?.status === "approved" && old.role === a.role && old.site === a.site && old.name === a.name)
      continue;
    next[sub] = { ...a, status: "approved", v: (old?.v ?? 0) + 1 };
    if (empty) delete next[sub].site;
    changed = true;
  }
  return changed ? next : null;
}

class Fault extends Error {
  constructor(public type: string, message: string) {
    super(message);
  }
}
function code(previous?: string) {
  let next: string;
  do next = String(randomInt(0, 1e6)).padStart(6, "0");
  while (next === previous);
  return next;
}
const hide = (email: string) => email[0] + "***@" + email.split("@")[1];

/**
 * Serves SignUp, ConfirmSignUp, ResendConfirmationCode, ForgotPassword,
 * ConfirmForgotPassword, InitiateAuth (USER_PASSWORD_AUTH and
 * REFRESH_TOKEN_AUTH) and RespondToAuthChallenge (NEW_PASSWORD_REQUIRED) on
 * 127.0.0.1, answering like Cognito. The demo accounts are confirmed users.
 * Each email in `invite` gets a temporary password, as auth:setup's invites do.
 */
export async function startCognitoLocal(opts: {
  port: number;
  password: string;
  cfg: Cfg;
  ttl?: number;
  invite?: string[];
}) {
  const { createServer } = await import("node:http");
  const keys = issuer();
  const ttl = opts.ttl ?? 3600;
  const users = new Map<string, User>();
  const refreshers = new Map<string, string>();
  const challenges = new Map<string, string>();
  const mailbox: Mail[] = [];
  const mail = (to: string, kind: Mail["kind"], code: string) =>
    mailbox.push({ to, kind, code, at: Date.now() });
  const add = (u: Omit<User, "sub">) => users.set(u.email, { ...u, sub: subOf(u.email) });
  for (const a of accounts)
    add({ email: a.email, name: a.name, password: opts.password, confirmed: true, verified: true });
  for (const email of opts.invite ?? [])
    if (!users.has(email)) {
      const password = "temp-" + code();
      add({ email, name: email.split("@")[0], password, confirmed: true, verified: true, invited: true });
      mail(email, "invite", password);
    }

  const user = (x: any) => users.get(String(x.Username ?? x.AuthParameters?.USERNAME ?? "").trim().toLowerCase());
  const strong = (password: unknown) => {
    if (typeof password !== "string" || password.length < 8)
      throw new Fault("InvalidPasswordException", "Password did not conform with policy: Password not long enough");
    return password;
  };
  const delivery = (email: string, DemoCode?: string) => ({
    DemoCode,
    CodeDeliveryDetails: { Destination: hide(email), DeliveryMedium: "EMAIL", AttributeName: "email" },
  });
  const tokens = (u: User, refresh: boolean) => {
    const out: Record<string, unknown> = {
      IdToken: keys.sign(idClaims(opts.cfg, u, ttl)),
      AccessToken: keys.sign(accessClaims(opts.cfg, u.sub, ttl)),
      ExpiresIn: ttl,
      TokenType: "Bearer",
    };
    if (refresh) {
      const token = randomUUID();
      refreshers.set(token, u.email);
      out.RefreshToken = token;
    }
    return { AuthenticationResult: out, ChallengeParameters: {} };
  };
  const denied = () => new Fault("NotAuthorizedException", "Incorrect username or password.");

  const ops: Record<string, (x: any) => object> = {
    SignUp(x) {
      const email = String(x.Username ?? "").trim().toLowerCase();
      const attr = (name: string) =>
        (x.UserAttributes ?? []).find((a: any) => a.Name === name)?.Value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        throw new Fault("InvalidParameterException", "Invalid email address format.");
      if (!String(attr("name") ?? "").trim())
        throw new Fault("InvalidParameterException", "Attributes did not conform to the schema: name: The attribute is required");
      if (users.has(email)) throw new Fault("UsernameExistsException", "An account with the given email already exists.");
      const u = { email, name: String(attr("name")).trim(), password: strong(x.Password), confirmed: false, verified: false, code: code() };
      add(u);
      mail(email, "signup", u.code);
      return { UserConfirmed: false, UserSub: subOf(email), ...delivery(email, u.code) };
    },
    ConfirmSignUp(x) {
      const u = user(x);
      if (!u || u.confirmed || u.code !== x.ConfirmationCode)
        throw new Fault("CodeMismatchException", "Invalid verification code provided, please try again.");
      Object.assign(u, { confirmed: true, verified: true, code: undefined });
      return {};
    },
    ResendConfirmationCode(x) {
      const u = user(x);
      if (!u) return delivery(String(x.Username));
      if (u.confirmed) throw new Fault("InvalidParameterException", "User is already confirmed.");
      u.code = code(u.code);
      mail(u.email, "signup", u.code);
      return delivery(u.email, u.code);
    },
    ForgotPassword(x) {
      const u = user(x);
      if (!u?.confirmed || u.invited) return delivery(String(x.Username));
      u.reset = code(u.reset);
      mail(u.email, "reset", u.reset);
      return delivery(u.email, u.reset);
    },
    ConfirmForgotPassword(x) {
      const u = user(x);
      if (!u?.reset || u.reset !== x.ConfirmationCode)
        throw new Fault("CodeMismatchException", "Invalid verification code provided, please try again.");
      Object.assign(u, { password: strong(x.Password), reset: undefined, invited: false });
      return {};
    },
    InitiateAuth(x) {
      const params = x.AuthParameters ?? {};
      if (x.AuthFlow === "REFRESH_TOKEN_AUTH") {
        const u = users.get(refreshers.get(String(params.REFRESH_TOKEN)) ?? "");
        if (!u) throw new Fault("NotAuthorizedException", "Invalid Refresh Token");
        return tokens(u, false);
      }
      if (x.AuthFlow !== "USER_PASSWORD_AUTH")
        throw new Fault("InvalidParameterException", "Unsupported auth flow");
      const u = user(x);
      if (!u || u.password !== params.PASSWORD) throw denied();
      if (!u.confirmed) throw new Fault("UserNotConfirmedException", "User is not confirmed.");
      if (!u.invited) return tokens(u, true);
      const session = randomUUID();
      challenges.set(session, u.email);
      return {
        ChallengeName: "NEW_PASSWORD_REQUIRED",
        Session: session,
        ChallengeParameters: {
          USER_ID_FOR_SRP: u.sub,
          requiredAttributes: "[]",
          userAttributes: JSON.stringify({ email: u.email, email_verified: "true", name: u.name }),
        },
      };
    },
    RespondToAuthChallenge(x) {
      const u = users.get(challenges.get(String(x.Session)) ?? "");
      if (x.ChallengeName !== "NEW_PASSWORD_REQUIRED" || !u)
        throw new Fault("NotAuthorizedException", "Invalid session for the user, session is expired.");
      const r = x.ChallengeResponses ?? {};
      u.password = strong(r.NEW_PASSWORD);
      if (typeof r["userAttributes.name"] === "string" && r["userAttributes.name"].trim())
        u.name = r["userAttributes.name"].trim();
      u.invited = false;
      challenges.delete(String(x.Session));
      return tokens(u, true);
    },
  };

  const cors = {
    "Access-Control-Allow-Headers": "content-type,x-amz-target,x-amz-user-agent",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  };
  const loopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    res.setHeader("Cache-Control", "no-store");
    if (!loopback.test("http://" + req.headers.host) ||
        (origin && (req.url === "/mailbox" || !loopback.test(origin)))) {
      res.writeHead(403);
      return res.end();
    }
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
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
    if (req.method === "GET" && req.url === "/mailbox") return reply(200, mailbox);
    let body = "";
    for await (const chunk of req) body += chunk;
    const op = ops[String(req.headers["x-amz-target"]).replace("AWSCognitoIdentityProviderService.", "")];
    try {
      if (!op) throw new Fault("UnknownOperationException", "Unknown operation");
      const x = JSON.parse(body || "{}");
      if (x.ClientId !== opts.cfg.clientId)
        throw new Fault("ResourceNotFoundException", "User pool client does not exist.");
      reply(200, op(x));
    } catch (e) {
      reply(400, e instanceof Fault ? { __type: e.type, message: e.message } : { __type: "SerializationException" });
    }
  });
  await new Promise<void>((resolve) =>
    server.listen(opts.port, "127.0.0.1", resolve),
  );
  const port = (server.address() as { port: number }).port;
  return { server, port, jwks: keys.jwks, mailbox };
}
