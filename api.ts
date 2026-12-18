import {
  DynamoDBClient,
  CreateTableCommand,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
  PutCommand,
  DeleteCommand,
} from "@aws-sdk/lib-dynamodb";
import { createHash } from "node:crypto";
import { get, seed, type Board, type Account } from "./model";
import { apply, expire, check } from "./engine";
import { authenticate, bearer } from "./auth";
const TableName = process.env.TABLE || "BlanketDelhi";
const local = !process.env.TABLE || process.env.AWS_SAM_LOCAL === "true";
const client = new DynamoDBClient(
  local
    ? {
        endpoint: process.env.DB_URL || "http://127.0.0.1:18141",
        region: "ap-south-1",
        credentials: { accessKeyId: "local", secretAccessKey: "local" },
      }
    : {},
);
const db = DynamoDBDocumentClient.from(client);
export async function init() {
  try {
    await client.send(
      new CreateTableCommand({
        TableName,
        AttributeDefinitions: [{ AttributeName: "pk", AttributeType: "S" }],
        KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }],
        BillingMode: "PAY_PER_REQUEST",
      }),
    );
    await waitUntilTableExists({ client, maxWaitTime: 30 }, { TableName });
  } catch (e: any) {
    if (e.name !== "ResourceInUseException") throw e;
  }
}
const read = async (pk: string) =>
  (
    await db.send(
      new GetCommand({ TableName, Key: { pk }, ConsistentRead: true }),
    )
  ).Item;
export async function dispatch(path: string, x: any = {}) {
  const board = path === "/board";
  if (!board)
    check(
      typeof x.op === "string" && /^[a-z0-9-]{8,64}$/i.test(x.op),
      "Missing operation ID",
    );
  const key = "op#" + x.op,
    signature = createHash("sha256")
      .update(JSON.stringify([path, x]))
      .digest("hex");
  for (let i = 0; i < 30; i++) {
    let snapshot = await read("board");
    if (!snapshot) {
      try {
        await db.send(
          new PutCommand({
            TableName,
            Item: { pk: "board", data: seed() },
            ConditionExpression: "attribute_not_exists(pk)",
          }),
        );
      } catch (e: any) {
        if (e.name !== "ConditionalCheckFailedException") throw e;
      }
      continue;
    }
    let s: Board = snapshot.data,
      rev = s.rev,
      time = Date.now();
    if (!board) {
      let old = await read(key);
      if (old) {
        check(old.signature === signature, "Operation ID already used");
        return old.result;
      }
    }
    let cleanup = expire(s, time);
    if (!cleanup && board) return s;
    if (!cleanup) {
      if (path === "/reset") {
        check(local && x.role === "Coordinator");
        s = seed();
      } else apply(s, path, x, time);
    }
    s.events = s.events.slice(0, 60);
    s.rev = rev + 1;
    const result = {
      op: x.op,
      rev: s.rev,
      event:
        path === "/reset"
          ? { title: "Demo reset", detail: "Sample data restored" }
          : path.endsWith("/team")
            ? {
                title: "Team updated",
                detail:
                  x.intent === "message" ? "Message sent" : "Check your run",
              }
            : path.startsWith("/offers") && !path.endsWith("/receive")
              ? {
                  title: "Offer updated",
                  detail: "Stock changes only on receipt",
                }
              : s.events[0],
    };
    try {
      await db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName,
                Item: { pk: "board", data: s },
                ConditionExpression: "#d.rev = :r",
                ExpressionAttributeNames: { "#d": "data" },
                ExpressionAttributeValues: { ":r": rev },
              },
            },
            {
              Put: {
                TableName,
                Item: cleanup
                  ? { pk: "expiry#" + s.rev, event: s.events[0] }
                  : { pk: key, signature, result },
                ConditionExpression: "attribute_not_exists(pk)",
              },
            },
          ],
        }),
      );
      console.log("DynamoDB transaction", s.rev, result.event.title);
      if (cleanup) continue;
      return result;
    } catch (e: any) {
      if (e.name !== "TransactionCanceledException") throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 60));
    }
  }
  throw Error("Busy. Retry shortly.");
}
function boardFor(s: Board, me?: Account) {
  if (me?.role === "Coordinator") return s;
  const { offers, ...board } = s;
  return {
    ...board,
    runs: s.runs.map(({ team, ...r }) => {
      if (
        me?.role === "Volunteer" &&
        team &&
        (me.who === r.who || me.who === team.partner)
      )
        return { ...r, team };
      return r;
    }),
  };
}
async function beacon(id: string, x?: any, me?: Account) {
  const s: Board = await dispatch("/board");
  const r = get(s.runs, id);
  const live = r.left > 0 && get(s.bundles, r.b).state === "In transit";
  const pk = "location#" + id,
    now = Math.floor(Date.now() / 1000);
  if (!x) {
    const row = live && (await read(pk));
    return row && row.expiresAt > now
      ? { data: row.data, at: row.at }
      : { data: null };
  }
  check(
    me?.role === "Volunteer" && me.who === r.who,
    "Only the carrier can share location",
  );
  if (x.data === null)
    await db.send(new DeleteCommand({ TableName, Key: { pk } }));
  else {
    check(
      live &&
        typeof x.data === "string" &&
        /^[A-Za-z0-9+/]{80,384}={0,2}$/.test(x.data),
      "Invalid location update",
    );
    await db.send(
      new PutCommand({
        TableName,
        Item: { pk, data: x.data, at: Date.now(), expiresAt: now + 75 },
      }),
    );
  }
  return { ok: true };
}
export async function handler(event: any) {
  const path = event.path,
    method = event.httpMethod;
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin":
      process.env.WEB_ORIGIN || "http://127.0.0.1:5179",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  try {
    check(
      method === "GET"
        ? path === "/board" || /^\/(offers|beacons)\/[\w-]+$/.test(path)
        : method === "PATCH"
          ? /^\/(points|requests)\/[\w-]+$/.test(path)
          : method === "POST" &&
            /^\/(reset|points|donations|requests|offers|offers\/[\w-]+\/(accept|decline|cancel|receive)|beacons\/[\w-]+|bundles\/[\w-]+\/claim|runs\/[\w-]+\/(pickup|release|arrive|leave|deliver|reroute|return|team))$/.test(
              path,
            ),
      "Invalid route",
    );
    check(!event.body || event.body.length <= 4096, "Request too large");
    let x;
    try {
      x = JSON.parse(event.body || "{}");
    } catch {
      throw Error("Invalid request");
    }
    check(x && typeof x === "object" && !Array.isArray(x), "Invalid request");
    const ok = (value: unknown) => ({
      headers,
      statusCode: 200,
      body: JSON.stringify(value),
    });
    if (path.startsWith("/beacons/")) {
      const id = path.split("/")[2];
      return ok(
        method === "GET"
          ? await beacon(id)
          : await beacon(id, x, await authenticate(event.headers)),
      );
    }
    if (method === "GET") {
      const me = bearer(event.headers)
        ? await authenticate(event.headers)
        : undefined;
      const s: Board = await dispatch("/board");
      return ok(
        path === "/board"
          ? boardFor(s, me)
          : get(s.offers ?? [], path.split("/")[2]),
      );
    }
    if (path === "/offers" || path.endsWith("/cancel")) {
      check(
        typeof x.op === "string" &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
            x.op,
          ),
        "Invalid offer code",
      );
      x.who = "Donor";
      x.role = "Donor";
    } else {
      // Identity comes from the verified Cognito token, never the body.
      const me = await authenticate(event.headers);
      x.who = me.who;
      x.role = me.role;
    }
    return ok(await dispatch(path, x));
  } catch (e: any) {
    if (e.name === "AuthError")
      return {
        headers,
        statusCode: 401,
        body: JSON.stringify({ error: e.message }),
      };
    if (e.name !== "Error") console.error(e);
    return {
      headers,
      statusCode: e.name === "Error" ? 409 : 503,
      body: JSON.stringify({
        error: e.name === "Error" ? e.message : "Dispatch unavailable",
      }),
    };
  }
}
