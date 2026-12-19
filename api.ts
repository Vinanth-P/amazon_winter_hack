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
import { gzipSync } from "node:zlib";
import { droppedAt, get, seed, sum, type Board, type Bundle, type People } from "./model";
import { apply, expire, check } from "./engine";
import { family, findByCode, normalizeCode, trackingCode } from "./journey";
import {
  admit,
  authenticate,
  bearer,
  crew,
  emails,
  enroll,
  identity,
  lead,
  review,
  type Identity,
} from "./auth";
import { point, reverse, route, storedPosition, suggest, type Point } from "./location";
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
export const read = async (pk: string) =>
  (
    await db.send(
      new GetCommand({ TableName, Key: { pk }, ConsistentRead: true }),
    )
  ).Item;
function initialBoard(): Board {
  if (process.env.SEED === "empty")
    return { points: [], sites: [], bundles: [], needs: [], runs: [], events: [], rev: 0 };
  const s = seed();
  return process.env.SEED === "places"
    ? { ...s, bundles: [], runs: [], events: [], rev: 0 }
    : s;
}
export function familySlice(
  s: Board,
  target: Bundle | ReturnType<typeof family>,
): Board {
  const { members, runs } = "root" in target ? target : family(s, target);
  const needs = s.needs.filter((n) => runs.some((r) => n.id in r.alloc));
  const points = s.points.filter((p) => members.some((m) => m.point === p.id));
  const sites = s.sites.filter(
    (site) =>
      needs.some((n) => n.site === site.id) ||
      runs.some((r) => r.drops.some((d) => droppedAt(d, site))),
  );
  return {
    points,
    sites,
    needs,
    bundles: members,
    runs: runs.map(({ team, ...r }) => ({ ...r, who: "" })),
    events: [],
    rev: s.rev,
  };
}
export function archive(s: Board, time: number, afterMin = 120) {
  const afterMs = afterMin * 60000;
  const seen = new Set<string>();
  const candidates: (ReturnType<typeof family> & { last: number })[] = [];
  for (const b of s.bundles) {
    const f = family(s, b);
    if (seen.has(f.root.id)) continue;
    seen.add(f.root.id);
    if (
      f.members.some((m) =>
        ["Available", "Reserved", "In transit"].includes(m.state),
      ) ||
      f.runs.some((r) => r.left !== 0)
    )
      continue;
    const last = Math.max(
      0,
      ...f.members.map((m) => m.time ?? 0),
      ...f.runs.flatMap((r) => [
        ...r.drops.map((d) => d.time),
        ...(r.log ?? []).map((e) => e.time),
      ]),
    );
    if (time - last > afterMs) candidates.push({ ...f, last });
  }
  const codes = new Set<string>();
  const picked = candidates
    .sort((a, b) => a.last - b.last)
    .filter((f) => {
      const c = trackingCode(f.root.id).replace("-", "");
      if (codes.has(c)) return false;
      codes.add(c);
      return true;
    })
    .slice(0, 20);
  if (!picked.length) return [];
  const rows = picked.map((f) => {
    const delivered = sum(f.runs.flatMap((r) => r.drops.map((d) => d.q)));
    if (delivered)
      (s.archived ??= {})[f.root.item] =
        (s.archived[f.root.item] ?? 0) + delivered;
    return {
      pk: "track#" + trackingCode(f.root.id).replace("-", ""),
      data: familySlice(s, f),
      archivedAt: time,
    };
  });
  const dropBundles = new Set(
    picked.flatMap((f) => f.members.map((m) => m.id)),
  );
  const dropRuns = new Set(picked.flatMap((f) => f.runs.map((r) => r.id)));
  s.bundles = s.bundles.filter((b) => !dropBundles.has(b.id));
  s.runs = s.runs.filter((r) => !dropRuns.has(r.id));
  return rows;
}
export async function dispatch(
  path: string,
  x: any = {},
  crew: readonly string[] = [],
) {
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
  let position: Point | undefined;
  for (let i = 0; i < 30; i++) {
    let snapshot = await read("board");
    if (!snapshot) {
      try {
        await db.send(
          new PutCommand({
            TableName,
            Item: { pk: "board", data: initialBoard() },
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
        check(local && process.env.SEED !== "empty" && x.role === "Coordinator");
        s = seed();
      } else if (path === "/places") {
        check(x.role === "Coordinator", "Switch to Coordinator");
        position ??= await storedPosition(x.placeId);
        apply(s, path, { ...x, ...position }, time, crew);
      } else apply(s, path, x, time, crew);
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
    const rawMin = process.env.ARCHIVE_AFTER_MIN,
      parsedMin =
        rawMin !== undefined && rawMin !== "" ? Number(rawMin) : Number.NaN,
      afterMin = Number.isFinite(parsedMin) ? parsedMin : 120,
      archived = path === "/reset" ? [] : archive(s, time, afterMin),
      expiresAt = Math.floor(time / 1000) + 7 * 86400;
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
                  ? { pk: "expiry#" + s.rev, event: s.events[0], expiresAt }
                  : { pk: key, signature, result, expiresAt },
                ConditionExpression: "attribute_not_exists(pk)",
              },
            },
            ...archived.map((Item) => ({ Put: { TableName, Item } })),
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
let cache: { data: People; v: number; at: number } | undefined;
/**
 * Applies `change` to the one `people` item, conditional on its version and
 * retried on a concurrent write. `change` returns null when nothing changes.
 */
export async function updatePeople(change: (p: People) => People | null, boardRev?: number) {
  for (let i = 0; i < 30; i++) {
    const row = await read("people"),
      v: number = row?.v ?? 0,
      data: People = row?.data ?? {},
      next = change(data);
    if (!next) return (cache = { data, v, at: Date.now() });
    const put = {
      TableName,
      Item: { pk: "people", v: v + 1, data: next },
      ...(v
        ? {
            ConditionExpression: "#v = :v",
            ExpressionAttributeNames: { "#v": "v" },
            ExpressionAttributeValues: { ":v": v },
          }
        : { ConditionExpression: "attribute_not_exists(pk)" }),
    };
    try {
      if (boardRev === undefined) await db.send(new PutCommand(put));
      else
        await db.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: put },
              {
                ConditionCheck: {
                  TableName,
                  Key: { pk: "board" },
                  ConditionExpression: "#d.rev = :r",
                  ExpressionAttributeNames: { "#d": "data" },
                  ExpressionAttributeValues: { ":r": boardRev },
                },
              },
            ],
          }),
        );
      return (cache = { data: next, v: v + 1, at: Date.now() });
    } catch (e: any) {
      if (e.name === "TransactionCanceledException")
        throw Error("This changed. Refresh and try again.");
      if (e.name !== "ConditionalCheckFailedException") throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 60));
    }
  }
  throw Error("Busy. Retry shortly.");
}
/**
 * The signed-in person, created on their first visit. An approved person may
 * come from a list up to 30 s old. Anyone else is read fresh, so an approval
 * counts on their next request.
 */
async function signedIn(headers?: Record<string, string | undefined>) {
  const c = await authenticate(headers);
  const known = cache && Date.now() - cache.at < 30000 ? cache : undefined;
  const people =
    known?.data[c.sub]?.status === "approved"
      ? known
      : await updatePeople((p) =>
          enroll(p, c, emails(process.env.COORDINATORS ?? "")),
        );
  return { sub: c.sub, me: people.data[c.sub], people };
}
/** An approved person's engine identity, with the names the engine accepts as volunteers. */
async function member(headers?: Record<string, string | undefined>) {
  const { me, people } = await signedIn(headers);
  admit(me);
  return { ...identity(me), crew: crew(people.data) };
}
const named = ["Pickup claimed", "Claim released", "Claim expired", "On the way", "Volunteer arrived", "Arrival cancelled", "Route updated", "Return confirmed"];
function boardFor(s: Board, me?: Identity, names: string[] = []) {
  if (me?.role === "Coordinator") return { ...s, crew: names };
  const { offers, ...board } = s;
  const anonymous = "A volunteer";
  return {
    ...board,
    ...(me && { crew: names }),
    events: me ? s.events : s.events.map((e) =>
      named.includes(e.title) ? { ...e, detail: e.detail.replace(/^.*?(?= · |$)/, anonymous) } : e,
    ),
    runs: s.runs.map(({ team, ...r }) => {
      if (!me) return { ...r, who: anonymous };
      if (
        me.role === "Volunteer" &&
        team &&
        (me.who === r.who || me.who === team.partner)
      )
        return { ...r, team };
      return r;
    }),
  };
}
async function beacon(id: string, x?: any, me?: Identity) {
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
  const rawPath = event.path ?? event.rawPath ?? "",
    path = rawPath.startsWith("/api/") ? rawPath.slice(4) : rawPath,
    method = event.httpMethod ?? event.requestContext?.http?.method,
    query = event.queryStringParameters ?? {};
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin":
      process.env.WEB_ORIGIN || "http://127.0.0.1:5179",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  const enc = Object.entries(event.headers ?? {}).find(
    ([k]) => k.toLowerCase() === "accept-encoding",
  )?.[1];
  const wantsGzip =
    typeof enc === "string" &&
    enc.toLowerCase().includes("gzip") &&
    !/gzip\s*;\s*q\s*=\s*0(?:\.0+)?\b/i.test(enc);
  const respond = (
    statusCode: number,
    value: unknown,
    extra: Record<string, string> = {},
  ): {
    headers: typeof headers & Record<string, string>;
    statusCode: number;
    body: string;
    isBase64Encoded?: boolean;
  } => {
    const json = JSON.stringify(value);
    if (wantsGzip && Buffer.byteLength(json) > 1024)
      return {
        headers: {
          ...headers,
          ...extra,
          "Content-Encoding": "gzip",
          Vary: "Accept-Encoding",
        },
        statusCode,
        body: gzipSync(json).toString("base64"),
        isBase64Encoded: true,
      };
    return { headers: { ...headers, ...extra }, statusCode, body: json };
  };
  try {
    check(
      method === "GET"
        ? path === "/board" ||
          path === "/me" ||
          path === "/people" ||
          path === "/route" ||
          /^\/places\/(suggest|reverse)$/.test(path) ||
          /^\/(offers|beacons)\/[\w-]+$/.test(path) ||
          (/^\/track\/[^/]*$/.test(path) && path.length <= 80)
        : method === "PATCH"
          ? /^\/requests\/[\w-]+$/.test(path)
          : method === "POST" &&
            /^\/(reset|people\/[\w-]+|places(\/[\w-]+\/(edit|retire))?|donations|requests|offers|offers\/[\w-]+\/(accept|decline|cancel|receive)|beacons\/[\w-]+|bundles\/[\w-]+\/claim|runs\/[\w-]+\/(pickup|release|arrive|leave|deliver|reroute|return|team))$/.test(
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
    const ok = (value: unknown) => respond(200, value);
    if (path === "/me") {
      const { sub, me } = await signedIn(event.headers);
      return ok({ sub, ...me });
    }
    if (path.startsWith("/people")) {
      const { sub, me } = await signedIn(event.headers);
      lead(me);
      const board: Board | undefined =
        method === "POST" && x.role === "Shelter" ? await dispatch("/board") : undefined;
      const { data, v } = await updatePeople((p) => {
        if (method === "GET") return null;
        const target = path.slice(8),
          sites = board?.sites.filter((s) => !s.retired).map((s) => s.id) ?? [],
          next = review(p, sub, target, x, sites);
        if (board && p[target].role === "Volunteer") {
          const { name, status } = p[target];
          check(
            !board.runs.some((r) =>
              r.left && (r.who === name || r.team?.partner === name) &&
              (status === "approved" || get(board.bundles, r.b).state === "In transit")
            ),
            "This volunteer must finish their run first.",
          );
        }
        return next;
      }, board?.rev);
      return ok(
        method === "GET" && query.v === String(v)
          ? { v, same: true }
          : {
              v,
              people: Object.entries(data)
                .map(([sub, p]) => ({ sub, ...p }))
                .sort((a, b) => a.name.localeCompare(b.name)),
            },
      );
    }
    if (path === "/route") {
      // Each route is a paid Amazon request, so only approved people get one.
      await member(event.headers);
      const start = point(query.start),
        stops = String(query.stops).split("|").map(point),
        mode = query.mode || "car";
      check(stops.length <= 8, "Too many stops");
      check(mode === "car" || mode === "scooter", "Choose car or scooter");
      const [answer, hit] = route(start, stops, mode, query.keep === "1");
      try {
        return respond(200, await answer, { "X-Cache": hit ? "hit" : "miss" });
      } catch (e) {
        console.error(e);
        return respond(503, { error: "Road route unavailable" });
      }
    }
    if (method === "GET" && path.startsWith("/places/")) {
      const text = String(query.q ?? "").trim();
      if (path.endsWith("/suggest"))
        check(text.length >= 3 && text.length <= 80, "Type at least 3 letters");
      const [answer, hit] = path.endsWith("/suggest")
        ? suggest(text)
        : reverse(point(query.at));
      try {
        return respond(200, await answer, { "X-Cache": hit ? "hit" : "miss" });
      } catch (e) {
        console.error(e);
        return respond(503, { error: "Address search unavailable" });
      }
    }
    if (path.startsWith("/places")) {
      const { me } = await signedIn(event.headers);
      lead(me);
      return ok(await dispatch(path, { ...x, ...identity(me) }));
    }
    if (path.startsWith("/beacons/")) {
      const id = path.split("/")[2];
      return ok(
        method === "GET"
          ? await beacon(id)
          : await beacon(id, x, await member(event.headers)),
      );
    }
    if (method === "GET" && path.startsWith("/track/")) {
      let raw = path.slice(7);
      try {
        raw = decodeURIComponent(raw);
      } catch {
        return respond(404, { error: "No donation found" });
      }
      const code = normalizeCode(raw);
      if (code.length !== 8) return respond(404, { error: "No donation found" });
      const s: Board = await dispatch("/board");
      const live = findByCode(s, code);
      if (live)
        return ok(
          query.rev !== undefined && String(query.rev) === String(s.rev)
            ? { rev: s.rev, same: true }
            : familySlice(s, live),
        );
      const row = /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)
        ? await read("track#" + code)
        : undefined;
      if (!row?.data) return respond(404, { error: "No donation found" });
      return ok(
        query.rev !== undefined && String(query.rev) === String(row.data.rev)
          ? { rev: row.data.rev, same: true }
          : row.data,
      );
    }
    if (method === "GET") {
      const reader = bearer(event.headers)
        ? await signedIn(event.headers)
        : undefined;
      const s: Board = await dispatch("/board");
      if (path === "/board")
        return ok(
          query.rev !== undefined && String(query.rev) === String(s.rev)
            ? { rev: s.rev, same: true }
            : reader?.me.status === "approved"
              ? boardFor(s, identity(reader.me), crew(reader.people.data))
              : boardFor(s),
        );
      return ok(get(s.offers ?? [], path.split("/")[2]));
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
      const { who, role, crew: names } = await member(event.headers);
      x.who = who;
      x.role = role;
      return ok(await dispatch(path, x, names));
    }
    return ok(await dispatch(path, x));
  } catch (e: any) {
    if (e.name === "AuthError")
      return respond(401, { error: e.message });
    if (e.name === "Refused") return respond(403, { error: e.message });
    if (e.name !== "Error") console.error(e);
    return respond(e.name === "Error" ? 409 : 503, {
      error: e.name === "Error" ? e.message : "Dispatch unavailable",
    });
  }
}
