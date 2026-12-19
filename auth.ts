// Who is making this change? Verified from the Amazon Cognito access token,
// never from the request body.
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { FetchError, JwtBaseError } from "aws-jwt-verify/error";
import config from "./cognito.json";
import { account, type Account } from "./model";

export type Identity = Account;

export class AuthError extends Error {
  name = "AuthError";
  constructor(message = "Sign in to continue") {
    super(message);
  }
}

/** Email addresses from a comma- or line-separated list, lowercased. */
export const emails = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((e) => e.toLowerCase())
    .filter((e) => e.includes("@"));

export function bearer(headers?: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(headers ?? {}))
    if (key.toLowerCase() === "authorization" && value?.startsWith("Bearer "))
      return value.slice(7).trim() || undefined;
  return undefined;
}

/** Maps a verified token's username and groups to the app identity. */
export function identityFromClaims(claims: Record<string, unknown>): Identity {
  const a =
    typeof claims.username === "string" ? account(claims.username) : undefined;
  const groups = claims["cognito:groups"];
  if (!a || !Array.isArray(groups) || !groups.includes(a.role))
    throw new AuthError();
  return { ...a };
}

export function createVerifier(cfg: { userPoolId: string; clientId: string }) {
  const jwt = CognitoJwtVerifier.create({
    userPoolId: cfg.userPoolId,
    clientId: cfg.clientId,
    tokenUse: "access",
  });
  return {
    async verify(token: string): Promise<Identity> {
      try {
        return identityFromClaims(await jwt.verify(token));
      } catch (e) {
        // Cognito's keys unreachable: a server problem, so don't sign people out.
        if (e instanceof FetchError) throw e;
        if (e instanceof JwtBaseError || e instanceof AuthError)
          throw new AuthError();
        throw e;
      }
    },
    cacheJwks: (jwks: unknown) =>
      jwt.cacheJwks(jwks as Parameters<typeof jwt.cacheJwks>[0]),
  };
}

let current: ReturnType<typeof createVerifier> | null = null;
/** Swap the verifier, for tests and the local Cognito stand-in. */
export const useVerifier = (v: typeof current) => {
  current = v;
};

export async function authenticate(
  headers?: Record<string, string | undefined>,
): Promise<Identity> {
  const token = bearer(headers);
  if (!token) throw new AuthError();
  current ??= createVerifier({
    userPoolId: process.env.COGNITO_USER_POOL_ID || config.userPoolId,
    clientId: process.env.COGNITO_CLIENT_ID || config.clientId,
  });
  return current.verify(token);
}
