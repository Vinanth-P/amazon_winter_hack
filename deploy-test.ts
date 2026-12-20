import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, gunzipSync, inflateRawSync } from "node:zlib";

const root = process.cwd();
const require = createRequire(import.meta.url);
const tsx = pathToFileURL(require.resolve("tsx")).href;
const shim = join(root, "scripts", "fake-aws.cjs");
const scratch = mkdtempSync(join(tmpdir(), "blanket-deploy-test-"));
const bin = join(scratch, "bin"),
  project = join(scratch, "project");
mkdirSync(bin);
mkdirSync(project);
const win = process.platform === "win32";
if (win) copyFileSync(process.execPath, join(bin, "aws.exe"));
else
  writeFileSync(
    join(bin, "aws"),
    `#!/bin/sh\nexec "${process.execPath}" "${shim}" "$@"\n`,
    {
      mode: 0o755,
    },
  );

writeFileSync(
  join(project, "cognito.json"),
  JSON.stringify({
    region: "ap-south-1",
    userPoolId: "ap-south-1_Test",
    clientId: "testclient",
  }),
);
writeFileSync(
  join(project, "coordinators.txt"),
  "lead@example.org\nsecond@example.org\n",
);
writeFileSync(
  join(project, "package.json"),
  JSON.stringify({ private: true, scripts: { build: "node build.cjs" } }),
);
writeFileSync(
  join(project, "build.cjs"),
  `const fs = require("node:fs");
fs.mkdirSync("dist/assets", { recursive: true });
fs.mkdirSync("lambda", { recursive: true });
fs.writeFileSync("dist/index.html", "<!doctype html><title>Blanket Run</title>");
fs.writeFileSync("dist/assets/app.js", "export const key = " + JSON.stringify(process.env.VITE_LOCATION_KEY));
fs.writeFileSync("lambda/index.cjs", "exports.handler = async () => ({ statusCode: 200, body: '{}' });");
fs.appendFileSync("builds.jsonl", JSON.stringify({ api: process.env.VITE_API, key: process.env.VITE_LOCATION_KEY, region: process.env.VITE_LOCATION_REGION }) + "\\n");
`,
);

const uploads: Buffer[] = [];
const server = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", () => {
    uploads.push(Buffer.concat(parts));
    res.end();
  });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const uploadUrl = "http://127.0.0.1:" + (server.address() as any).port + "/zip";

const account = "123456789012",
  email = "ops@example.org",
  name = "blanket-run";
const tableArn = `arn:aws:dynamodb:ap-south-1:${account}:table/${name}`;
const roleArn = `arn:aws:iam::${account}:role/${name}-lambda`;
const fnArn = `arn:aws:lambda:ap-south-1:${account}:function:${name}`;
const logs = `arn:aws:logs:ap-south-1:${account}:log-group:/aws/lambda/${name}`;
const topicArn = `arn:aws:sns:ap-south-1:${account}:${name}-alarms`;
const routesArn = "arn:aws:geo-routes:ap-south-1::provider/default";
const placesArn = "arn:aws:geo-places:ap-south-1::provider/default";
const mapsArn = "arn:aws:geo-maps:ap-south-1::provider/default";
const locationActions = [
  "geo-routes:CalculateRoutes",
  "geo-routes:OptimizeWaypoints",
  "geo-places:Suggest",
  "geo-places:ReverseGeocode",
  "geo-places:GetPlace",
];
const mapActions = [
  "geo-maps:GetGlyphs",
  "geo-maps:GetSprites",
  "geo-maps:GetStaticMap",
  "geo-maps:GetStyleDescriptor",
  "geo-maps:GetTile",
];
const tileActions = ["geo-maps:GetStaticMap", "geo-maps:GetTile"];
const referers = (domain: string) => [
  `https://main.${domain}/*`,
  "http://localhost:*",
  "http://127.0.0.1:*",
];
const routeSettings = {
  "GET /places/{proxy+}": { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
  "GET /route": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
  "GET /g/{group}/places/{proxy+}": { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
  "GET /g/{group}/route": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
};
const routeKeys = ["POST /{proxy+}", "PATCH /{proxy+}", "GET /{proxy+}", ...Object.keys(routeSettings)];
const variables = {
  TABLE: name,
  COGNITO_USER_POOL_ID: "ap-south-1_Test",
  COGNITO_CLIENT_ID: "testclient",
  COORDINATORS: "lead@example.org,second@example.org",
  SEED: "empty",
  LOCATION_REGION: "ap-south-1",
};
const trust = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "lambda.amazonaws.com" },
      Action: "sts:AssumeRole",
    },
  ],
};
const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "Table",
      Effect: "Allow",
      Action: [
        "dynamodb:GetItem",
        "dynamodb:BatchGetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:ConditionCheckItem",
      ],
      Resource: [tableArn],
    },
    {
      Sid: "Routes",
      Effect: "Allow",
      Action: locationActions.slice(0, 2),
      Resource: [routesArn],
    },
    {
      Sid: "Places",
      Effect: "Allow",
      Action: locationActions.slice(2),
      Resource: [placesArn],
    },
    {
      Sid: "Logs",
      Effect: "Allow",
      Action: [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents",
      ],
      Resource: [logs, logs + ":*"],
    },
  ],
};
const alarm = {
  AlarmName: name + "-errors",
  Namespace: "AWS/Lambda",
  MetricName: "Errors",
  Dimensions: [{ Name: "FunctionName", Value: name }],
  Statistic: "Sum",
  Period: 300,
  EvaluationPeriods: 1,
  Threshold: 5.0,
  ComparisonOperator: "GreaterThanOrEqualToThreshold",
  TreatMissingData: "notBreaching",
  AlarmActions: [topicArn],
};
const writes = {
  "sts get-caller-identity": {
    Account: account,
    Arn: `arn:aws:iam::${account}:user/test`,
  },
  "cognito-idp describe-user-pool": {
    UserPool: { Id: "ap-south-1_Test", Name: "blanket-run-accounts" },
  },
  "dynamodb create-table": { TableDescription: { TableName: name } },
  "dynamodb wait": null,
  "dynamodb update-time-to-live": {},
  "iam create-role": { Role: { Arn: roleArn } },
  "iam put-role-policy": null,
  "lambda create-function": { FunctionArn: fnArn },
  "lambda update-function-configuration": { FunctionArn: fnArn },
  "lambda update-function-code": { FunctionArn: fnArn },
  "lambda wait": null,
  "lambda add-permission": {},
  "apigatewayv2 update-api": {},
  "apigatewayv2 create-api": {
    ApiId: "new1",
    ApiEndpoint: "https://new1.execute-api.ap-south-1.amazonaws.com",
  },
  "apigatewayv2 create-integration": { IntegrationId: "int9" },
  "apigatewayv2 create-route": { RouteId: "r9" },
  "apigatewayv2 update-route": {},
  "apigatewayv2 create-stage": {},
  "apigatewayv2 update-stage": {},
  "amplify create-app": {
    app: { appId: "dnew", defaultDomain: "dnew.amplifyapp.com" },
  },
  "amplify create-branch": { branch: { branchName: "main" } },
  "amplify create-deployment": { jobId: "1", zipUploadUrl: uploadUrl },
  "amplify start-deployment": { jobSummary: { status: "PENDING" } },
  "amplify get-job": { job: { summary: { status: "SUCCEED" } } },
  "location create-key": { Key: "v1.public.fresh", KeyName: name + "-maps" },
  "location describe-key": { Key: "v1.public.deployed" },
  "sns create-topic": { TopicArn: topicArn },
  "sns subscribe": { SubscriptionArn: "pending confirmation" },
  "cloudwatch put-metric-alarm": null,
  "budgets create-budget": null,
};
const empty = {
  ...writes,
  "dynamodb describe-table": { error: "ResourceNotFoundException" },
  "iam get-role": { error: "NoSuchEntity" },
  "lambda get-function": { error: "ResourceNotFoundException" },
  "apigatewayv2 get-apis": { Items: [] },
  "amplify list-apps": { apps: [] },
  "location list-keys": { Entries: [] },
  "sns list-topics": { Topics: [] },
  "cloudwatch describe-alarms": { MetricAlarms: [], CompositeAlarms: [] },
  "budgets describe-budgets": { Budgets: [] },
};
const fnConfig = {
  FunctionName: name,
  FunctionArn: fnArn,
  Runtime: "nodejs22.x",
  Handler: "index.handler",
  Role: roleArn,
  MemorySize: 512,
  Timeout: 10,
  Architectures: ["arm64"],
  Environment: { Variables: variables },
};
const deployed = {
  ...writes,
  "dynamodb describe-table": {
    Table: {
      TableName: name,
      KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }],
      BillingModeSummary: { BillingMode: "PAY_PER_REQUEST" },
    },
  },
  "dynamodb describe-time-to-live": {
    TimeToLiveDescription: {
      TimeToLiveStatus: "ENABLED",
      AttributeName: "expiresAt",
    },
  },
  "iam get-role": {
    Role: {
      RoleName: name + "-lambda",
      Arn: roleArn,
      AssumeRolePolicyDocument: trust,
    },
  },
  "iam get-role-policy": {
    RoleName: name + "-lambda",
    PolicyName: name,
    PolicyDocument: policy,
  },
  "lambda get-function": { Configuration: fnConfig },
  "apigatewayv2 get-apis": {
    Items: [
      {
        ApiId: "abc1",
        Name: name,
        ProtocolType: "HTTP",
        ApiEndpoint: "https://abc1.execute-api.ap-south-1.amazonaws.com",
        CorsConfiguration: {
          AllowOrigins: ["https://blanketrun-india.amplify.app", "https://main.d1abc.amplifyapp.com"],
          AllowHeaders: ["authorization", "content-type"],
          AllowMethods: ["GET", "PATCH", "POST"],
          MaxAge: 300,
        },
      },
    ],
  },
  "apigatewayv2 get-integrations": {
    Items: [
      {
        IntegrationId: "int1",
        IntegrationType: "AWS_PROXY",
        IntegrationUri: fnArn,
        PayloadFormatVersion: "1.0",
      },
    ],
  },
  "apigatewayv2 get-routes": {
    Items: routeKeys.map((RouteKey, i) => ({
      RouteId: "r" + i,
      RouteKey,
      Target: "integrations/int1",
    })),
  },
  "apigatewayv2 get-stage": {
    StageName: "$default",
    AutoDeploy: true,
    DefaultRouteSettings: {
      DetailedMetricsEnabled: false,
      ThrottlingBurstLimit: 200,
      ThrottlingRateLimit: 100.0,
    },
    RouteSettings: {
      ...routeSettings,
      "GET /places/{proxy+}": {
        DetailedMetricsEnabled: false,
        ThrottlingBurstLimit: 10,
        ThrottlingRateLimit: 2.0,
      },
      "GET /route": {
        DetailedMetricsEnabled: false,
        ThrottlingBurstLimit: 10,
        ThrottlingRateLimit: 5.0,
      },
    },
  },
  "lambda get-policy": {
    Policy: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Sid: name + "-api",
          Effect: "Allow",
          Principal: { Service: "apigateway.amazonaws.com" },
          Action: "lambda:InvokeFunction",
          Resource: fnArn,
          Condition: {
            ArnLike: {
              "AWS:SourceArn": `arn:aws:execute-api:ap-south-1:${account}:abc1/*/*`,
            },
          },
        },
      ],
    }),
  },
  "amplify list-apps": {
    apps: [
      {
        appId: "d1abc",
        name,
        defaultDomain: "d1abc.amplifyapp.com",
        customRules: [
          {
            source: "/api/<*>",
            target: "https://abc1.execute-api.ap-south-1.amazonaws.com/<*>",
            status: "200",
          },
          { source: "/<*>", target: "/index.html", status: "404-200" },
        ],
      },
    ],
  },
  "amplify get-branch": {
    branch: { branchName: "main", enableBasicAuth: false },
  },
  "location list-keys": {
    Entries: [
      {
        KeyName: name + "-maps",
        Restrictions: {
          AllowActions: mapActions,
          AllowResources: [mapsArn],
          AllowReferers: [...referers("d1abc.amplifyapp.com"), "https://blanketrun-india.amplify.app/*"],
        },
      },
    ],
  },
  "sns list-topics": { Topics: [{ TopicArn: topicArn }] },
  "sns list-subscriptions-by-topic": {
    Subscriptions: [
      {
        Protocol: "email",
        Endpoint: email,
        SubscriptionArn: "PendingConfirmation",
        TopicArn: topicArn,
      },
    ],
  },
  "cloudwatch describe-alarms": { MetricAlarms: [alarm], CompositeAlarms: [] },
  "budgets describe-budgets": {
    Budgets: [
      {
        BudgetName: name,
        BudgetType: "COST",
        TimeUnit: "MONTHLY",
        BudgetLimit: { Amount: "10.0", Unit: "USD" },
      },
    ],
  },
};

const pathKey =
  Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
type Call = { args: string[]; input?: any; file?: string };
const op = (c: Call) => c.args[0] + " " + c.args[1];
const reads = /^\S+ (get-|describe-|list-|wait$)/;
let runs = 0;
async function deploy(
  answers: object,
  args: string[],
  extra: Record<string, string> = {},
) {
  const dir = join(scratch, "aws" + ++runs);
  mkdirSync(dir);
  writeFileSync(join(dir, "answers.json"), JSON.stringify(answers));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    [pathKey]: bin + delimiter + process.env[pathKey],
    FAKE_AWS: dir,
    ALARM_EMAIL: email,
    AWS_ACCESS_KEY_ID: "fake",
    AWS_SECRET_ACCESS_KEY: "fake",
    AWS_CONFIG_FILE: join(scratch, "none"),
    AWS_SHARED_CREDENTIALS_FILE: join(scratch, "none"),
    AWS_EC2_METADATA_DISABLED: "true",
    NODE_OPTIONS: win ? `--require "${shim.replaceAll("\\", "/")}"` : "",
    ...extra,
  };
  for (const k of [
    "AWS_PROFILE",
    "AWS_SESSION_TOKEN",
    "DEPLOY_REGION",
    "TABLE",
  ])
    delete env[k];
  const child = spawn(
    process.execPath,
    ["--import", tsx, join(root, "scripts", "deploy.ts"), ...args],
    {
      cwd: project,
      env,
    },
  );
  let out = "",
    err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const code = await new Promise((r) => child.on("close", r));
  const log = join(dir, "calls.jsonl");
  const calls: Call[] = existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
  const lines = out
    .split(/\r?\n/)
    .filter((l) => /^(create|update|unchanged|skipped) /.test(l));
  const plan = lines.map((l) => l.split(/\s+/).slice(0, 2).join(" "));
  for (const c of calls)
    assert.equal(c.args[c.args.indexOf("--region") + 1], "ap-south-1", op(c));
  return {
    code,
    out,
    err,
    calls,
    lines,
    plan,
    writes: calls.map(op).filter((o) => !reads.test(o)),
  };
}
const ok = (r: Awaited<ReturnType<typeof deploy>>) =>
  assert.equal(r.code, 0, r.out + r.err);
const input = (r: Awaited<ReturnType<typeof deploy>>, o: string) =>
  r.calls.find((c) => op(c) === o)!.input;
const state = () =>
  JSON.parse(readFileSync(join(project, ".deploy.json"), "utf8"))[name];
function unzip(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const files: Record<string, Buffer> = {};
  for (
    let i = 0, at = buf.readUInt32LE(end + 16);
    i < buf.readUInt16LE(end + 10);
    i++
  ) {
    const size = buf.readUInt32LE(at + 20),
      length = buf.readUInt16LE(at + 28),
      local = buf.readUInt32LE(at + 42),
      start =
        local +
        30 +
        buf.readUInt16LE(local + 26) +
        buf.readUInt16LE(local + 28);
    const data = inflateRawSync(buf.subarray(start, start + size));
    assert.equal(crc32(data), buf.readUInt32LE(at + 16));
    files[buf.toString("utf8", at + 46, at + 46 + length)] = data;
    at += 46 + length + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

const creates = [
  "table",
  "role",
  "function",
  "api",
  "app",
  "key",
  "topic",
  "alarm",
];
const allowedReads = [
  "sts get-caller-identity",
  "cognito-idp describe-user-pool",
  "dynamodb describe-table",
  "iam get-role",
  "lambda get-function",
  "apigatewayv2 get-apis",
  "amplify list-apps",
  "location list-keys",
  "sns list-topics",
  "cloudwatch describe-alarms",
  "budgets describe-budgets",
];

let r = await deploy(empty, ["--plan"]);
ok(r);
assert.deepEqual(r.plan, [
  ...creates.map((k) => "create " + k),
  "skipped budget",
]);
assert.match(r.lines.at(-1)!, /needs --budget/);
assert.deepEqual(r.writes, []);
assert(
  r.calls.every((c) => allowedReads.includes(op(c))),
  r.calls.map(op).join("\n"),
);
assert(!existsSync(join(project, ".deploy.json")));
console.log(
  "PASS --plan on an empty account plans " +
    creates.length +
    " creates, skips the budget and only reads",
);

r = await deploy(empty, ["--plan", "--budget"]);
ok(r);
assert.deepEqual(
  r.plan,
  [...creates, "budget"].map((k) => "create " + k),
);
assert(r.calls.every((c) => allowedReads.includes(op(c))));
console.log("PASS --plan --budget adds one budget create");

r = await deploy(deployed, []);
ok(r);
assert.deepEqual(r.plan, [
  ...creates.map((k) => "unchanged " + k),
  "skipped budget",
]);
assert.deepEqual(r.writes, []);
r = await deploy(deployed, ["--budget"]);
ok(r);
assert.deepEqual(
  r.plan,
  [...creates, "budget"].map((k) => "unchanged " + k),
);
console.log(
  "PASS a deployed account plans no change, with or without --budget",
);

r = await deploy(empty, ["--yes"], { ALARM_EMAIL: "" });
assert.notEqual(r.code, 0);
assert.deepEqual(r.calls, []);
console.log("PASS --yes without ALARM_EMAIL stops before any AWS call");

r = await deploy(empty, ["--yes", "--lock"]);
ok(r);
assert.deepEqual(r.writes, [
  "dynamodb create-table",
  "dynamodb update-time-to-live",
  "iam create-role",
  "iam put-role-policy",
  "lambda create-function",
  "apigatewayv2 create-api",
  "apigatewayv2 create-integration",
  ...routeKeys.map(() => "apigatewayv2 create-route"),
  "apigatewayv2 create-stage",
  "lambda add-permission",
  "amplify create-app",
  "amplify create-branch",
  "apigatewayv2 update-api",
  "location create-key",
  "amplify create-deployment",
  "amplify start-deployment",
  "sns create-topic",
  "sns subscribe",
  "cloudwatch put-metric-alarm",
]);
assert.deepEqual(r.plan, [
  ...creates.map((k) => "create " + k),
  "skipped budget",
]);
console.log(
  "PASS --yes on an empty account creates table, role, function, api, app, key, topic and alarm in order",
);

const doc = JSON.parse(input(r, "iam put-role-policy").PolicyDocument);
assert.deepEqual(
  doc.Statement.filter((s: any) => s.Action.includes("dynamodb:BatchGetItem")).map((s: any) => s.Resource),
  [[tableArn]],
  "Street reports require batch reads only on the app table",
);
const scope: Record<string, string[]> = {
  dynamodb: [tableArn],
  "geo-routes": [routesArn],
  "geo-places": [placesArn],
  logs: [logs, logs + ":*"],
};
for (const s of doc.Statement) {
  assert.equal(s.Effect, "Allow");
  for (const a of [s.Action].flat())
    for (const res of [s.Resource].flat())
      assert(scope[a.split(":")[0]]?.includes(res), a + " on " + res);
}
assert.deepEqual(
  doc.Statement.flatMap((s: any) => s.Action)
    .filter((a: string) => a.startsWith("geo"))
    .sort(),
  [...locationActions].sort(),
);
assert.deepEqual(
  new Set(doc.Statement.flatMap((s: any) => s.Resource)),
  new Set([tableArn, routesArn, placesArn, logs, logs + ":*"]),
);
assert.deepEqual(
  JSON.parse(input(r, "iam create-role").AssumeRolePolicyDocument),
  trust,
);
console.log(
  "PASS the role policy names only the table, the five Location reads and its own log group",
);

const fn = input(r, "lambda create-function");
assert.deepEqual(
  { ...fn, Environment: fn.Environment.Variables },
  {
    FunctionName: name,
    Runtime: "nodejs22.x",
    Handler: "index.handler",
    Role: roleArn,
    MemorySize: 512,
    Timeout: 10,
    Architectures: ["arm64"],
    Environment: variables,
  },
);
const lambdaZip = r.calls.find(
  (c) => op(c) === "lambda create-function",
)!.file!;
assert.deepEqual(Object.keys(unzip(readFileSync(lambdaZip))), ["index.cjs"]);
assert.deepEqual(
  unzip(readFileSync(lambdaZip))["index.cjs"],
  readFileSync(join(project, "lambda", "index.cjs")),
);
console.log(
  "PASS the function runs index.cjs on nodejs22.x arm64 with 512 MB, 10 s and no reserved concurrency",
);

assert.deepEqual(input(r, "apigatewayv2 create-integration"), {
  ApiId: "new1",
  IntegrationType: "AWS_PROXY",
  IntegrationUri: fnArn,
  PayloadFormatVersion: "1.0",
});
assert.deepEqual(
  r.calls
    .filter((c) => op(c) === "apigatewayv2 create-route")
    .map((c) => c.input),
  routeKeys.map((RouteKey) => ({
    ApiId: "new1",
    RouteKey,
    Target: "integrations/int9",
  })),
);
assert.deepEqual(input(r, "apigatewayv2 create-stage"), {
  ApiId: "new1",
  StageName: "$default",
  AutoDeploy: true,
  DefaultRouteSettings: { ThrottlingRateLimit: 100, ThrottlingBurstLimit: 200 },
  RouteSettings: routeSettings,
});
assert.deepEqual(input(r, "lambda add-permission"), {
  FunctionName: name,
  StatementId: name + "-api",
  Action: "lambda:InvokeFunction",
  Principal: "apigateway.amazonaws.com",
  SourceArn: `arn:aws:execute-api:ap-south-1:${account}:new1/*/*`,
});
console.log(
  "PASS GET, PATCH and POST reach one integration with route throttles and no catch-all OPTIONS",
);

assert.deepEqual(input(r, "amplify create-app").customRules, [
  {
    source: "/api/<*>",
    target: "https://new1.execute-api.ap-south-1.amazonaws.com/<*>",
    status: "200",
  },
  { source: "/<*>", target: "/index.html", status: "404-200" },
]);
const branch = input(r, "amplify create-branch");
const saved = state();
assert.equal(branch.enableBasicAuth, true);
assert.equal(
  Buffer.from(branch.basicAuthCredentials, "base64").toString(),
  "blanket:" + saved.password,
);
assert(!r.out.includes(saved.password) && !r.err.includes(saved.password));
console.log(
  "PASS /api/<*> rewrites to the API, other paths fall back to index.html and --lock keeps its password in .deploy.json only",
);

assert.deepEqual(input(r, "location create-key"), {
  KeyName: name + "-maps",
  NoExpiry: true,
  Restrictions: {
    AllowActions: mapActions,
    AllowResources: [mapsArn],
    AllowReferers: referers("dnew.amplifyapp.com"),
  },
});
const builds = readFileSync(join(project, "builds.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
assert.deepEqual(input(r, "apigatewayv2 update-api"), {
  ApiId: "new1",
  CorsConfiguration: {
    AllowOrigins: ["https://main.dnew.amplifyapp.com"],
    AllowHeaders: ["authorization", "content-type"],
    AllowMethods: ["GET", "PATCH", "POST"],
    MaxAge: 300,
  },
});
assert.deepEqual(builds.at(-1), {
  api: "https://new1.execute-api.ap-south-1.amazonaws.com",
  key: "v1.public.fresh",
  region: "ap-south-1",
});
assert.equal(uploads.length, 1);
const site = unzip(uploads[0]);
assert.deepEqual(Object.keys(site), ["assets/app.js", "index.html"]);
assert.equal(
  site["assets/app.js"].toString(),
  'export const key = "v1.public.fresh"',
);
assert.deepEqual(
  site["index.html"],
  readFileSync(join(project, "dist", "index.html")),
);
console.log(
  "PASS the map key allows five map reads from the Amplify domain, localhost and 127.0.0.1, and the uploaded site was built with it",
);

assert.deepEqual(input(r, "cloudwatch put-metric-alarm"), {
  ...alarm,
  Threshold: 5,
});
assert.deepEqual(input(r, "sns subscribe"), {
  TopicArn: topicArn,
  Protocol: "email",
  Endpoint: email,
});
assert.equal(saved.key, "v1.public.fresh");
assert.equal(saved.site, "https://main.dnew.amplifyapp.com");
assert.equal(saved.api, "https://new1.execute-api.ap-south-1.amazonaws.com");
assert(!readFileSync(join(project, ".deploy.json"), "utf8").includes(email));
console.log(
  "PASS the alarm emails ALARM_EMAIL at 5 errors in 5 minutes, and .deploy.json keeps ids and the key but not the email",
);

rmSync(join(project, ".deploy.json"));
r = await deploy(deployed, ["--yes"]);
ok(r);
assert.deepEqual(r.writes, [
  "lambda update-function-code",
  "amplify create-deployment",
  "amplify start-deployment",
]);
assert.deepEqual(input(r, "lambda update-function-code"), {
  FunctionName: name,
  Architectures: ["arm64"],
});
const code = r.calls.find((c) => op(c) === "lambda update-function-code")!;
assert.deepEqual(Object.keys(unzip(readFileSync(code.file!))), ["index.cjs"]);
assert.equal(state().key, "v1.public.deployed");
assert.equal(uploads.length, 2);
console.log(
  "PASS --yes on a deployed account only uploads the Lambda code and the site",
);

r = await deploy(
  {
    ...deployed,
    "lambda get-function": { Configuration: { ...fnConfig, MemorySize: 256 } },
    "apigatewayv2 get-routes": {
      Items: [
        { RouteId: "r0", RouteKey: "ANY /{proxy+}", Target: "integrations/int1" },
      ],
    },
    "apigatewayv2 get-stage": {
      StageName: "$default",
      AutoDeploy: true,
      DefaultRouteSettings: {
        ThrottlingBurstLimit: 50,
        ThrottlingRateLimit: 20,
      },
    },
    "budgets describe-budgets": { Budgets: [] },
  },
  ["--yes", "--budget"],
);
ok(r);
assert.deepEqual(r.plan, [
  "unchanged table",
  "unchanged role",
  "update function",
  "update api",
  "unchanged app",
  "unchanged key",
  "unchanged topic",
  "unchanged alarm",
  "create budget",
]);
assert.match(r.lines[2], /\(MemorySize\)/);
assert.match(r.lines[3], /\(routes, stage\)/);
assert.deepEqual(r.writes, [
  "lambda update-function-configuration",
  "lambda update-function-code",
  ...routeKeys.map(k => k === "GET /{proxy+}" ? "apigatewayv2 update-route" : "apigatewayv2 create-route"),
  "apigatewayv2 update-stage",
  "amplify create-deployment",
  "amplify start-deployment",
  "budgets create-budget",
]);
assert.equal(input(r, "lambda update-function-configuration").MemorySize, 512);
assert.deepEqual(
  r.calls
    .filter((c) => op(c) === "apigatewayv2 create-route")
    .map((c) => c.input.RouteKey),
  routeKeys.filter(k => k !== "GET /{proxy+}"),
);
assert.deepEqual(input(r, "apigatewayv2 update-route"), {
  ApiId: "abc1", RouteId: "r0", RouteKey: "GET /{proxy+}", Target: "integrations/int1",
});
assert.deepEqual(
  input(r, "apigatewayv2 update-stage").RouteSettings,
  routeSettings,
);
const plan = input(r, "budgets create-budget");
assert.deepEqual(plan.Budget, {
  BudgetName: name,
  BudgetType: "COST",
  TimeUnit: "MONTHLY",
  BudgetLimit: { Amount: "10", Unit: "USD" },
});
assert.deepEqual(
  plan.NotificationsWithSubscribers.map((n: any) => [
    n.Notification.NotificationType,
    n.Notification.Threshold,
    n.Subscribers[0].Address,
  ]),
  [
    ["ACTUAL", 80, email],
    ["FORECASTED", 100, email],
  ],
);
console.log(
  "PASS a second run fixes only what drifted, and --budget adds a $10 budget that emails at 80% actual and 100% forecast",
);

const stage = deployed["apigatewayv2 get-stage"];
r = await deploy(
  {
    ...deployed,
    "apigatewayv2 get-stage": {
      ...stage,
      RouteSettings: {
        ...stage.RouteSettings,
        "GET /places/{proxy+}": {
          ThrottlingBurstLimit: 10,
          ThrottlingRateLimit: 20,
        },
      },
    },
  },
  [],
);
ok(r);
assert.match(r.lines[3], /^update\s+api\s+\S+ \(stage\)$/);
console.log("PASS a places throttle that drifted to 20/s plans a stage update");

const rejected = { error: "ValidationException" };
rmSync(join(project, ".deploy.json"));
r = await deploy(
  {
    ...empty,
    "location create-key": [{ error: "AccessDeniedException" }, writes["location create-key"]],
  },
  ["--yes"],
);
ok(r);
const keyCalls = r.calls.filter((c) => op(c) === "location create-key");
assert.deepEqual(
  keyCalls.map((c) => c.input.Restrictions.AllowActions),
  [mapActions, tileActions],
);
assert.deepEqual(
  keyCalls[1].input.Restrictions.AllowReferers,
  referers("dnew.amplifyapp.com"),
);
assert.equal(state().key, "v1.public.fresh");
const tilesKey = (AllowReferers: string[]) => ({
  "location list-keys": {
    Entries: [
      {
        KeyName: name + "-maps",
        Restrictions: {
          AllowActions: tileActions,
          AllowResources: [mapsArn],
          AllowReferers,
        },
      },
    ],
  },
});
r = await deploy(
  { ...deployed, ...tilesKey(referers("d1abc.amplifyapp.com")) },
  [],
);
ok(r);
assert.deepEqual(
  r.plan.slice(0, 8),
  creates.map((k) => "unchanged " + k),
);
rmSync(join(project, ".deploy.json"));
r = await deploy(
  {
    ...deployed,
    ...tilesKey(["https://main.d1abc.amplifyapp.com/*", "http://localhost:*"]),
    "location update-key": [rejected, {}],
  },
  ["--yes"],
);
ok(r);
assert.match(r.lines[5], /^update\s+key\s+\S+ \(restrictions\)/);
assert.deepEqual(
  r.calls
    .filter((c) => op(c) === "location update-key")
    .map((c) => c.input.Restrictions.AllowActions),
  [mapActions, tileActions],
);
console.log(
  "PASS when AWS rejects the five map actions, create-key and update-key retry with GetTile and GetStaticMap, and a tiles-only key stays unchanged",
);

const oldPool = {
  "cognito-idp describe-user-pool": {
    UserPool: { Id: "ap-south-1_Test", Name: "blanket-run-users" },
  },
};
r = await deploy({ ...empty, ...oldPool }, ["--yes"]);
assert.notEqual(r.code, 0);
assert.deepEqual(r.writes, []);
assert.match(r.out, /^warning .*blanket-run-users.*npm run auth:setup/m);
assert.match(r.err, /auth:setup/);
r = await deploy({ ...empty, ...oldPool }, ["--plan"]);
ok(r);
assert.match(r.out, /^warning .*blanket-run-accounts/m);
assert.deepEqual(r.plan, [
  ...creates.map((k) => "create " + k),
  "skipped budget",
]);
console.log(
  "PASS --yes stops before any write while cognito.json names a pool other than blanket-run-accounts, and --plan only warns",
);

server.close();
rmSync(scratch, { recursive: true, force: true });

assert.equal(
  spawnSync("npm", ["run", "bundle"], { shell: true, stdio: "ignore" }).status,
  0,
);
process.env.AWS_SAM_LOCAL = "true";
process.env.TABLE = "Deploy" + Date.now();
const bundle = require(join(root, "lambda", "index.cjs"));
await bundle.init();
const res = await bundle.handler({
  version: "1.0",
  resource: "/{proxy+}",
  path: "/board",
  httpMethod: "GET",
  headers: {
    Host: "abc1.execute-api.ap-south-1.amazonaws.com",
    "Accept-Encoding": "gzip, deflate, br",
  },
  multiValueHeaders: { "Accept-Encoding": ["gzip, deflate, br"] },
  queryStringParameters: null,
  multiValueQueryStringParameters: null,
  pathParameters: { proxy: "board" },
  stageVariables: null,
  requestContext: {
    httpMethod: "GET",
    path: "/board",
    resourcePath: "/{proxy+}",
    stage: "$default",
  },
  body: null,
  isBase64Encoded: false,
});
assert.equal(res.statusCode, 200);
assert.equal(res.isBase64Encoded, true);
assert.equal(res.headers["Content-Encoding"], "gzip");
const board = JSON.parse(
  gunzipSync(Buffer.from(res.body, "base64")).toString(),
);
assert.equal(typeof board.rev, "number");
assert(Array.isArray(board.bundles));
console.log(
  "PASS the bundled handler answers a v1 GET /board with base64 gzip that decodes to the board",
);
