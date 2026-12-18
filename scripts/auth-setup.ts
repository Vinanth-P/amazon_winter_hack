// Creates or repairs Blanket Run's Amazon Cognito sign-in with the AWS CLI:
// one user pool, a public web client, three groups, one demo account per app
// identity, and cognito.json (public IDs only). Safe to run again: it finds
// what exists and restores any demo account whose password was changed.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accounts, demoPassword } from "../model";

const region = process.env.AUTH_REGION || "ap-south-1";
const poolName = "blanket-run",
  clientName = "blanket-run-web";
const password = process.env.DEMO_PASSWORD || demoPassword;
const scratch = mkdtempSync(join(tmpdir(), "blanket-auth-"));

function aws(...args: string[]) {
  return execFileSync("aws", [...args, "--region", region, "--output", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}
// JSON goes through a file so Windows argument quoting can't mangle it.
function awsJson(command: string[], input: object) {
  const file = join(scratch, "input.json");
  writeFileSync(file, JSON.stringify(input));
  return JSON.parse(aws(...command, "--cli-input-json", "file://" + file));
}
const query = (args: string[], q: string) =>
  JSON.parse(aws(...args, "--query", q)) as string | null;

try {
  let userPoolId = query(
    ["cognito-idp", "list-user-pools", "--max-results", "60"],
    `UserPools[?Name=='${poolName}'].Id | [0]`,
  );
  if (!userPoolId) {
    console.log("Creating user pool " + poolName + " in " + region + "…");
    userPoolId = awsJson(["cognito-idp", "create-user-pool"], {
      PoolName: poolName,
      UserPoolTier: "LITE",
      // Accounts come from this script, never from public sign-up.
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      UsernameConfiguration: { CaseSensitive: false },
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
      MfaConfiguration: "OFF",
      AccountRecoverySetting: {
        RecoveryMechanisms: [{ Name: "admin_only", Priority: 1 }],
      },
      DeletionProtection: "INACTIVE",
      UserPoolTags: { project: "blanket-run" },
    }).UserPool.Id as string;
  }

  let clientId = query(
    ["cognito-idp", "list-user-pool-clients", "--user-pool-id", userPoolId, "--max-results", "60"],
    `UserPoolClients[?ClientName=='${clientName}'].ClientId | [0]`,
  );
  if (!clientId)
    clientId = awsJson(["cognito-idp", "create-user-pool-client"], {
      UserPoolId: userPoolId,
      ClientName: clientName,
      GenerateSecret: false,
      ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
      PreventUserExistenceErrors: "ENABLED",
      EnableTokenRevocation: true,
      AccessTokenValidity: 1,
      IdTokenValidity: 1,
      RefreshTokenValidity: 1,
      TokenValidityUnits: { AccessToken: "hours", IdToken: "hours", RefreshToken: "days" },
    }).UserPoolClient.ClientId as string;

  const roles = {
    Coordinator: "Adds donations and collection points",
    Volunteer: "Claims, collects and delivers bundles",
    Shelter: "Posts needs and confirms receipts",
  };
  for (const [group, description] of Object.entries(roles))
    try {
      aws("cognito-idp", "create-group", "--user-pool-id", userPoolId,
        "--group-name", group, "--description", description);
    } catch (e: any) {
      if (!String(e.stderr).includes("GroupExistsException")) throw e;
    }

  for (const a of accounts) {
    const user = ["--user-pool-id", userPoolId, "--username", a.username];
    try {
      aws("cognito-idp", "admin-create-user", ...user, "--message-action", "SUPPRESS");
    } catch (e: any) {
      if (!String(e.stderr).includes("UsernameExistsException")) throw e;
    }
    aws("cognito-idp", "admin-enable-user", ...user);
    aws("cognito-idp", "admin-set-user-password", ...user, "--password", password, "--permanent");
    aws("cognito-idp", "admin-add-user-to-group", ...user, "--group-name", a.role);
    process.stdout.write(".");
  }

  writeFileSync(
    "cognito.json",
    JSON.stringify({ region, userPoolId, clientId }, null, 2) + "\n",
  );
  console.log(
    "\n" + accounts.length + " demo accounts ready · pool " + userPoolId +
      " · client " + clientId + " · wrote cognito.json",
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
