// Creates or updates Blanket Run's Amazon Cognito user pool with the AWS CLI:
// email is the sign-in name, anyone can sign up and confirms the email with a
// code, and the group's first coordinators are invited by email. Writes
// cognito.json (public IDs only). Safe to run again. The older admin-only pool
// is left alone.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emails } from "../auth";

export const poolName = "blanket-run-accounts",
  clientName = "blanket-run-web";

const settings = {
  AutoVerifiedAttributes: ["email"],
  Policies: {
    PasswordPolicy: {
      MinimumLength: 8,
      RequireUppercase: false,
      RequireLowercase: false,
      RequireNumbers: false,
      RequireSymbols: false,
      TemporaryPasswordValidityDays: 7,
    },
  },
  AdminCreateUserConfig: {
    AllowAdminCreateUserOnly: false,
    InviteMessageTemplate: {
      EmailSubject: "You're a Blanket Run coordinator",
      EmailMessage:
        "Sign in to Blanket Run with {username} and the temporary password {####}, then choose your own password.",
    },
  },
  VerificationMessageTemplate: {
    DefaultEmailOption: "CONFIRM_WITH_CODE",
    EmailSubject: "Your Blanket Run code",
    EmailMessage: "Your Blanket Run code is {####}.",
  },
  AccountRecoverySetting: {
    RecoveryMechanisms: [{ Name: "verified_email", Priority: 1 }],
  },
  EmailConfiguration: { EmailSendingAccount: "COGNITO_DEFAULT" },
  MfaConfiguration: "OFF",
  UserPoolTier: "LITE",
  DeletionProtection: "ACTIVE",
};

/** create-user-pool input. Username, case and schema can only be set here. */
export const poolInput = () => ({
  PoolName: poolName,
  UsernameAttributes: ["email"],
  UsernameConfiguration: { CaseSensitive: false },
  Schema: [
    { Name: "email", AttributeDataType: "String", Required: true, Mutable: true },
    { Name: "name", AttributeDataType: "String", Required: true, Mutable: true },
  ],
  ...settings,
  UserPoolTags: { project: "blanket-run" },
});

/** update-user-pool input. Cognito resets any setting left out, so send them all. */
export const poolUpdate = (UserPoolId: string) => ({ UserPoolId, ...settings });

const client = {
  ClientName: clientName,
  ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
  PreventUserExistenceErrors: "ENABLED",
  EnableTokenRevocation: true,
  AccessTokenValidity: 1,
  IdTokenValidity: 1,
  RefreshTokenValidity: 30,
  TokenValidityUnits: { AccessToken: "hours", IdToken: "hours", RefreshToken: "days" },
  ReadAttributes: ["email", "email_verified", "name"],
  WriteAttributes: ["email", "name"],
};

export const clientInput = (UserPoolId: string) => ({
  UserPoolId,
  ...client,
  GenerateSecret: false,
});

export const clientUpdate = (UserPoolId: string, ClientId: string) => ({
  UserPoolId,
  ClientId,
  ...client,
});

/** admin-create-user input that emails a coordinator a temporary password. */
export const inviteInput = (UserPoolId: string, email: string) => ({
  UserPoolId,
  Username: email,
  DesiredDeliveryMediums: ["EMAIL"],
  UserAttributes: [
    { Name: "email", Value: email },
    { Name: "email_verified", Value: "true" },
    { Name: "name", Value: email.split("@")[0] },
  ],
});

function main() {
  const preview = process.argv.includes("--local-email");
  const output = preview ? ".env.cognito-preview.json" : "cognito.json";
  const region = process.env.AUTH_REGION || "ap-south-1";
  const scratch = mkdtempSync(join(tmpdir(), "blanket-auth-"));
  const aws = (...args: string[]) =>
    execFileSync("aws", [...args, "--region", region, "--output", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  // JSON goes through a file so Windows argument quoting can't mangle it.
  const awsJson = (command: string, input: object) => {
    const file = join(scratch, "input.json");
    writeFileSync(file, JSON.stringify(input));
    return JSON.parse(aws("cognito-idp", command, "--cli-input-json", "file://" + file) || "{}");
  };
  const query = (args: string[], q: string) =>
    JSON.parse(aws("cognito-idp", ...args, "--query", q)) as string | null;
  try {
    let userPoolId = query(
      ["list-user-pools", "--max-results", "60"],
      `UserPools[?Name=='${poolName}'].Id | [0]`,
    );
    if (userPoolId && preview) {
      const pool = awsJson("describe-user-pool", { UserPoolId: userPoolId }).UserPool;
      if (pool.AdminCreateUserConfig?.AllowAdminCreateUserOnly || !pool.AutoVerifiedAttributes?.includes("email"))
        throw Error("This pool does not support self-service email signup.");
    } else if (userPoolId) awsJson("update-user-pool", poolUpdate(userPoolId));
    else userPoolId = awsJson("create-user-pool", poolInput()).UserPool.Id as string;

    let clientId = query(
      ["list-user-pool-clients", "--user-pool-id", userPoolId, "--max-results", "60"],
      `UserPoolClients[?ClientName=='${clientName}'].ClientId | [0]`,
    );
    if (clientId && preview) {
      const client = awsJson("describe-user-pool-client", { UserPoolId: userPoolId, ClientId: clientId }).UserPoolClient;
      if (client.ClientSecret || !client.ExplicitAuthFlows?.includes("ALLOW_USER_PASSWORD_AUTH"))
        throw Error("Preview requires a public browser client with password login.");
    } else if (clientId) awsJson("update-user-pool-client", clientUpdate(userPoolId, clientId));
    else clientId = awsJson("create-user-pool-client", clientInput(userPoolId)).UserPoolClient.ClientId as string;

    const leads = preview ? [] : emails(
      process.env.COORDINATORS ??
        (existsSync("coordinators.txt") ? readFileSync("coordinators.txt", "utf8") : ""),
    );
    for (const email of leads)
      try {
        awsJson("admin-create-user", inviteInput(userPoolId, email));
        console.log("Invited " + email);
      } catch (e: any) {
        if (!String(e.stderr).includes("UsernameExistsException")) throw e;
      }

    writeFileSync(
      output,
      JSON.stringify({ region, userPoolId, clientId }, null, 2) + "\n",
    );
    console.log(
      "Pool " + userPoolId + " · client " + clientId + " · " + leads.length +
        " coordinators · wrote " + output,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/auth-setup.ts")) main();
