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
} from "@aws-sdk/lib-dynamodb";
import { seed, type Board } from "./model";
import { apply, expire, check } from "./engine";
import { authenticate } from "./auth";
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
  if (!board) check(/^[a-z0-9-]{8,64}$/i.test(x.op), "Missing operation ID");
  const key = "op#" + x.op,
    signature = JSON.stringify([path, x]);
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
export async function handler(event: any) {
  const path = event.path,
    method = event.httpMethod;
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  try {
    check(
      method === "GET"
        ? path === "/board"
        : method === "PATCH"
          ? /^\/(points|requests)\/[\w-]+$/.test(path)
          : method === "POST" &&
            /^\/(reset|points|donations|requests|bundles\/[\w-]+\/claim|runs\/[\w-]+\/(pickup|release|deliver|reroute|return))$/.test(
              path,
            ),
      "Invalid route",
    );
    const x = JSON.parse(event.body || "{}");
    check(x && typeof x === "object" && !Array.isArray(x), "Invalid request");
    if (method !== "GET") {
      // Identity comes from the verified Cognito token, never the body.
      const me = await authenticate(event.headers);
      x.who = me.who;
      x.role = me.role;
    }
    return {
      headers,
      statusCode: 200,
      body: JSON.stringify(await dispatch(path, x)),
    };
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
