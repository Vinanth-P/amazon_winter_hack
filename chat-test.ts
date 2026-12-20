import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ChatInbox } from "./chat-types";

assert.match(process.env.DB_URL || "http://127.0.0.1:18141", /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
process.env.AWS_SAM_LOCAL = "true";
process.env.TABLE = "BlanketChatTests";
const { handler, init } = await import("./api");
const { useVerifier } = await import("./auth");
const { useAsk, recorded } = await import("./location");
useAsk(recorded);
useVerifier({
  async verify(sub) {
    return { sub, name: sub, email: sub + "@example.com", verified: true };
  },
  cacheJwks() {},
});
await init();
async function call(path: string, user: string, data?: object, status = 200, room?: string) {
  const r = await handler({
    rawPath: "/api" + path,
    httpMethod: data ? "POST" : "GET",
    headers: user ? { authorization: "Bearer " + user } : {},
    queryStringParameters: room ? { room } : {},
    body: data && JSON.stringify({ op: randomUUID(), ...data }),
  });
  assert.equal(r.statusCode, status, [path, user, r.statusCode, r.body.slice(0, 200)].join(" "));
  return JSON.parse(r.body);
}
const a = "/g/" + (await call("/groups", "lead", { name: "Test chat" })).id;
const b = "/g/" + (await call("/groups", "lead", { name: "Other" })).id;
const chat = (u: string, room?: string, action?: object, status = 200): Promise<ChatInbox> =>
  call(a + "/chat", u, action && { room, ...action }, status, room);
const { code } = await call(a + "/invites", "lead", { hours: 1 });
await call(a + "/places", "lead", {
  kind: "point",
  name: "Desk",
  hours: "Daily",
  placeId: "fixture-karol",
});
await call(a + "/places", "lead", {
  kind: "shelter",
  name: "Shelter",
  hours: "Daily",
  placeId: "fixture-paharganj",
});
const board = await call(a + "/board", "");
const site = board.sites[0].id;
for (const u of ["v", "staff", "partner", "other"]) {
  const role = u === "staff" ? "Shelter" : "Volunteer";
  await call("/groups/join", u, { code, role, shelter: "Shelter" });
  await chat(u, undefined, undefined, 403);
  await call(a + "/people/" + u, "lead", {
    status: "approved",
    role,
    v: 0,
    site: role === "Shelter" ? site : undefined,
  });
}
await chat("", undefined, undefined, 401);
await chat("staff", "volunteers", undefined, 403);
await chat("v", "announcements", { action: "send", text: "No" }, 403);
await chat("lead", "announcements", { action: "send", text: "Check in" });
const group = await chat("v", "group", {
  action: "send",
  text: "Please help",
  mentions: ["staff"],
  pin: { lat: 28, lng: 77 },
});
const first = group.messages!.at(-1)!;
assert.equal(first.mentions![0], "staff");
assert.deepEqual(first.pin, { lat: 28, lng: 77 });
await chat("lead", "group", { action: "send", text: "ok", replyTo: first.id });
assert(!JSON.stringify(await call(b + "/chat", "lead")).includes("Please help"));
assert(!JSON.stringify(group).includes("@example"));
await chat("v", "group", { action: "send", text: "x", pin: { lat: 91, lng: 0 } }, 409);
await chat("v", "group", { action: "send", text: "x", mentions: ["outsider"] }, 409);
await chat("v", "group", { action: "send", text: "", phone: "9123456789" }, 409);
await chat("v", "group", { action: "send", text: "", photo: "data:text/html;base64,AAAA" }, 409);
console.log(
  "PASS group isolation, approved members, volunteer channel, announcements, pins, mentions and attachments",
);
const dm = group.rooms.find((r) => r.peer === "staff")!.id;
const op = randomUUID();
await Promise.all(
  ["a", "b", "b"].map((k) =>
    chat("v", dm, { action: "send", text: "Private " + k, op: op + k, phone: "+919123456789" }),
  ),
);
const received = await chat("staff", dm);
await chat("v", dm, { action: "send", text: "Incorrect replay", op: op + "a" }, 409);
assert.equal(received.messages!.length, 2);
assert.equal(received.messages![0].phone, "+919123456789");
assert.equal(received.rooms.find((r) => r.id === dm)!.unread, 2);
await chat("lead", dm, undefined, 403);
await chat("partner", dm, { action: "send", text: "private" }, 403);
assert(!JSON.stringify(await call(a + "/board", "")).includes("Private"));
assert(!JSON.stringify(await chat("lead")).includes("Private"));
const muted = await chat("staff", dm, { action: "mute", value: true });
assert.equal(muted.unread, received.unread - 2);
const message = received.messages!.at(-1)!.id;
const seen = await chat("staff", dm, { action: "read", message });
assert.equal(seen.rooms.find((r) => r.id === dm)!.unread, 0);
await chat("staff", dm, { action: "report", message });
const reports = (await chat("lead")).reports!;
assert.equal(reports[0].message.id, message);
assert.equal(reports[0].message.phone, undefined);
assert.equal((await chat("v")).reports, undefined);
await chat("staff", dm, { action: "block", person: "v", value: true });
const signal = (user: string, data?: object, status = 200) => call(a + "/calls", user, data, status);
const offer = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const dial = { action: "dial", peer: "staff", sdp: offer };
await signal("v", dial, 403);
assert.deepEqual((await chat("v", dm)).messages, []);
await chat("v", dm, { action: "send", text: "blocked" }, 403);
assert(!(await chat("staff", "group")).messages!.some((m) => m.author === "v"));
await chat("staff", dm, { action: "block", person: "v", value: false });
await signal("v", { ...dial, sdp: offer + "m=video 9 RTP/AVP 99\r\n" }, 403);
const line = await signal("v", dial);
assert.equal((await signal("staff")).offer, offer);
assert.deepEqual(await signal("lead"), {});
await signal("partner", { action: "answer", id: line.id, sdp: offer }, 403);
await signal("staff", { action: "answer", id: line.id, sdp: offer + "a=sendrecv\r\n" });
assert.equal((await signal("v")).answer, offer + "a=sendrecv\r\n");
await signal("v", { action: "end", id: line.id });
assert.deepEqual(await signal("v"), {});
assert.deepEqual(await signal("staff"), {});
console.log("PASS audio-only negotiation, blocked calls, caller isolation and hang-up");
console.log("PASS DM isolation, concurrent sends, deduplication, unread, mute, report, block");
const gift = randomUUID();
await call(a + "/donations", "lead", { op: gift, item: "Blankets", q: 4, point: board.points[0].id });
const need = await call(a + "/requests", "staff", { item: "Blankets", q: 4 });
const claim = await call(a + "/bundles/" + gift + "/claim", "v", { need: need.op });
const id = (await chat("staff")).rooms.find((r) => r.runId === claim.op)!.id;
const path = a + "/runs/" + claim.op;
await chat("staff", id, { action: "send", text: "Side gate" });
assert.equal((await chat("v", id)).messages!.at(-1)!.text, "Side gate");
await call(path + "/team", "v", { intent: "invite", partner: "partner" });
await chat("partner", id, undefined, 403);
await call(path + "/team", "partner", { intent: "join" });
await chat("partner", id, { action: "send", text: "Joined" });
await chat("other", id, undefined, 403);
await call(path + "/pickup", "v", { v: 1 });
await call(path + "/deliver", "staff", { v: 2, need: need.op });
assert.match((await chat("staff", id)).messages!.at(-1)!.text, /Delivery confirmed/);
await chat("lead", id, { action: "send", text: "Closed" }, 403);
await call(a + "/people/v", "lead", { role: "Volunteer", status: "suspended", v: 1 });
await chat("v", dm, undefined, 403);
console.log("PASS automatic room, solo carrier, assigned shelter, joined partner, handoff, suspension");
const realNow = Date.now;
try {
  const time = realNow();
  Date.now = () => time + 8 * 86400000;
  assert.deepEqual((await chat("lead", "group")).messages, []);
  assert.deepEqual((await chat("lead")).reports, []);
  await chat("lead", id, undefined, 403);
} finally {
  Date.now = realNow;
}
console.log("PASS old messages and reports hidden, delivery room expires");
