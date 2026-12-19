// Browser sign-in with Amazon Cognito. One session per tab (sessionStorage),
// so two tabs can be two different people during a handoff. The API reads
// the ID token, which carries the email and the name.
import config from "./cognito.json";

export type Session = {
  username: string;
  id: string;
  refresh: string;
  expires: number;
};
/** A first sign-in with a temporary password, waiting for a new one. */
export type NewPassword = { email: string; name: string; session: string };
export type Field = "name" | "email" | "password" | "code";

const signupClient = import.meta.env?.VITE_SIGNUP_CLIENT_ID;
const key = signupClient ? "blanket-session-" + signupClient : "blanket-session";

// Tests point the browser at a local stand-in; everyone else uses Cognito.
export const localSignIn = Boolean(import.meta.env?.VITE_COGNITO_ENDPOINT);
export type CodeDelivery = { kind: "demo"; code: string } | { kind: "email" };
const endpoint = () =>
  import.meta.env?.VITE_COGNITO_ENDPOINT ||
  "https://cognito-idp." + (import.meta.env?.VITE_SIGNUP_REGION || config.region) + ".amazonaws.com/";

/** True when less than a minute of the ID token is left. */
export const needsRenewal = (expires: number, now: number) =>
  expires - now < 60_000;

export class RenewalUnavailable extends Error {}
/** Cognito said no. `field` is the input the message belongs next to. */
export class SignInError extends Error {
  constructor(
    public code: string,
    message: string,
    public field?: Field,
  ) {
    super(message);
  }
}
const busy = "Too many tries. Wait a few minutes and try again.";
const refusals: Record<string, [string, Field?]> = {
  NotAuthorizedException: ["Wrong email or password", "password"],
  UserNotFoundException: ["Wrong email or password", "password"],
  UserNotConfirmedException: ["Confirm your email first.", "code"],
  UsernameExistsException: ["An account with this email already exists. Sign in instead.", "email"],
  InvalidPasswordException: ["Use at least 8 characters.", "password"],
  CodeMismatchException: ["That code doesn't match. Try the latest code.", "code"],
  ExpiredCodeException: ["That code has expired. Tap Resend code for a new one.", "code"],
  InvalidParameterException: ["Check the email address.", "email"],
  CodeDeliveryFailureException: ["We couldn't send the email. Check the address.", "email"],
  LimitExceededException: [busy],
  TooManyRequestsException: [busy],
  TooManyFailedAttemptsException: [busy],
};

async function call(op: string, body: object): Promise<any> {
  let res: Response;
  try {
    res = await fetch(endpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService." + op,
      },
      body: JSON.stringify({ ClientId: signupClient || config.clientId, ...body }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("Can't reach sign-in. Check your connection and try again.");
  }
  const out = await res.json().catch(() => ({}));
  if (res.ok) return out;
  const code = String(out?.__type).split("#").at(-1)!;
  if (!refusals[code]) throw new Error("Sign-in isn't available right now. Try again.");
  throw new SignInError(code, ...refusals[code]);
}

const email = (text: string) => text.trim().toLowerCase();
function session(username: string, t: any, refresh = ""): Session {
  if (typeof t?.IdToken !== "string" || !Number.isFinite(t.ExpiresIn) || t.ExpiresIn <= 0)
    throw new Error("Sign-in isn't available right now. Try again.");
  return {
    username,
    id: t.IdToken,
    refresh: t.RefreshToken ?? refresh,
    expires: Date.now() + t.ExpiresIn * 1000,
  };
}

/** Signs in with Cognito. The caller saves the session. */
export async function signIn(user: string, password: string): Promise<Session | NewPassword> {
  const username = email(user);
  const out = await call("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: username, PASSWORD: password },
  });
  if (out.ChallengeName === "NEW_PASSWORD_REQUIRED") {
    let name = "";
    try {
      name = JSON.parse(out.ChallengeParameters.userAttributes).name ?? "";
    } catch {}
    return { email: username, name, session: out.Session };
  }
  return session(username, out.AuthenticationResult);
}
export async function newPassword(c: NewPassword, password: string, name: string) {
  const out = await call("RespondToAuthChallenge", {
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: c.session,
    ChallengeResponses: {
      USERNAME: c.email,
      NEW_PASSWORD: password,
      "userAttributes.name": name.trim(),
    },
  });
  return session(c.email, out.AuthenticationResult);
}
async function requestCode(op: string, body: object): Promise<CodeDelivery> {
  const out = await call(op, body);
  if (localSignIn) {
    if (typeof out?.DemoCode !== "string" || !/^\d{6}$/.test(out.DemoCode))
      throw new Error("No demo code available. Check the test address or sign in with your invitation.");
    return { kind: "demo", code: out.DemoCode };
  }
  if (out?.CodeDeliveryDetails?.DeliveryMedium !== "EMAIL")
    throw new Error("We couldn't confirm email delivery. Try again.");
  return { kind: "email" };
}
export const signUp = (name: string, user: string, password: string) =>
  requestCode("SignUp", {
    Username: email(user),
    Password: password,
    UserAttributes: [
      { Name: "email", Value: email(user) },
      { Name: "name", Value: name.trim() },
    ],
  });
export const confirmSignUp = (user: string, code: string) =>
  call("ConfirmSignUp", { Username: email(user), ConfirmationCode: code.trim() });
export const resendCode = (user: string) =>
  requestCode("ResendConfirmationCode", { Username: email(user) });
export const forgotPassword = (user: string) =>
  requestCode("ForgotPassword", { Username: email(user) });
export const resetPassword = (user: string, code: string, password: string) =>
  call("ConfirmForgotPassword", {
    Username: email(user),
    ConfirmationCode: code.trim(),
    Password: password,
  });

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(key) || "null");
    return s && typeof s.username === "string" && typeof s.id === "string"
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

/** A current ID token, renewed quietly when it is about to expire. */
export async function idToken(): Promise<string | null> {
  const s = loadSession();
  if (!s) return null;
  if (!needsRenewal(s.expires, Date.now())) return s.id;
  if (!s.refresh) return null;
  const current: Renewal = renewal ??= { retryAt: 0, delay: 1000 };
  if (Date.now() < current.retryAt) throw new RenewalUnavailable();
  current.pending ??= call("InitiateAuth", {
    AuthFlow: "REFRESH_TOKEN_AUTH",
    AuthParameters: { REFRESH_TOKEN: s.refresh },
  })
    .then((out) => {
      if (current !== renewal) return null;
      const next = session(s.username, out.AuthenticationResult, s.refresh);
      saveSession(next);
      return next.id;
    })
    .catch((cause) => {
      if (current !== renewal) return null;
      if (cause instanceof SignInError && cause.code === "NotAuthorizedException") {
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
