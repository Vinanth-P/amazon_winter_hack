import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { poolName } from "./auth-setup";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const at = args.indexOf("--name");
const name = at < 0 ? "blanket-run" : (args[at + 1] ?? "");
const region = process.env.DEPLOY_REGION || "ap-south-1";
const email = process.env.ALARM_EMAIL || "";
const yes = flag("--yes");
const flags = ["--plan", "--yes", "--lock", "--unlock", "--budget", "--name"];
if (
  args.some((a, i) => !flags.includes(a) && i !== at + 1) ||
  !/^[a-z][a-z0-9-]{1,40}$/.test(name) ||
  !/^[a-z]{2}(-[a-z]+)+-\d$/.test(region) ||
  (yes && flag("--plan")) ||
  (flag("--lock") && flag("--unlock"))
) {
  console.error(
    "Usage: npm run deploy -- [--plan | --yes] [--name blanket-run] [--lock | --unlock] [--budget]",
  );
  process.exit(2);
}
if (yes && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("Set ALARM_EMAIL to the address for alarm and budget emails.");
  process.exit(2);
}

const file = ".deploy.json";
const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const state: Record<string, string> = (all[name] ??= {});
const save = () => {
  writeFileSync(file + ".tmp", JSON.stringify(all, null, 2) + "\n");
  renameSync(file + ".tmp", file);
};
const cognito = JSON.parse(readFileSync("cognito.json", "utf8"));
const coordinators = existsSync("coordinators.txt")
  ? readFileSync("coordinators.txt", "utf8")
      .split(/[\s,]+/)
      .filter(Boolean)
  : [];
const env: Record<string, string> = {
  TABLE: name,
  COGNITO_USER_POOL_ID: cognito.userPoolId,
  COGNITO_CLIENT_ID: cognito.clientId,
  ...(coordinators.length ? { COORDINATORS: coordinators.join(",") } : {}),
  SEED: "empty",
  LOCATION_REGION: region,
};

const scratch = mkdtempSync(join(tmpdir(), "blanket-deploy-"));
let inputs = 0;
function aws(command: string, input?: object, ...rest: string[]) {
  const json = join(scratch, ++inputs + ".json");
  if (input) writeFileSync(json, JSON.stringify(input));
  const out = execFileSync(
    "aws",
    [
      ...command.split(" "),
      ...(input ? ["--cli-input-json", "file://" + json] : []),
      ...rest,
      ...["--region", region, "--output", "json"],
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 },
  );
  return out.trim() ? JSON.parse(out) : {};
}
function look(command: string, input?: object) {
  try {
    return aws(command, input);
  } catch (e: any) {
    if (/\((ResourceNotFound|NoSuchEntity|NotFound)/.test(String(e.stderr)))
      return undefined;
    throw e;
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const canon = (v: any): string =>
  Array.isArray(v)
    ? "[" + v.map(canon).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);
const same = (a: unknown, b: unknown) => canon(a) === canon(b);

type Fix = [string, () => unknown] | false | undefined;
async function apply(kind: string, id: string, fresh: boolean, list: Fix[]) {
  const fixes = list.filter((f) => !!f);
  const act = fresh ? "create" : fixes.length ? "update" : "unchanged";
  const why = act === "update" ? ` (${fixes.map((f) => f[0]).join(", ")})` : "";
  console.log(act.padEnd(10) + kind.padEnd(9) + id + why);
  if (!yes) return;
  for (const [, run] of fixes) await run();
  save();
}

function build(key = "", endpoint = "") {
  const { VITE_COGNITO_ENDPOINT, ...rest } = process.env;
  // Amplify Basic auth and Cognito both need Authorization. Send app requests
  // to the verified gateway origin so the browser keeps the two logins separate.
  const vite = { VITE_API: endpoint || "/api", VITE_LOCATION_REGION: region };
  const r = spawnSync("npm", ["run", "build"], {
    shell: true,
    stdio: ["ignore", 2, 2],
    env: { ...rest, ...vite, VITE_LOCATION_KEY: key },
  });
  if (r.status !== 0) throw Error("npm run build failed");
  return key;
}

function zip(files: [string, Buffer][]) {
  const parts: Buffer[] = [],
    dir: Buffer[] = [];
  let offset = 0;
  for (const [path, data] of files) {
    const body = deflateRawSync(data),
      title = Buffer.from(path),
      head = Buffer.alloc(30),
      entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(0x314, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(0x81a40000, 38);
    entry.writeUInt32LE(offset, 42);
    parts.push(head, title, body);
    dir.push(entry, title);
    offset += 30 + title.length + body.length;
  }
  const central = Buffer.concat(dir),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

let account = "";
const arn = (service: string, rest: string) =>
  `arn:aws:${service}:${region}:${account}:${rest}`;
const provider = (service: string) =>
  `arn:aws:${service}:${region}::provider/default`;

async function table() {
  const TableName = name,
    KeySchema = [{ AttributeName: "pk", KeyType: "HASH" }];
  const t = look("dynamodb describe-table", { TableName })?.Table;
  if (t && !same(t.KeySchema, KeySchema))
    throw Error("Table " + name + " exists with another key schema");
  const ttl =
    t &&
    aws("dynamodb describe-time-to-live", { TableName }).TimeToLiveDescription;
  await apply("table", name, !t, [
    !t && [
      "table",
      () => {
        aws("dynamodb create-table", {
          TableName,
          AttributeDefinitions: [{ AttributeName: "pk", AttributeType: "S" }],
          KeySchema,
          BillingMode: "PAY_PER_REQUEST",
        });
        aws("dynamodb wait table-exists", { TableName });
      },
    ],
    !!t &&
      t.BillingModeSummary?.BillingMode !== "PAY_PER_REQUEST" && [
        "billing",
        () =>
          aws("dynamodb update-table", {
            TableName,
            BillingMode: "PAY_PER_REQUEST",
          }),
      ],
    (!["ENABLED", "ENABLING"].includes(ttl?.TimeToLiveStatus) ||
      ttl.AttributeName !== "expiresAt") && [
      "ttl",
      () =>
        aws("dynamodb update-time-to-live", {
          TableName,
          TimeToLiveSpecification: {
            Enabled: true,
            AttributeName: "expiresAt",
          },
        }),
    ],
  ]);
  state.table = arn("dynamodb", "table/" + name);
}

async function role() {
  const RoleName = name + "-lambda",
    logs = arn("logs", "log-group:/aws/lambda/" + name);
  const allow = (Sid: string, Action: string[], Resource: string[]) => ({
    Sid,
    Effect: "Allow",
    Action,
    Resource,
  });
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
      allow(
        "Table",
        [
          "GetItem",
          "BatchGetItem",
          "PutItem",
          "UpdateItem",
          "DeleteItem",
          "ConditionCheckItem",
        ].map((a) => "dynamodb:" + a),
        [arn("dynamodb", "table/" + name)],
      ),
      allow(
        "Routes",
        ["geo-routes:CalculateRoutes", "geo-routes:OptimizeWaypoints"],
        [provider("geo-routes")],
      ),
      allow(
        "Places",
        [
          "geo-places:Suggest",
          "geo-places:ReverseGeocode",
          "geo-places:GetPlace",
        ],
        [provider("geo-places")],
      ),
      allow(
        "Logs",
        ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
        [logs, logs + ":*"],
      ),
    ],
  };
  const r = look("iam get-role", { RoleName })?.Role;
  const p = r && look("iam get-role-policy", { RoleName, PolicyName: name });
  await apply("role", RoleName, !r, [
    !r && [
      "role",
      () =>
        aws("iam create-role", {
          RoleName,
          AssumeRolePolicyDocument: JSON.stringify(trust),
        }),
    ],
    !!r &&
      !same(r.AssumeRolePolicyDocument, trust) && [
        "trust",
        () =>
          aws("iam update-assume-role-policy", {
            RoleName,
            PolicyDocument: JSON.stringify(trust),
          }),
      ],
    !same(p?.PolicyDocument, policy) && [
      "policy",
      () =>
        aws("iam put-role-policy", {
          RoleName,
          PolicyName: name,
          PolicyDocument: JSON.stringify(policy),
        }),
    ],
  ]);
  state.role = `arn:aws:iam::${account}:role/${RoleName}`;
}

async function assumable(run: () => unknown) {
  for (let i = 0; ; i++)
    try {
      return run();
    } catch (e: any) {
      if (i > 11 || !String(e.stderr).includes("cannot be assumed")) throw e;
      console.log("waiting for IAM to reach Lambda");
      await sleep(5000);
    }
}

async function fn() {
  const FunctionName = name;
  const want: Record<string, unknown> = {
    Runtime: "nodejs22.x",
    Handler: "index.handler",
    Role: state.role,
    MemorySize: 512,
    Timeout: 10,
  };
  const config = { FunctionName, ...want, Environment: { Variables: env } };
  const code = () => {
    const path = join(scratch, "lambda.zip");
    writeFileSync(path, zip([["index.cjs", readFileSync("lambda/index.cjs")]]));
    return ["--zip-file", "fileb://" + path];
  };
  const f = look("lambda get-function", { FunctionName })?.Configuration;
  const drift = f
    ? [
        ...Object.keys(want).filter((k) => f[k] !== want[k]),
        ...(same(f.Environment?.Variables ?? {}, env) ? [] : ["Environment"]),
        ...(same(f.Architectures, ["arm64"]) ? [] : ["Architectures"]),
      ]
    : [];
  await apply("function", name, !f, [
    !f && [
      "function",
      async () => {
        const arm = { ...config, Architectures: ["arm64"] };
        await assumable(() => aws("lambda create-function", arm, ...code()));
        aws("lambda wait function-active-v2", { FunctionName });
      },
    ],
    drift.length > 0 && [
      drift.join(", "),
      async () => {
        if (drift.every((k) => k === "Architectures")) return;
        await assumable(() =>
          aws("lambda update-function-configuration", config),
        );
        aws("lambda wait function-updated-v2", { FunctionName });
      },
    ],
  ]);
  if (yes && f) {
    const arm = { FunctionName, Architectures: ["arm64"] };
    aws("lambda update-function-code", arm, ...code());
    aws("lambda wait function-updated-v2", { FunctionName });
  }
  state.function = arn("lambda", "function:" + name);
}

const throttle = (s: any) => ({
  ThrottlingRateLimit: s?.ThrottlingRateLimit,
  ThrottlingBurstLimit: s?.ThrottlingBurstLimit,
});
const limits: Record<string, ReturnType<typeof throttle>> = {
  "GET /places/{proxy+}": { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
  "GET /route": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
  "GET /g/{group}/places/{proxy+}": { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
  "GET /g/{group}/route": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
};

async function apiGateway() {
  // Install writes first, then narrow the old ANY route to GET. This lets
  // Gateway handle OPTIONS without a Lambda invocation for each new URL.
  const keys = ["POST /{proxy+}", "PATCH /{proxy+}", "GET /{proxy+}", ...Object.keys(limits)],
    sid = name + "-api";
  const stage = {
    StageName: "$default",
    AutoDeploy: true,
    DefaultRouteSettings: {
      ThrottlingRateLimit: 100,
      ThrottlingBurstLimit: 200,
    },
    RouteSettings: limits,
  };
  const target = {
    IntegrationType: "AWS_PROXY",
    IntegrationUri: state.function,
    PayloadFormatVersion: "1.0",
  };
  const a = aws("apigatewayv2 get-apis").Items?.find(
    (x: any) => x.Name === name,
  );
  let ApiId: string = a?.ApiId,
    url: string = a?.ApiEndpoint;
  const i =
    a &&
    aws("apigatewayv2 get-integrations", { ApiId }).Items?.find(
      (x: any) => x.IntegrationUri === state.function,
    );
  let IntegrationId: string = i?.IntegrationId;
  const routes: any[] = a
    ? (aws("apigatewayv2 get-routes", { ApiId }).Items ?? [])
    : [];
  const stale = () =>
    keys.filter(
      (k) =>
        routes.find((x) => x.RouteKey === k)?.Target !==
        "integrations/" + IntegrationId,
    );
  const s =
    a && look("apigatewayv2 get-stage", { ApiId, StageName: "$default" });
  const p = a && look("lambda get-policy", { FunctionName: name });
  const old =
    p && JSON.parse(p.Policy).Statement?.find((x: any) => x.Sid === sid);
  const source = () => arn("execute-api", ApiId + "/*/*");
  await apply("api", name, !a, [
    !a && [
      "api",
      () => {
        const made = aws("apigatewayv2 create-api", {
          Name: name,
          ProtocolType: "HTTP",
        });
        ({ ApiId, ApiEndpoint: url } = made);
      },
    ],
    !i && [
      "integration",
      () => {
        const made = aws("apigatewayv2 create-integration", {
          ApiId,
          ...target,
        });
        IntegrationId = made.IntegrationId;
      },
    ],
    !!i &&
      (i.IntegrationType !== "AWS_PROXY" ||
        i.PayloadFormatVersion !== "1.0") && [
        "integration",
        () =>
          aws("apigatewayv2 update-integration", {
            ApiId,
            IntegrationId,
            ...target,
          }),
      ],
    stale().length > 0 && [
      "routes",
      () => {
        const Target = "integrations/" + IntegrationId;
        for (const RouteKey of stale()) {
          const r = routes.find((x) => x.RouteKey === RouteKey) ??
            (RouteKey === "GET /{proxy+}" && routes.find((x) =>
              x.RouteKey === "ANY /{proxy+}" && x.Target === Target));
          if (r)
            aws("apigatewayv2 update-route", {
              ApiId,
              RouteId: r.RouteId,
              RouteKey,
              Target,
            });
          else aws("apigatewayv2 create-route", { ApiId, RouteKey, Target });
        }
      },
    ],
    (!s ||
      !s.AutoDeploy ||
      !same(throttle(s.DefaultRouteSettings), stage.DefaultRouteSettings) ||
      Object.keys(limits).some(
        (k) => !same(throttle(s.RouteSettings?.[k]), limits[k]),
      )) && [
      "stage",
      () =>
        aws("apigatewayv2 " + (s ? "update-stage" : "create-stage"), {
          ApiId,
          ...stage,
        }),
    ],
    old?.Condition?.ArnLike?.["AWS:SourceArn"] !== source() && [
      "permission",
      () => {
        if (old)
          aws("lambda remove-permission", {
            FunctionName: name,
            StatementId: sid,
          });
        aws("lambda add-permission", {
          FunctionName: name,
          StatementId: sid,
          Action: "lambda:InvokeFunction",
          Principal: "apigateway.amazonaws.com",
          SourceArn: source(),
        });
      },
    ],
  ]);
  if (ApiId) Object.assign(state, { apiId: ApiId, api: url });
  return { url, cors: a?.CorsConfiguration };
}

// Preserve the Gen 3 origin only on deployments where it was already authorized.
const publicSite = "https://blanketrun-india.amplify.app";

async function app({ url: api, cors }: Awaited<ReturnType<typeof apiGateway>>) {
  const branchName = "main";
  const customRules = [
    { source: "/api/<*>", target: api + "/<*>", status: "200" },
    { source: "/<*>", target: "/index.html", status: "404-200" },
  ];
  const a = aws("amplify list-apps").apps?.find((x: any) => x.name === name);
  let appId: string = a?.appId,
    domain: string = a?.defaultDomain;
  const b = a && look("amplify get-branch", { appId, branchName })?.branch;
  const rules = a?.customRules?.map(({ source, target, status }: any) => ({
    source,
    target,
    status,
  }));
  const known = Boolean(state.password),
    lock = flag("--lock") || (known && !flag("--unlock"));
  if (lock) state.password ||= randomBytes(12).toString("base64url");
  else delete state.password;
  const auth = () =>
    lock
      ? {
          enableBasicAuth: true,
          basicAuthCredentials: Buffer.from(
            "blanket:" + state.password,
          ).toString("base64"),
        }
      : { enableBasicAuth: false };
  await apply("app", name, !a, [
    !a && [
      "app",
      () => {
        const made = aws("amplify create-app", {
          name,
          platform: "WEB",
          customRules,
        });
        ({ appId, defaultDomain: domain } = made.app);
      },
    ],
    !!a &&
      !same(rules, customRules) && [
        "rules",
        () => aws("amplify update-app", { appId, customRules }),
      ],
    !b && [
      "branch",
      () =>
        aws("amplify create-branch", {
          appId,
          branchName,
          stage: "PRODUCTION",
          ...auth(),
        }),
    ],
    !!b &&
      (Boolean(b.enableBasicAuth) !== lock || (lock && !known)) && [
        lock ? "lock" : "unlock",
        () => aws("amplify update-branch", { appId, branchName, ...auth() }),
      ],
  ]);
  if (appId) {
    const site = "https://main." + domain;
    Object.assign(state, { appId, site });
    const CorsConfiguration = {
      AllowOrigins: cors?.AllowOrigins?.includes(publicSite) ? [publicSite, site] : [site],
      AllowMethods: ["GET", "PATCH", "POST"],
      AllowHeaders: ["authorization", "content-type"],
      MaxAge: 300,
    };
    if (!same(cors, CorsConfiguration)) {
      console.log("Configure browser access from " + site);
      if (yes) aws("apigatewayv2 update-api", { ApiId: state.apiId, CorsConfiguration });
    }
  }
  return domain;
}

async function key(domain: string) {
  const KeyName = name + "-maps";
  const maps = (...a: string[]) => a.map((x) => "geo-maps:" + x).sort();
  const tiles = maps("GetTile", "GetStaticMap"),
    full = maps(
      "GetTile",
      "GetStaticMap",
      "GetStyleDescriptor",
      "GetGlyphs",
      "GetSprites",
    );
  const restrict = (AllowActions: string[]) => ({
    AllowActions,
    AllowResources: [provider("geo-maps")],
    AllowReferers: [
      "https://main." + domain + "/*",
      "http://localhost:*",
      "http://127.0.0.1:*",
      ...(k?.Restrictions?.AllowReferers?.includes(publicSite + "/*") ? [publicSite + "/*"] : []),
    ],
  });
  const write = (command: string, rest: object) => {
    try {
      return aws(command, { KeyName, Restrictions: restrict(full), ...rest });
    } catch (e: any) {
      if (!/\((ValidationException|AccessDeniedException)\)/.test(String(e.stderr))) throw e;
      console.log("retrying key with GetTile and GetStaticMap only");
      return aws(command, { KeyName, Restrictions: restrict(tiles), ...rest });
    }
  };
  const k = aws("location list-keys").Entries?.find(
    (x: any) => x.KeyName === KeyName,
  );
  const sorted = (r: any) =>
    ["AllowResources", "AllowReferers"].map((x) => [...(r?.[x] ?? [])].sort());
  const actions = [...(k?.Restrictions?.AllowActions ?? [])].sort();
  await apply("key", KeyName, !k, [
    !k && [
      "key",
      () => (state.key = write("location create-key", { NoExpiry: true }).Key),
    ],
    !!k &&
      (!same(sorted(k.Restrictions), sorted(restrict(full))) ||
        (!same(actions, full) && !same(actions, tiles))) && [
        "restrictions",
        () =>
          write("location update-key", { NoExpiry: true, ForceUpdate: true }),
      ],
  ]);
  if (yes && k) state.key = aws("location describe-key", { KeyName }).Key;
}

async function site() {
  const files = readdirSync("dist", { recursive: true })
    .map(String)
    .filter((f) => statSync(join("dist", f)).isFile())
    .sort();
  const body = zip(
    files.map((f) => [f.replaceAll("\\", "/"), readFileSync(join("dist", f))]),
  );
  const branch = { appId: state.appId, branchName: "main" };
  const { jobId, zipUploadUrl } = aws("amplify create-deployment", branch);
  const res = await fetch(zipUploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/zip" },
    body: new Uint8Array(body),
  });
  if (!res.ok) throw Error("Site upload failed with HTTP " + res.status);
  aws("amplify start-deployment", { ...branch, jobId });
  for (let i = 0; ; i++) {
    const job = aws("amplify get-job", { ...branch, jobId }).job;
    const status = job?.summary?.status;
    if (status === "SUCCEED") break;
    if (["FAILED", "CANCELLED"].includes(status) || i > 200)
      throw Error("Site deployment " + status);
    await sleep(3000);
  }
  console.log("uploaded  site     " + state.site);
}

async function topic() {
  const TopicArn = arn("sns", name + "-alarms");
  const t = aws("sns list-topics").Topics?.some(
    (x: any) => x.TopicArn === TopicArn,
  );
  const subs = t
    ? (aws("sns list-subscriptions-by-topic", { TopicArn }).Subscriptions ?? [])
    : [];
  await apply("topic", name + "-alarms", !t, [
    !t && ["topic", () => aws("sns create-topic", { Name: name + "-alarms" })],
    !!email &&
      !subs.some(
        (s: any) => s.Protocol === "email" && s.Endpoint === email,
      ) && [
        "email",
        () => {
          aws("sns subscribe", {
            TopicArn,
            Protocol: "email",
            Endpoint: email,
          });
          console.log("confirm the subscription email sent to ALARM_EMAIL");
        },
      ],
  ]);
  state.topic = TopicArn;
}

async function alarm() {
  const AlarmName = name + "-errors";
  const want: Record<string, unknown> = {
    AlarmName,
    Namespace: "AWS/Lambda",
    MetricName: "Errors",
    Dimensions: [{ Name: "FunctionName", Value: name }],
    Statistic: "Sum",
    Period: 300,
    EvaluationPeriods: 1,
    Threshold: 5,
    ComparisonOperator: "GreaterThanOrEqualToThreshold",
    TreatMissingData: "notBreaching",
    AlarmActions: [state.topic],
  };
  const a = aws("cloudwatch describe-alarms", { AlarmNames: [AlarmName] })
    .MetricAlarms?.[0];
  const drift = a ? Object.keys(want).filter((k) => !same(a[k], want[k])) : [];
  await apply("alarm", AlarmName, !a, [
    (!a || drift.length > 0) && [
      drift.join(", ") || "alarm",
      () => aws("cloudwatch put-metric-alarm", want),
    ],
  ]);
  state.alarm = AlarmName;
}

async function budget() {
  if (!flag("--budget"))
    return console.log(
      "skipped".padEnd(10) + "budget".padEnd(9) + name + " (needs --budget)",
    );
  const Budget = {
    BudgetName: name,
    BudgetType: "COST",
    TimeUnit: "MONTHLY",
    BudgetLimit: { Amount: "10", Unit: "USD" },
  };
  const notify = (NotificationType: string, Threshold: number) => ({
    Notification: {
      NotificationType,
      ComparisonOperator: "GREATER_THAN",
      Threshold,
      ThresholdType: "PERCENTAGE",
    },
    Subscribers: [{ SubscriptionType: "EMAIL", Address: email }],
  });
  const b = look("budgets describe-budgets", {
    AccountId: account,
  })?.Budgets?.find((x: any) => x.BudgetName === name);
  await apply("budget", name, !b, [
    !b && [
      "budget",
      () =>
        aws("budgets create-budget", {
          AccountId: account,
          Budget,
          NotificationsWithSubscribers: [
            notify("ACTUAL", 80),
            notify("FORECASTED", 100),
          ],
        }),
    ],
    !!b &&
      (Number(b.BudgetLimit?.Amount) !== 10 ||
        b.BudgetLimit?.Unit !== "USD" ||
        b.TimeUnit !== "MONTHLY" ||
        b.BudgetType !== "COST") && [
        "limit",
        () =>
          aws("budgets update-budget", {
            AccountId: account,
            NewBudget: Budget,
          }),
      ],
  ]);
  state.budget = name;
}

try {
  account = aws("sts get-caller-identity").Account;
  Object.assign(state, { region, account });
  console.log("account " + account + " · region " + region + " · name " + name);
  const pool = look("cognito-idp describe-user-pool", {
    UserPoolId: cognito.userPoolId,
  })?.UserPool;
  if (pool?.Name !== poolName) {
    console.log(
      `warning   cognito.json points at ${cognito.userPoolId} (${pool?.Name ?? "not found"}), not the ${poolName} pool from npm run auth:setup`,
    );
    if (yes) throw Error("Run npm run auth:setup before deploy --yes.");
  }
  const endpoint = state.api;
  const built = yes ? build(state.key, endpoint) : "";
  await table();
  await role();
  await fn();
  await key(await app(await apiGateway()));
  if (yes) {
    if (state.key !== built || endpoint !== state.api) build(state.key, state.api);
    await site();
  }
  await topic();
  await alarm();
  await budget();
  console.log(
    yes
      ? "Live at " +
          state.site +
          " · ids, map key and any password are in .deploy.json"
      : "Plan only. --yes applies it and uploads the Lambda code and the site on every run.",
  );
} catch (e: any) {
  console.error(String(e.stderr || e.message).trim());
  process.exitCode = 1;
} finally {
  if (yes && account) save();
  rmSync(scratch, { recursive: true, force: true });
}
