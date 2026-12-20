import {
  DynamoDBClient,
  CreateTableCommand,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
  PutCommand,
  DeleteCommand,
} from "@aws-sdk/lib-dynamodb";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  droppedAt,
  dist,
  get,
  seed,
  sum,
  type Board,
  type Bundle,
  type People,
  type Report,
  type Run,
  type ServiceArea,
} from "./model";
import { isFresh, progressAlong, type DonorTracking, type Position } from "./positions";
import { apply, expire, check, newReport } from "./engine";
import { receiptStops, family, findByCode, normalizeCode, trackingCode } from "./journey";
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
  transfer,
  Refused,
  type Identity,
} from "./auth";
import { point, resolveArea, reverse, route, storedPosition, suggest, type Point } from "./location";
import { scope, key as dbKey, groupStore } from "./group-store";
import { chat } from "./chat-server";
import { calls } from "./calls";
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
const groups = groupStore(db, TableName);
async function serviceArea(input: any, previous?: ServiceArea): Promise<ServiceArea> {
  const radiusKm = input?.radiusKm;
  check(Number.isInteger(radiusKm) && radiusKm >= 1 && radiusKm <= 500, "Choose a radius from 1 to 500 km.");
  if (previous && Object.keys(input).every(k => k === "radiusKm")) return { ...previous, radiusKm };
  const { name, lat, lng } = await resolveArea(input);
  // A group center is shared with members. Only actual pickup and delivery
  // addresses need full precision, not the organizer's phone location.
  return { name, lat: +lat.toFixed(2), lng: +lng.toFixed(2), radiusKm };
}
function checkArea(p: Point, area = scope.getStore()?.area) {
  if (area) check(dist(p, area) <= area.radiusKm,
    "Outside this group’s " + area.radiusKm + " km area around " + area.name + ". Choose a closer location or ask the coordinator to expand the area.");
}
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
      new GetCommand({ TableName, Key: dbKey(pk), ConsistentRead: true }),
    )
  ).Item;
function initialBoard(): Board {
  if (scope.getStore() || process.env.SEED === "empty")
    return { points: [], sites: [], bundles: [], needs: [], runs: [], events: [], rev: 0 };
  const s = seed();
  return process.env.SEED === "places"
    ? { ...s, bundles: [], runs: [], events: [], rev: 0 }
    : s;
}
/** Public inventory and receipts never expose a street location, report or stop identifier. */
function publicBoard(s: Board, tracking = false): Board {
  const hidden = new Set(s.sites.filter((p) => p.kind === "street").map((p) => p.id));
  const needs = new Set(s.needs.filter((n) => hidden.has(n.site)).map((n) => n.id));
  return {
    ...s,
    sites: s.sites.filter((p) => !hidden.has(p.id)),
    needs: s.needs.filter((n) => !needs.has(n.id)),
    events: scope.getStore() ? [] : s.events.filter((e) => !e.private).map((e) =>
      named.includes(e.title) ? { ...e, detail: e.detail.replace(/^.*?(?= · |$)/, "A volunteer") } : e,
    ),
    runs: s.runs.map(({ team, ...r }) => {
      r.who = tracking ? "" : "A volunteer";
      r.alloc = { ...r.alloc };
      for (const [id, q] of Object.entries(r.alloc)) {
        if (!needs.has(id)) continue;
        if (tracking) r.streetQty = (r.streetQty ?? 0) + q;
        if (r.arrivedAtNeed === id) delete r.arrivedAtNeed;
        delete r.alloc[id];
      }
      r.drops = r.drops.map((d) => d.street
        ? { name: tracking ? "Street spot" : "Delivered", q: d.q, time: d.time }
        : d);
      if (!tracking) delete r.log;
      return r;
    }),
  };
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
  return publicBoard({
    points,
    sites,
    needs,
    bundles: members,
    runs,
    events: [],
    rev: s.rev,
  }, true);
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
      ...dbKey("track#" + trackingCode(f.root.id).replace("-", "")),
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
const gone = "This report was already verified, dismissed or has expired.";
export async function dispatch(
  path: string,
  x: any = {},
  crew: readonly string[] = [],
) {
  const board = path === "/board";
  const reportId = path.startsWith("/reports/") ? path.split("/")[2] : undefined;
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
    const [snapshot, pending] = await Promise.all([
      read("board"),
      reportId ? read("report#" + reportId) : undefined,
    ]);
    if (!snapshot) {
      try {
        await db.send(
          new PutCommand({
            TableName,
            Item: { ...dbKey("board"), data: initialBoard() },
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
    const activeBefore = s.runs.filter((r) => r.left > 0).map((r) => r.id);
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
        check(!scope.getStore() && local && process.env.SEED !== "empty" && x.role === "Coordinator");
        s = seed();
      } else if (reportId) {
        check(pending?.data && pending.data.until > time, gone);
        apply(s, path, { ...x, report: pending!.data }, time, crew);
      } else if (path === "/places") {
        check(x.role === "Coordinator", "Switch to Coordinator");
        check(!x.gps || !x.placeId, "Choose either GPS or a search result.");
        position ??= x.gps ? await resolveArea({ lat: x.gps.lat, lng: x.gps.lng }) : await storedPosition(x.placeId);
        checkArea(position);
        const { lat, lng } = position;
        apply(s, path, { ...x, lat, lng }, time, crew);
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
                Item: { ...dbKey("board"), data: s },
                ConditionExpression: "#d.rev = :r",
                ExpressionAttributeNames: { "#d": "data" },
                ExpressionAttributeValues: { ":r": rev },
              },
            },
            {
              Put: {
                TableName,
                Item: cleanup
                  ? { ...dbKey("expiry#" + s.rev), event: s.events[0], expiresAt }
                  : { ...dbKey(key), signature, result, expiresAt },
                ConditionExpression: "attribute_not_exists(pk)",
              },
            },
            ...(cleanup
              ? []
              : path === "/reset"
                ? [{ Put: { TableName, Item: { ...dbKey("reports"), v: time, open: {} } } }]
                : reportId ? close(reportId, time) : []),
            ...archived.map((Item) => ({ Put: { TableName, Item } })),
            ...(!cleanup && path === "/places" ? groups.areaCheck() : []),
            ...groups.membershipCheck(),
          ],
        }),
      );
      console.log("DynamoDB transaction", s.rev, result.event?.title);
      const ended =
        !cleanup && path === "/reset"
          ? activeBefore
          : activeBefore.filter((id) => !s.runs.some((r) => r.id === id && r.left > 0));
      if (ended.length) await clearRunTracking(ended);
      if (cleanup) continue;
      return result;
    } catch (e: any) {
      if (e.name !== "TransactionCanceledException") throw e;
      if (scope.getStore()?.peopleVersion !== undefined && e.CancellationReasons?.at(-1)?.Code === "ConditionalCheckFailed")
        throw Error("Membership changed. Refresh and try again.");
      if (path === "/places" && scope.getStore() && e.CancellationReasons?.at(-2)?.Code === "ConditionalCheckFailed")
        throw Error("Operating area changed. Reload and try again.");
      if (!cleanup && reportId && e.CancellationReasons?.[2]?.Code === "ConditionalCheckFailed"
          && e.CancellationReasons?.[1]?.Code !== "ConditionalCheckFailed")
        throw Error(gone);
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 60));
    }
  }
  throw Error("Busy. Retry shortly.");
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
// The report, its place in the open list and its hourly quota commit together.
async function report(x: any, ip: string) {
  check(typeof x.op === "string" && uuid.test(x.op), "Invalid report code");
  const r = newReport(x, x.op, Date.now());
  const signature = createHash("sha256")
    .update(JSON.stringify([r.lat, r.lng, r.people, r.items, r.note]))
    .digest("hex");
  const pk = "report#" + r.id;
  const hash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
  for (let i = 0; i < 30; i++) {
    const [row, old] = await Promise.all([read("reports"), read(pk)]);
    const time = Date.now(), hour = Math.floor(time / 3600000);
    if (old) {
      check(old.signature === signature, "Operation ID already used");
      check(old.expiresAt * 1000 > time, gone);
      return { id: r.id, until: old.expiresAt * 1000 };
    }
    check(r.until > time, gone);
    checkArea(r);
    const v: number = row?.v ?? 0,
      open = Object.fromEntries(
        Object.entries<number>(row?.open ?? {}).filter(([, until]) => until > time),
      );
    if (open[r.id]) continue;
    check(
      Object.keys(open).length < 40,
      "40 street reports are already open. Volunteers are working through them, so please try again later.",
    );
    try {
      await db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName,
                Item: { ...dbKey(pk), signature, data: r, expiresAt: r.until / 1000 },
                ConditionExpression: "attribute_not_exists(pk)",
              },
            },
            {
              Update: {
                TableName,
                Key: dbKey("rate#" + hash + "#" + hour),
                UpdateExpression: "SET expiresAt = :exp ADD n :one",
                ConditionExpression: "attribute_not_exists(n) OR n < :max",
                ExpressionAttributeValues: { ":one": 1, ":max": 3, ":exp": (hour + 2) * 3600 },
              },
            },
            {
              Put: {
                TableName,
                Item: { ...dbKey("reports"), v: v + 1, open: { ...open, [r.id]: r.until } },
                ...(row
                  ? {
                      ConditionExpression: "#v = :v",
                      ExpressionAttributeNames: { "#v": "v" },
                      ExpressionAttributeValues: { ":v": v },
                    }
                  : { ConditionExpression: "attribute_not_exists(pk)" }),
              },
            },
            ...groups.areaCheck(),
          ],
        }),
      );
      return { id: r.id, until: r.until };
    } catch (e: any) {
      if (e.name !== "TransactionCanceledException") throw e;
      if (e.CancellationReasons?.[3]?.Code === "ConditionalCheckFailed")
        throw Error("Operating area changed. Reload and try again.");
      if (e.CancellationReasons?.[1]?.Code === "ConditionalCheckFailed" &&
          e.CancellationReasons?.[0]?.Code !== "ConditionalCheckFailed") {
        const next = new Date((hour + 1) * 3600000).toLocaleTimeString("en-IN", {
          hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata",
        });
        throw Error("Reports from this connection are limited to 3 an hour. You can send another after " + next + " IST.");
      }
      await new Promise((ok) => setTimeout(ok, 10 + Math.random() * 60));
    }
  }
  throw Error("Busy. Retry shortly.");
}
// Erase the location on close. Keep the submission receipt until its original expiry.
const close = (
  id: string,
  now: number,
  dismissOp?: string,
): NonNullable<TransactWriteCommandInput["TransactItems"]> => [
  {
    Update: {
      TableName,
      Key: dbKey("reports"),
      UpdateExpression: "REMOVE #o.#id ADD v :one",
      ConditionExpression: "#o.#id > :now",
      ExpressionAttributeNames: { "#o": "open", "#id": id },
      ExpressionAttributeValues: { ":one": 1, ":now": now },
    },
  },
  {
    Update: {
      TableName,
      Key: dbKey("report#" + id),
      ConditionExpression: "attribute_exists(#d)",
      UpdateExpression: dismissOp ? "SET dismissed = :op REMOVE #d" : "REMOVE #d",
      ExpressionAttributeNames: { "#d": "data" },
      ...(dismissOp && { ExpressionAttributeValues: { ":op": dismissOp } }),
    },
  },
];
/** The open reports, oldest first, or `same` when version `v` is current. */
async function openReports(v?: string) {
  const row = await read("reports"),
    version: number = row?.v ?? 0,
    time = Date.now();
  const open = Object.entries<number>(row?.open ?? {});
  let keys = open
    .filter(([, until]) => until > time)
    .map(([id]) => dbKey("report#" + id));
  if (v === String(version) && keys.length === open.length) return { v: version, same: true };
  const found: Report[] = [];
  for (let i = 0; keys.length && i < 5; i++) {
    const out = await db.send(
      new BatchGetCommand({ RequestItems: { [TableName]: { Keys: keys, ConsistentRead: true } } }),
    );
    for (const row of out.Responses?.[TableName] ?? [])
      if (row.data?.until > Date.now()) found.push(row.data);
    keys = (out.UnprocessedKeys?.[TableName]?.Keys ?? []) as typeof keys;
  }
  check(!keys.length, "Busy. Retry shortly.");
  return { v: version, reports: found.sort((a, b) => a.time - b.time) };
}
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
    if (!next) return { data, v };
    const put = {
      TableName,
      Item: { ...dbKey("people"), v: v + 1, data: next },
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
                  Key: dbKey("board"),
                  ConditionExpression: "#d.rev = :r",
                  ExpressionAttributeNames: { "#d": "data" },
                  ExpressionAttributeValues: { ":r": boardRev },
                },
              },
            ],
          }),
        );
      return { data: next, v: v + 1 };
    } catch (e: any) {
      if (e.name === "TransactionCanceledException")
        throw Error("This changed. Refresh and try again.");
      if (e.name !== "ConditionalCheckFailedException") throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 60));
    }
  }
  throw Error("Busy. Retry shortly.");
}
async function signedIn(headers?: Record<string, string | undefined>) {
  const c = await authenticate(headers);
  const group = scope.getStore();
  if (group && !c.verified) throw new Refused("Verify your email first");
  const people = await updatePeople((p) =>
    group ? null : enroll(p, c, emails(process.env.COORDINATORS ?? "")),
  );
  if (!people.data[c.sub]) throw new Refused("Join this group with an invitation");
  if (group) group.peopleVersion = people.v;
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
  if (!me) return publicBoard(board);
  return {
    ...board,
    crew: names,
    runs: s.runs.map(({ team, ...r }) => {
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
async function clearRunTracking(ids: string[]) {
  await Promise.all(
    ids.map(async (id) => {
      const indexPk = "runshare#" + id;
      const share = await read(indexPk);
      const deletes = [
        db.send(new DeleteCommand({ TableName, Key: dbKey("pos#" + id) })),
        db.send(new DeleteCommand({ TableName, Key: dbKey(indexPk) })),
      ];
      if (share?.token)
        deletes.push(
          db.send(new DeleteCommand({ TableName, Key: dbKey("share#" + share.token) })),
        );
      await Promise.all(deletes);
    }),
  );
}
function runStart(s: Board, r: Run) {
  const last = r.drops.at(-1)?.site;
  return (
    (last && s.sites.find((p) => p.id === last)) ||
    get(s.points, get(s.bundles, r.b).point)
  );
}
function nextStop(s: Board, r: Run, preferred?: string) {
  const nid =
    preferred && r.alloc[preferred]
      ? preferred
      : r.arrivedAtNeed && r.alloc[r.arrivedAtNeed]
        ? r.arrivedAtNeed
        : Object.keys(r.alloc)[0];
  const site = nid ? get(s.sites, get(s.needs, nid).site) : undefined;
  return { nid, site };
}
async function writeTracking(items: NonNullable<TransactWriteCommandInput["TransactItems"]>) {
  try {
    await db.send(new TransactWriteCommand({
      TransactItems: [...items, ...groups.membershipCheck()],
    }));
  } catch (e: any) {
    if (e.name !== "TransactionCanceledException") throw e;
    throw Error("This changed. Refresh and try again.");
  }
}
async function postPosition(id: string, x: any, me: Identity) {
  const s: Board = await dispatch("/board");
  const r = get(s.runs, id);
  const b = get(s.bundles, r.b);
  check(
    me.role === "Volunteer" && me.who === r.who,
    "Only the carrier can share location",
  );
  const pk = "pos#" + id;
  if (x.stop === true) {
    await writeTracking([{ Delete: { TableName, Key: dbKey(pk) } }]);
    return { ok: true };
  }
  check(r.left > 0 && b.state === "In transit", "Run is not in transit");
  check(
    typeof x.lat === "number" &&
      Number.isFinite(x.lat) &&
      Math.abs(x.lat) <= 90 &&
      typeof x.lng === "number" &&
      Number.isFinite(x.lng) &&
      Math.abs(x.lng) <= 180 &&
      typeof x.accuracy === "number" &&
      Number.isFinite(x.accuracy) &&
      x.accuracy >= 0 &&
      x.accuracy <= 10000,
    "Invalid position",
  );
  const now = Date.now();
  if (x.at !== undefined)
    check(typeof x.at === "number" && Number.isFinite(x.at) && x.at > 0, "Invalid position");
  const at = x.at !== undefined ? Math.min(x.at, now) : now;
  const heading =
    typeof x.heading === "number" && Number.isFinite(x.heading)
      ? ((x.heading % 360) + 360) % 360
      : undefined;
  const { nid, site } = nextStop(
    s,
    r,
    typeof x.stopId === "string" ? x.stopId : undefined,
  );
  const fallback = site
    ? progressAlong(runStart(s, r), site, { lat: x.lat, lng: x.lng })
    : undefined;
  const minutes =
    typeof x.minutes === "number" && Number.isFinite(x.minutes) && x.minutes >= 0
      ? Math.round(x.minutes)
      : fallback?.minutes;
  const km =
    typeof x.km === "number" && Number.isFinite(x.km) && x.km >= 0
      ? Math.round(x.km * 10) / 10
      : fallback?.km;
  const pct =
    typeof x.pct === "number" &&
    Number.isFinite(x.pct) &&
    x.pct >= 0 &&
    x.pct <= 100
      ? Math.round(x.pct)
      : fallback?.pct;
  const stopName = site ? (site.kind === "street" ? "Street spot" : site.name) : undefined;
  const expiresAt = Math.floor(now / 1000) + 600;
  await writeTracking([{
    Put: {
      TableName,
      Item: {
        ...dbKey(pk),
        runId: id,
        lat: x.lat,
        lng: x.lng,
        accuracy: x.accuracy,
        ...(heading !== undefined && { heading }),
        at,
        ...(minutes !== undefined && { minutes }),
        ...(km !== undefined && { km }),
        ...(pct !== undefined && { pct }),
        ...(nid && { stopId: nid }),
        ...(stopName && { stopName }),
        expiresAt,
      },
    },
  }]);
  return { ok: true, at, minutes, km, pct };
}
async function readPositions(me: Identity) {
  const s: Board = await dispatch("/board");
  const now = Date.now(),
    nowSec = Math.floor(now / 1000);
  const live = s.runs.filter(
    (r) => r.left > 0 && get(s.bundles, r.b).state === "In transit",
  );
  const visible =
    me.role === "Coordinator"
      ? live
      : me.role === "Shelter"
        ? live.filter((r) =>
            Object.keys(r.alloc).some((nid) => get(s.needs, nid).site === me.who),
          )
        : live.filter((r) => r.who === me.who || r.team?.partner === me.who);
  const rows = await Promise.all(visible.map((r) => read("pos#" + r.id)));
  const positions: Position[] = [];
  for (let i = 0; i < visible.length; i++) {
    const r = visible[i],
      row = rows[i];
    if (!row || !isFresh(row.at, now) || !(row.expiresAt > nowSec)) continue;
    let minutes: number | undefined = row.minutes,
      km: number | undefined = row.km,
      pct: number | undefined = row.pct,
      stopId: string | undefined = row.stopId,
      stopName: string | undefined = row.stopName;
    if (me.role === "Shelter") {
      const myNeed = Object.keys(r.alloc).find((nid) => get(s.needs, nid).site === me.who);
      if (myNeed && row.stopId !== myNeed) {
        const site = get(s.sites, me.who);
        const calc = progressAlong(runStart(s, r), site, {
          lat: Number(row.lat),
          lng: Number(row.lng),
        });
        minutes = calc.minutes;
        km = calc.km;
        pct = calc.pct;
        stopId = myNeed;
        stopName = site.name;
      }
    }
    positions.push({
      runId: r.id,
      who: r.who,
      lat: row.lat,
      lng: row.lng,
      accuracy: row.accuracy,
      ...(row.heading !== undefined && { heading: row.heading }),
      at: row.at,
      ...(minutes !== undefined && { minutes }),
      ...(km !== undefined && { km }),
      ...(pct !== undefined && { pct }),
      ...(stopId && { stopId }),
      ...(stopName && { stopName }),
    });
  }
  return { positions };
}
async function shareRun(id: string, x: any, me: Identity) {
  const s: Board = await dispatch("/board");
  const r = get(s.runs, id);
  const b = get(s.bundles, r.b);
  check(
    me.role === "Volunteer" && me.who === r.who,
    "Only the carrier can share this trip",
  );
  const indexPk = "runshare#" + id;
  if (x.revoke === true) {
    const prev = await read(indexPk);
    if (prev?.token) await writeTracking([
      { Delete: {
        TableName, Key: dbKey(indexPk),
        ConditionExpression: "#token = :token",
        ExpressionAttributeNames: { "#token": "token" },
        ExpressionAttributeValues: { ":token": prev.token },
      } },
      { Delete: { TableName, Key: dbKey("share#" + prev.token) } },
    ]);
    return { ok: true, revoked: true };
  }
  check(r.left > 0 && b.state === "In transit", "Run is not in transit");
  const now = Date.now(),
    nowSec = Math.floor(now / 1000);
  const existing = await read(indexPk);
  if (existing?.token && existing.expiresAt > nowSec)
    return { token: existing.token, runId: id, expiresAt: existing.expiresAt };
  const token = randomBytes(18).toString("base64url");
  const expiresAt = nowSec + 1800;
  const share = { runId: id, token, createdAt: now, expiresAt };
  await writeTracking([
    { Put: { TableName, Item: { ...dbKey("share#" + token), ...share } } },
    { Put: {
      TableName, Item: { ...dbKey(indexPk), ...share },
      ConditionExpression: "attribute_not_exists(pk) OR expiresAt <= :now",
      ExpressionAttributeValues: { ":now": nowSec },
    } },
  ]);
  return { token, runId: id, expiresAt };
}
// Only server-resolved public stops may trigger a route. Never use the GPS row as origin.
async function publicRoad(origin?: Point, dest?: { lat?: number; lng?: number }) {
  if (!origin || dest?.lat == null || dest.lng == null) return {};
  const end = { lat: dest.lat, lng: dest.lng };
  try {
    const { path } = await route(origin, [end], "car", true)[0];
    return { key: [origin.lat, origin.lng, end.lat, end.lng].join(","), path };
  } catch { return {}; }
}

async function followTrip(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const now = Date.now(),
    nowSec = Math.floor(now / 1000);
  const row = await read("share#" + token);
  if (!row?.runId || !(row.expiresAt > nowSec)) return null;
  const s: Board = await dispatch("/board");
  const r = s.runs.find((x) => x.id === row.runId);
  if (!r || !r.left || get(s.bundles, r.b).state !== "In transit") {
    await Promise.all([
      db.send(new DeleteCommand({ TableName, Key: dbKey("share#" + token) })),
      db.send(new DeleteCommand({ TableName, Key: dbKey("runshare#" + row.runId) })),
    ]);
    return null;
  }
  const b = get(s.bundles, r.b);
  const origin = get(s.points, b.point);
  const pos = await read("pos#" + r.id);
  const freshPos = pos && isFresh(pos.at, now) && pos.expiresAt > nowSec ? pos : undefined;
  const { site } = nextStop(s, r, freshPos?.stopId);
  return {
    runId: r.id,
    who: scope.getStore() ? "A volunteer" : r.who,
    item: b.item,
    q: r.left,
    point: { name: origin.name, lat: origin.lat, lng: origin.lng },
    destination: site
      ? site.kind === "street"
        ? { name: "Street spot" }
        : { name: site.name, lat: site.lat, lng: site.lng }
      : undefined,
    position: freshPos
      ? {
          lat: freshPos.lat,
          lng: freshPos.lng,
          accuracy: freshPos.accuracy,
          ...(freshPos.heading !== undefined && { heading: freshPos.heading }),
          at: freshPos.at,
        }
      : null,
    minutes: freshPos?.minutes,
    km: freshPos?.km,
    pct: freshPos?.pct,
    at: freshPos?.at ?? null,
  };
}
export async function handler(event: any) {
  const rawPath = event.path ?? event.rawPath ?? "",
    path = rawPath.startsWith("/api/") ? rawPath.slice(4) : rawPath;
  const match = /^\/g\/([a-f0-9]{32})(\/.*)$/.exec(path);
  return scope.run(match ? { id: match[1] } : undefined, () => request(event, match?.[2] ?? path));
}

async function request(event: any, path: string) {
  const group = scope.getStore(),
    method = event.httpMethod ?? event.requestContext?.http?.method,
    query = event.queryStringParameters ?? {};
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin":
      process.env.WEB_ORIGIN || "http://127.0.0.1:5179",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,PATCH,POST",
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
  // The gateway's ANY route forwards browser preflights to Lambda too.
  // Return no application data and leave origin checks to API Gateway.
  if (method === "OPTIONS") return { ...respond(204, null), body: "" };
  try {
    const directory = !group && (
      (path === "/groups" && ["GET", "POST"].includes(method)) ||
      (path === "/groups/join" && method === "POST")
    );
    const manage = group && method === "POST" && ["/area", "/invites", "/invites/revoke", "/transfer"].includes(path);
    check(
      directory || manage || (group && ["/chat", "/calls"].includes(path) && ["GET", "POST"].includes(method)) || (method === "GET"
        ? path === "/board" ||
          path === "/me" ||
          path === "/people" ||
          path === "/positions" ||
          path === "/route" ||
          path === "/reports" ||
          /^\/places\/(suggest|reverse)$/.test(path) ||
          /^\/(offers|follow)\/[\w-]+$/.test(path) ||
          (/^\/track\/[^/]*$/.test(path) && path.length <= 80)
        : method === "PATCH"
          ? /^\/requests\/[\w-]+$/.test(path)
          : method === "POST" &&
            /^\/(reset|people\/[\w-]+|places(\/[\w-]+\/(edit|retire))?|donations|requests|offers|offers\/[\w-]+\/(accept|decline|cancel|receive)|reports|reports\/[\w-]+\/(verify|dismiss)|positions\/[\w-]+|bundles\/[\w-]+\/claim|runs\/[\w-]+\/(pickup|release|arrive|leave|deliver|reroute|return|nobody|team|share))$/.test(
              path,
            )),
      "Invalid route",
    );
    check(!event.body || event.body.length <= (path === "/chat" ? 30000 : path === "/calls" ? 20000 : 4096), "Request too large");
    let x;
    try {
      x = JSON.parse(event.body || "{}");
    } catch {
      throw Error("Invalid request");
    }
    check(x && typeof x === "object" && !Array.isArray(x), "Invalid request");
    const ok = (value: unknown) => respond(200, value);
    if (directory) {
      const c = await authenticate(event.headers);
      if (!c.verified) throw new Refused("Verify your email first");
      if (method === "GET") return ok(await groups.list(c.sub));
      return ok(await (path === "/groups"
        ? groups.create(c, x, x.area == null ? undefined : await serviceArea(x.area))
        : groups.join(c, x)));
    }
    const meta = group ? await read("meta") : undefined;
    if (group && !meta) return respond(404, { error: "Group not found" });
    if (group && meta) {
      group.area = meta.area;
      group.areaVersion = meta.areaVersion;
    }
    if (group && path === "/reset") throw new Refused("Reset is only available in the demo");
    if (group && (path === "/chat" || path === "/calls")) {
      const { sub, me, people } = await signedIn(event.headers);
      admit(me);
      if (path === "/calls") {
        const blocks = (await read("chat-blocks"))?.blocks ?? [];
        return ok(await calls(method, x, { ...me, sub }, people.data, blocks, db, TableName, query));
      }
      return ok(await chat(db, TableName, sub, people.data, () => dispatch("/board"),
        method === "POST" ? x.room : query.room, method === "POST" ? x : undefined));
    }
    if (manage) {
      const { sub, me } = await signedIn(event.headers);
      lead(me);
      if (path === "/area") {
        const area = await serviceArea(x.area, group.area);
        const board: Board = await dispatch("/board");
        for (const place of [...board.points, ...board.sites]) {
          if (!place.retired && place.kind !== "street")
            check(dist(place, area) <= area.radiusKm, place.name + " would be outside the new area. Choose a larger radius or retire it first.");
        }
        return ok(await groups.setArea(area, board.rev));
      }
      if (path === "/transfer") {
        await updatePeople(p => transfer(p, sub, x.sub));
        return ok({ ok: true });
      }
      return ok(await groups.invites(meta!.generation, path === "/invites/revoke", x.hours));
    }
    if (path === "/me") {
      const { sub, me } = await signedIn(event.headers);
      return ok({ sub, ...me, ...(meta && { groupName: meta.name, area: meta.area }) });
    }
    if (path.startsWith("/people")) {
      const { sub, me } = await signedIn(event.headers);
      lead(me);
      const board: Board | undefined =
        method === "POST" && x.role === "Shelter" ? await dispatch("/board") : undefined;
      const { data, v } = await updatePeople((p) => {
        lead(p[sub]);
        if (method === "GET") return null;
        const target = path.slice(8),
          sites = board?.sites.filter((s) => !s.retired && s.kind !== "street").map((s) => s.id) ?? [],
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
        ? suggest(text, group?.area)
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
    if (path.startsWith("/reports")) {
      if (path === "/reports" && method === "POST") {
        const peer = event.requestContext?.http?.sourceIp || event.requestContext?.identity?.sourceIp;
        return ok(await report(x, peer || "unknown"));
      }
      const { me, people } = await signedIn(event.headers);
      admit(me);
      if (method === "GET") return ok(await openReports(query.v));
      const id = path.split("/")[2];
      check(uuid.test(id), gone);
      if (path.endsWith("/dismiss")) {
        lead(me);
        check(typeof x.op === "string" && uuid.test(x.op), "Missing operation ID");
        try {
          await db.send(new TransactWriteCommand({ TransactItems: [...close(id, Date.now(), x.op), ...groups.membershipCheck()] }));
        } catch (e: any) {
          if (e.name !== "TransactionCanceledException") throw e;
          const old = await read("report#" + id);
          if (old?.data) throw Error("Busy. Retry shortly.");
          check(old?.dismissed === x.op, gone);
        }
        return ok({ event: { title: "Report dismissed", detail: "Removed from the map" } });
      }
      return ok(await dispatch(path, { op: x.op, at: x.at, ...identity(me) }, crew(people.data)));
    }
    if (path === "/positions") {
      return ok(await readPositions(await member(event.headers)));
    }
    if (path.startsWith("/positions/")) {
      const id = path.split("/")[2];
      return ok(await postPosition(id, x, await member(event.headers)));
    }
    if (method === "POST" && /^\/runs\/[\w-]+\/share$/.test(path)) {
      const id = path.split("/")[2];
      return ok(await shareRun(id, x, await member(event.headers)));
    }
    if (method === "GET" && path.startsWith("/follow/")) {
      const data = await followTrip(path.split("/")[2]);
      if (!data) return respond(404, { error: "This trip has ended" });
      return ok(query.road === "1" ? await publicRoad(data.point, data.destination) : data);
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
      if (live) {
        const fam = family(s, live);
        const moving = fam.runs.find(
          (r) => r.left > 0 && get(s.bundles, r.b).state === "In transit",
        );
        let tracking: DonorTracking | undefined;
        if (moving) {
          const now = Date.now(),
            nowSec = Math.floor(now / 1000);
          const pos = await read("pos#" + moving.id);
          if (pos && isFresh(pos.at, now) && pos.expiresAt > nowSec) {
            const { site } = nextStop(s, moving, pos.stopId);
            const fallback = site
              ? progressAlong(runStart(s, moving), site, {
                  lat: Number(pos.lat),
                  lng: Number(pos.lng),
                })
              : undefined;
            const pct = typeof pos.pct === "number" ? pos.pct : (fallback?.pct ?? 0);
            const minutes =
              typeof pos.minutes === "number" ? pos.minutes : fallback?.minutes;
            const stop = site
              ? site.kind === "street"
                ? "Street spot"
                : site.name
              : pos.stopName;
            tracking = {
              pct,
              ...(minutes !== undefined && { minutes }),
              at: pos.at,
              ...(stop && { stop }),
            };
          }
        }
        if (query.road === "1") {
          const { origin, dest } = receiptStops({ ...familySlice(s, fam), tracking }, live.id);
          return ok(await publicRoad(origin, dest));
        }
        const posMatch = tracking
          ? String(query.pos ?? "") === String(tracking.at)
          : !query.pos;
        return ok(
          query.rev !== undefined && String(query.rev) === String(s.rev) && posMatch
            ? { rev: s.rev, same: true }
            : { ...familySlice(s, fam), ...(tracking && { tracking }) },
        );
      }
      const row = /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)
        ? await read("track#" + code)
        : undefined;
      if (!row?.data) return respond(404, { error: "No donation found" });
      if (query.road === "1") {
        const { origin, dest } = receiptStops(row.data, findByCode(row.data, code)!.id);
        return ok(await publicRoad(origin, dest));
      }
      return ok(
        query.rev !== undefined && String(query.rev) === String(row.data.rev)
          ? { rev: row.data.rev, same: true }
          : row.data,
      );
    }
    if (method === "GET") {
      const s: Board = await dispatch("/board");
      const reader = bearer(event.headers)
        ? await signedIn(event.headers).catch(e => {
            if (group && e instanceof Refused) return undefined;
            throw e;
          })
        : undefined;
      if (path === "/board") {
        if (group?.area && !s.area) s.area = { name: group.area.name, radiusKm: group.area.radiusKm };
        return ok(
          query.rev !== undefined && String(query.rev) === String(s.rev) &&
            ((!reader && !(group && bearer(event.headers))) || reader?.me.status === "approved")
            ? { rev: s.rev, same: true }
            : reader?.me.status === "approved"
              ? boardFor(s, identity(reader.me), crew(reader.people.data))
              : boardFor(s),
        );
      }
      return ok(get(s.offers ?? [], path.split("/")[2]));
    }
    if (path === "/offers" || path.endsWith("/cancel")) {
      check(typeof x.op === "string" && uuid.test(x.op), "Invalid offer code");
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
