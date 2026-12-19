// Who is making this change? Verified from the Amazon Cognito ID token, never
// from the request body, then matched to the group's people list.
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { FetchError, JwtBaseError } from "aws-jwt-verify/error";
import config from "./cognito.json";
import { whoOf, type People, type Person, type Role } from "./model";

export type Claims = {
  sub: string;
  email: string;
  verified: boolean;
  name: string;
};

export class AuthError extends Error {
  name = "AuthError";
  constructor(message = "Sign in to continue") {
    super(message);
  }
}
/** Signed in, but not allowed to do this. HTTP 403. */
export class Refused extends Error {
  name = "Refused";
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

/** The fields we use from a verified ID token. */
export function claimsOf(c: Record<string, unknown>): Claims {
  if (typeof c.sub !== "string" || !c.sub || typeof c.email !== "string" || !c.email)
    throw new AuthError();
  return {
    sub: c.sub,
    email: c.email.toLowerCase(),
    verified: c.email_verified === true || c.email_verified === "true",
    name: typeof c.name === "string" ? c.name.replace(/\s+/g, " ").trim() : "",
  };
}

/** The token's name, or the email's local part, made unique in the group: a second Rahul is "Rahul 2". */
export function displayName(people: People, c: Claims) {
  const base = (c.name || c.email.split("@")[0]).slice(0, 40).trim();
  const taken = new Set(Object.values(people).map((p) => p.name.toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = base + " " + i;
  return name;
}

/**
 * Adds a first-time person as a pending volunteer. A verified email on the
 * coordinators list makes a new or pending person an approved coordinator.
 * Returns null when nothing changes.
 */
export function enroll(people: People, c: Claims, leads: string[]): People | null {
  const known = people[c.sub];
  const lead = c.verified && leads.includes(c.email);
  if (known && !(lead && known.status === "pending")) return null;
  const p: Person = known ?? {
    name: displayName(people, c),
    email: c.email,
    role: "Volunteer",
    status: "pending",
    v: 0,
  };
  return {
    ...people,
    [c.sub]: lead ? { ...p, role: "Coordinator", status: "approved", v: p.v + 1 } : p,
  };
}

const refusals = {
  rejected: "Your application was declined. You can apply again with an invitation.",
  pending: "Waiting for a coordinator to approve you",
  suspended: "Your access is turned off. Ask your coordinator.",
};
/** Only approved people may change anything. */
export function admit(p: Person) {
  if (p.status !== "approved") throw new Refused(refusals[p.status]);
}
export function lead(p: Person) {
  admit(p);
  if (p.role !== "Coordinator") throw new Refused("Only coordinators can do this");
}

export type Identity = { who: string; role: Role };
export const identity = (p: Person): Identity => ({ who: whoOf(p), role: p.role });

/** Approved volunteers' names, which the engine accepts for claims and partners. */
export const crew = (people: People) =>
  Object.values(people)
    .filter((p) => p.status === "approved" && p.role === "Volunteer")
    .map((p) => p.name);

const roles: Role[] = ["Coordinator", "Volunteer", "Shelter"];
/**
 * A coordinator sets another person's status, role and shelter. `x` is the
 * request body, with the person's version `v` as last seen. Returns null when
 * the person already looks like that.
 */
export function review(people: People, by: string, sub: string, x: any, sites: string[]) {
  lead(people[by]);
  const p = people[sub];
  if (!p) throw Error("This person is no longer on the list");
  if (sub === by) throw Error("You can't change your own access");
  if (p.owner) throw new Refused("Transfer ownership before changing the owner's access");
  if (x.status === "rejected") {
    if (p.status === "rejected") return null;
    if (p.status !== "pending" || p.v !== x.v) throw Error("This changed. Refresh and try again.");
    return { ...people, [sub]: { ...p, status: "rejected" as const, v: p.v + 1 } };
  }
  if (!["approved", "suspended"].includes(x.status) || !roles.includes(x.role))
    throw Error("Choose a status and a role");
  if (x.role === "Shelter" && !sites.includes(x.site)) throw Error("Choose a shelter");
  const site = x.role === "Shelter" ? x.site : undefined;
  if (p.status === x.status && p.role === x.role && p.site === site) return null;
  if (p.v !== x.v) throw Error("This changed. Refresh and try again.");
  const next: Person = { name: p.name, email: p.email, role: x.role, status: x.status, v: p.v + 1 };
  if (site) next.site = site;
  return { ...people, [sub]: next };
}

export function transfer(people: People, by: string, sub: string): People {
  const owner = people[by], next = people[sub];
  if (!owner.owner) throw new Refused("Only the group owner can transfer ownership");
  if (typeof sub !== "string" || by === sub || next?.role !== "Coordinator" || next.status !== "approved")
    throw Error("Choose another approved coordinator");
  const { owner: _, ...previous } = owner;
  return {
    ...people,
    [by]: { ...previous, v: owner.v + 1 },
    [sub]: { ...next, owner: true, v: next.v + 1 },
  };
}

export function createVerifier(cfg: { userPoolId: string; clientId: string }) {
  const jwt = CognitoJwtVerifier.create({
    userPoolId: cfg.userPoolId,
    clientId: cfg.clientId,
    tokenUse: "id",
  });
  return {
    async verify(token: string): Promise<Claims> {
      try {
        return claimsOf(await jwt.verify(token));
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
): Promise<Claims> {
  const token = bearer(headers);
  if (!token) throw new AuthError();
  current ??= createVerifier({
    userPoolId: process.env.COGNITO_USER_POOL_ID || config.userPoolId,
    clientId: process.env.COGNITO_CLIENT_ID || config.clientId,
  });
  return current.verify(token);
}
