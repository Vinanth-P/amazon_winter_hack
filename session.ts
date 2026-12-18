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
  if (!res.ok)
    throw new Error(
      /NotAuthorized|UserNotFound/.test(String(body.__type))
        ? "Wrong account or password"
        : "Sign-in isn't available right now. Try again.",
    );
  if (body.ChallengeName || !body.AuthenticationResult)
    throw new Error("This account needs setup. Run npm run auth:setup.");
  return body.AuthenticationResult;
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
export const saveSession = (s: Session) =>
  sessionStorage.setItem(key, JSON.stringify(s));
export const clearSession = () => sessionStorage.removeItem(key);

let renewing: Promise<string | null> | null = null;
/** A current access token, renewed quietly when it is about to expire. */
export async function accessToken(): Promise<string | null> {
  const s = loadSession();
  if (!s) return null;
  if (!needsRenewal(s.expires, Date.now())) return s.access;
  if (!s.refresh) return null;
  renewing ??= initiate("REFRESH_TOKEN_AUTH", { REFRESH_TOKEN: s.refresh })
    .then((t) => {
      saveSession({
        ...s,
        access: t.AccessToken,
        expires: Date.now() + t.ExpiresIn * 1000,
      });
      return t.AccessToken;
    })
    .catch(() => null)
    .finally(() => {
      renewing = null;
    });
  return renewing;
}
