// Browser sign-in with Amazon Cognito. One session per tab (sessionStorage),
// so two tabs can be two different people during a handoff.
import config from "./cognito.json";

export type Session = {
  username: string;
  access: string;
  refresh: string;
  expires: number;
};

const key = "blanket-session";

// Tests point the browser at a local stand-in; everyone else uses Cognito.
const endpoint = () =>
  import.meta.env?.VITE_COGNITO_ENDPOINT ||
  "https://cognito-idp." + config.region + ".amazonaws.com/";

/** True when less than a minute of the access token is left. */
export const needsRenewal = (expires: number, now: number) =>
  expires - now < 60_000;

type Tokens = { AccessToken: string; RefreshToken?: string; ExpiresIn: number };
class NotAuthorized extends Error {}
export class RenewalUnavailable extends Error {}

async function initiate(
  flow: "USER_PASSWORD_AUTH" | "REFRESH_TOKEN_AUTH",
  params: Record<string, string>,
): Promise<Tokens> {
  let res: Response;
  try {
    res = await fetch(endpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: flow,
        ClientId: config.clientId,
        AuthParameters: params,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("Can't reach sign-in. Check your connection and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String(body?.__type).split("#").at(-1);
    if (code === "NotAuthorizedException")
      throw new NotAuthorized("Wrong account or password");
    throw new Error(
      code === "UserNotFoundException"
        ? "Wrong account or password"
        : "Sign-in isn't available right now. Try again.",
    );
  }
  const tokens = body?.AuthenticationResult;
  if (body?.ChallengeName || !tokens)
    throw new Error("This account needs setup. Run npm run auth:setup.");
  if (!tokens.AccessToken || typeof tokens.AccessToken !== "string" ||
      !Number.isFinite(tokens.ExpiresIn) || tokens.ExpiresIn <= 0)
    throw new Error("Sign-in isn't available right now. Try again.");
  return tokens;
}

/** Signs in with Cognito. The caller saves the session. */
export async function signIn(username: string, password: string) {
  const name = username.trim().toLowerCase();
  const t = await initiate("USER_PASSWORD_AUTH", {
    USERNAME: name,
    PASSWORD: password,
  });
  const session: Session = {
    username: name,
    access: t.AccessToken,
    refresh: t.RefreshToken ?? "",
    expires: Date.now() + t.ExpiresIn * 1000,
  };
  return session;
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(key) || "null");
    return s && typeof s.username === "string" && typeof s.access === "string"
      ? s
      : null;
  } catch {
    return null;
  }
}
type Renewal = {
  pending?: Promise<string | null>;
  retryAt: number;
  delay: number;
};
let renewal: Renewal | undefined;

export function saveSession(s: Session) {
  sessionStorage.setItem(key, JSON.stringify(s));
  renewal = undefined;
}
export function clearSession() {
  sessionStorage.removeItem(key);
  renewal = undefined;
}

/** A current access token, renewed quietly when it is about to expire. */
export async function accessToken(): Promise<string | null> {
  const s = loadSession();
  if (!s) return null;
  if (!needsRenewal(s.expires, Date.now())) return s.access;
  if (!s.refresh) return null;
  const current: Renewal = renewal ??= { retryAt: 0, delay: 1000 };
  if (Date.now() < current.retryAt) throw new RenewalUnavailable();
  current.pending ??= initiate("REFRESH_TOKEN_AUTH", { REFRESH_TOKEN: s.refresh })
    .then((t) => {
      if (current !== renewal) return null;
      saveSession({
        ...s,
        access: t.AccessToken,
        refresh: t.RefreshToken ?? s.refresh,
        expires: Date.now() + t.ExpiresIn * 1000,
      });
      return t.AccessToken;
    })
    .catch((cause) => {
      if (current !== renewal) return null;
      if (cause instanceof NotAuthorized) {
        clearSession();
        return null;
      }
      current.retryAt = Date.now() + current.delay;
      current.delay = Math.min(current.delay * 2, 8000);
      throw new RenewalUnavailable("Reconnecting", { cause });
    })
    .finally(() => {
      current.pending = undefined;
    });
  return current.pending;
}
