import { createHash } from "node:crypto";
import {
  GetCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { admit, Refused } from "./auth";
import { groupStore, key, scope } from "./group-store";
import { type Board, type People, type Run } from "./model";
import type { ChatInbox, ChatMessage, ChatRoom, ChatAction } from "./chat-types";

type BlockList = { v: number; blocks: [string, string][] };
type Index = {
  v: number;
  recent: (ChatMessage & { room: string })[];
  reports: NonNullable<ChatInbox["reports"]>;
};
type Prefs = { v: number; read: Record<string, number>; muted: string[] };
type History = { v: number; messages: ChatMessage[] };
type Writes = NonNullable<TransactWriteCommandInput["TransactItems"]>;
const week = 7 * 86400000;
const hash = (...parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
function requireValid(valid: unknown, message = "Invalid chat request"): asserts valid {
  if (!valid) throw Error(message);
}
function allowed(value: unknown): asserts value {
  if (!value) throw new Refused("This conversation is unavailable");
}
function trim<T>(list: T[], bytes: number) {
  while (Buffer.byteLength(JSON.stringify(list)) > bytes) list.shift();
  return list;
}
function events(r: Run): ChatMessage[] {
  const labels = {
    claim: "Pickup claimed",
    pickup: "On the way",
    reduce: "Delivery quantity changed",
    reroute: "Route updated",
    deliver: "Delivery confirmed",
    return: "Items returned",
    release: "Pickup released",
    expire: "Pickup expired",
  };
  return (r.log || []).map((e, i) => ({
    id: "event-" + i,
    time: e.time,
    text: labels[e.what] + (e.q ? " · " + e.q : ""),
    author: "",
    name: "Blanket Run",
    system: true,
  }));
}

function roomsFor(
  board: Board,
  people: People,
  sub: string,
  index: Index,
  prefs: Prefs,
  now: number,
  links: BlockList,
) {
  const me = people[sub],
    lead = me.role === "Coordinator";
  const approved = Object.keys(people).filter((id) => people[id].status === "approved");
  const blocked = new Set(links.blocks.filter(([a]) => a === sub).map(([, b]) => b));
  const all = approved.map((id) => ({
    id,
    name: people[id].name,
    role: people[id].role,
    blocked: blocked.has(id),
  }));
  const hidden = new Set(links.blocks.flatMap(([a, b]) => (a === sub ? [b] : b === sub ? [a] : [])));
  const rooms: ChatRoom[] = [];
  function add(
    id: string,
    title: string,
    kind: ChatRoom["kind"],
    members: string[],
    canSend: boolean,
    peer?: string,
    r?: Run,
  ) {
    if (!members.includes(sub)) return;
    const personal = peer && hidden.has(peer);
    const rows: ChatMessage[] = personal
      ? []
      : index.recent.filter((m) => m.room === id && !blocked.has(m.author)).map(({ room, ...m }) => m);
    if (r) rows.push(...events(r));
    rows.sort((a, b) => a.time - b.time);
    const unread = rows.filter((m) => m.author !== sub && m.time > (prefs.read[id] || 0)).length;
    rooms.push({
      id,
      title,
      kind,
      members,
      canSend: canSend && !personal,
      muted: prefs.muted.includes(id),
      unread,
      last: rows.at(-1),
      peer,
      runId: r?.id,
    });
  }
  add("group", "Group chat", "group", approved, true);
  add("announcements", "Announcements", "announcements", approved, lead);
  add(
    "volunteers",
    "Volunteers",
    "volunteers",
    approved.filter((id) => people[id].role !== "Shelter"),
    true,
  );
  for (const peer of approved) {
    if (peer === sub) continue;
    add("dm-" + hash(...[sub, peer].sort()), people[peer].name, "dm", [sub, peer], true, peer);
  }
  for (const r of board.runs) {
    if (!r.left && (r.log?.at(-1)?.time ?? 0) < now - 2 * 3600000) continue;
    const sites = new Set(
      Object.keys(r.alloc)
        .map((id) => board.needs.find((n) => n.id === id)?.site)
        .filter(Boolean),
    );
    if (!r.left) for (const d of r.drops) if (d.site && !d.street) sites.add(d.site);
    const members = approved.filter((id) => {
      const p = people[id];
      if (p.role === "Coordinator") return true;
      if (p.role === "Shelter") return !!p.site && sites.has(p.site);
      return p.name === r.who || (r.team?.joined && r.team.partner === p.name);
    });
    const names = board.sites.filter((p) => sites.has(p.id) && p.kind !== "street").map((p) => p.name);
    add("run-" + r.id, [r.who, ...names].join(" → "), "delivery", members, !!r.left, undefined, r);
  }
  return { rooms, all, blocked };
}

function compose(
  x: Extract<ChatAction, { action: "send" }>,
  room: ChatRoom,
  sub: string,
  name: string,
  time: number,
  messages: ChatMessage[],
): ChatMessage {
  requireValid(typeof x.op === "string" && /^[\w-]{8,64}$/.test(x.op));
  requireValid(typeof x.text === "string" && x.text.length <= 600, "Use up to 600 characters");
  const m: ChatMessage = { id: hash(room.id, sub, x.op), text: x.text.trim(), author: sub, name, time };
  if (x.replyTo !== undefined) {
    requireValid(
      messages.some((msg) => msg.id === x.replyTo),
      "Choose an available message",
    );
    m.replyTo = x.replyTo;
  }
  if (x.mentions !== undefined) {
    requireValid(
      Array.isArray(x.mentions) &&
        x.mentions.length <= 10 &&
        x.mentions.every((id) => room.members.includes(id)),
      "Choose up to 10 conversation members",
    );
    m.mentions = [...new Set(x.mentions)];
  }
  if (x.pin !== undefined) {
    const { lat, lng } = x.pin ?? {};
    requireValid(
      Number.isFinite(lat) &&
        lat >= -90 &&
        lat <= 90 &&
        Number.isFinite(lng) &&
        lng >= -180 &&
        lng <= 180,
      "Invalid location",
    );
    m.pin = { lat, lng };
  }
  if (x.phone !== undefined) {
    requireValid(
      room.kind === "dm" && typeof x.phone === "string" && /^(?:\+91)?\d{10}$/.test(x.phone),
      "Share an Indian phone number in a direct message only",
    );
    m.phone = x.phone;
  }
  if (x.photo !== undefined) {
    requireValid(
      typeof x.photo === "string" &&
        x.photo.length <= 24576 &&
        /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x.photo),
      "Choose a JPEG under 18 KB",
    );
    m.photo = x.photo;
  }
  requireValid(m.text || m.pin || m.phone || m.photo, "Write a message or share an attachment");
  return m;
}

// The group index contains small previews only. Full text and attachments live
// in separately bounded histories. No chat data is ever copied onto the board.
export async function chat(
  db: DynamoDBDocumentClient,
  TableName: string,
  sub: string,
  people: People,
  board: () => Promise<Board>,
  selected?: string,
  action?: ChatAction,
): Promise<ChatInbox> {
  allowed(scope.getStore()?.peopleVersion !== undefined);
  admit(people[sub]);
  requireValid(selected === undefined || typeof selected === "string");
  const self = "chat-user#" + sub;
  async function get<T>(pk: string, defaults: T): Promise<T> {
    const row = (await db.send(new GetCommand({ TableName, Key: key(pk), ConsistentRead: true }))).Item;
    return row ? (row as T) : defaults;
  }
  for (let retry = 0; retry < 6; retry++) {
    const [s, index, prefs, links] = await Promise.all([
      board(),
      get<Index>("chat", { v: 0, recent: [], reports: [] }),
      get<Prefs>(self, { v: 0, read: {}, muted: [] }),
      get<BlockList>("chat-blocks", { v: 0, blocks: [] }),
    ]);
    const now = Date.now();
    index.recent = index.recent.filter((m) => m.time > now - week);
    index.reports = index.reports.filter((r) => r.message.time > now - week);
    const { rooms, all, blocked } = roomsFor(s, people, sub, index, prefs, now, links);
    // A completed run eventually leaves the board. Don't keep its read marker forever.
    const visible = new Set(rooms.map((room) => room.id));
    for (const id of Object.keys(prefs.read)) {
      if (id.startsWith("run-") && !visible.has(id)) delete prefs.read[id];
    }
    prefs.muted = prefs.muted.filter((id) => !id.startsWith("run-") || visible.has(id));
    const room = rooms.find((r) => r.id === selected);
    if (selected !== undefined || action) allowed(room);
    const pk = "chat-room#" + selected;
    const history = room ? await get<History>(pk, { v: 0, messages: [] }) : undefined;
    let messages: ChatMessage[] = [];
    if (history && room) {
      history.messages = history.messages.filter((m) => m.time > now - week);
      messages =
        room.kind === "dm" && !room.canSend
          ? []
          : history.messages.filter((m) => !blocked.has(m.author));
      if (room.runId) messages.push(...events(s.runs.find((r) => r.id === room.runId)!));
      messages.sort((a, b) => a.time - b.time);
    }
    if (!action) {
      return {
        me: sub,
        people: all,
        rooms,
        rev: index.v + s.rev + prefs.v + links.v,
        unread: rooms.reduce((n, r) => n + (r.muted ? 0 : r.unread), 0),
        ...(room && { messages }),
        ...(people[sub].role === "Coordinator" && { reports: index.reports }),
      };
    }
    allowed(room && history);
    const writes: Writes = groupStore(db, TableName).membershipCheck();
    if (room.runId)
      writes.push({
        ConditionCheck: {
          TableName,
          Key: key("board"),
          ConditionExpression: "#d.rev = :v",
          ExpressionAttributeNames: { "#d": "data" },
          ExpressionAttributeValues: { ":v": s.rev },
        },
      });
    function put(pk: string, data: History | Prefs | Index | BlockList, ttl = false) {
      const item = {
        ...key(pk),
        ...data,
        v: data.v + 1,
        ...(ttl && { expiresAt: Math.ceil((now + week) / 1000) }),
      };
      requireValid(
        Buffer.byteLength(JSON.stringify(item)) < 375000,
        "Chat is full. Please contact the coordinator.",
      );
      writes.push({
        Put: {
          TableName,
          Item: item,
          ...(data.v
            ? { ConditionExpression: "v = :v", ExpressionAttributeValues: { ":v": data.v } }
            : { ConditionExpression: "attribute_not_exists(pk)" }),
        },
      });
    }
    switch (action.action) {
      case "send": {
        allowed(room.canSend);
        if (room.kind === "dm")
          writes.push({
            ConditionCheck: {
              TableName,
              Key: key("chat-blocks"),
              ...(links.v
                ? { ConditionExpression: "v = :v", ExpressionAttributeValues: { ":v": links.v } }
                : { ConditionExpression: "attribute_not_exists(pk)" }),
            },
          });
        const time = Math.max(now, (index.recent.at(-1)?.time || 0) + 1);
        const msg = compose(action, room, sub, people[sub].name, time, messages);
        const previous = history.messages.find((m) => m.id === msg.id);
        if (previous) {
          const fields = (m: ChatMessage) =>
            JSON.stringify([m.text, m.replyTo, m.mentions, m.pin?.lat, m.pin?.lng, m.phone, m.photo]);
          requireValid(fields(previous) === fields(msg), "Operation ID already used");
          break;
        }
        requireValid(
          index.recent.filter((m) => m.author === sub && m.time > now - 60000).length < 30,
          "Please slow down and try again shortly",
        );
        history.messages = trim([...history.messages, msg].slice(-60), 280000);
        put(pk, history, true);
        const { id, name, author, text } = msg;
        index.recent.push({
          room: room.id,
          id,
          name,
          author,
          time,
          text: text.slice(0, 120) || (msg.pin ? "Location" : msg.photo ? "Photo" : "Phone number"),
        });
        index.recent = trim(
          index.recent
            .filter((m) => m.room !== room.id || history.messages.some((h) => h.id === m.id))
            .slice(-500),
          180000,
        );
        put("chat", index, true);
        break;
      }
      case "read": {
        const m = messages.find((m) => m.id === action.message);
        requireValid(m, "Message no longer available");
        if ((prefs.read[room.id] || 0) >= m.time) break;
        prefs.read[room.id] = m.time;
        put(self, prefs);
        break;
      }
      case "mute": {
        requireValid(typeof action.value === "boolean");
        prefs.muted = prefs.muted.filter((id) => id !== room.id);
        if (action.value) prefs.muted.push(room.id);
        put(self, prefs);
        break;
      }
      case "block": {
        requireValid(
          typeof action.value === "boolean" &&
            action.person !== sub &&
            all.some((p) => p.id === action.person),
        );
        links.blocks = links.blocks.filter(([a, b]) => a !== sub || b !== action.person);
        if (action.value) links.blocks.push([sub, action.person]);
        put("chat-blocks", links);
        break;
      }
      case "report": {
        const m = messages.find((m) => m.id === action.message);
        requireValid(m && !m.system && m.author !== sub, "Select another member’s message");
        if (index.reports.some((r) => r.message.id === m.id && r.reporter === sub)) break;
        const { id, time, text, author, name } = m;
        index.reports.push({
          room: room.id,
          reporter: sub,
          message: { id, time, text: text || "Attachment", author, name },
        });
        index.reports = trim(index.reports.slice(-50), 75000);
        put("chat", index, true);
        break;
      }
      default:
        throw Error("Invalid chat action");
    }
    try {
      if (writes.some((w) => w.Put)) await db.send(new TransactWriteCommand({ TransactItems: writes }));
      return chat(db, TableName, sub, people, board, selected);
    } catch (e: any) {
      if (e.name !== "TransactionCanceledException") throw e;
      if (e.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed")
        throw new Refused("Membership changed. Refresh and retry.");
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60));
    }
  }
  throw Error("Conversation busy. Try again.");
}
