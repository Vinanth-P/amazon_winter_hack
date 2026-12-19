import assert from "node:assert/strict";
import { emptyInbox, updateInbox } from "./notifications";
import type { Board, Member, Run } from "./model";

const now = 1_800_000_000_000;
const volunteer: Member = {
  role: "Volunteer", name: "Jai", email: "jai@example.org", status: "approved", sub: "j", v: 1,
};
const run: Run = {
  id: "r", b: "b", who: "Jai", expires: now + 300001, v: 1, left: 1,
  alloc: { n: 1 }, returned: 0, drops: [],
  team: { partner: "Kai", joined: true, chat: [
    { who: "Jai", text: "Private message", time: now - 2 },
    { who: "Kai", text: "Private reply", time: now - 1 },
  ] },
};
const board: Board = {
  sites: [], points: [], events: [], rev: 1,
  bundles: [{ id: "b", point: "p", item: "Blankets", q: 1, state: "Reserved" }],
  runs: [run], needs: [{ id: "n", site: "s", item: "Blankets", q: 2, urgent: true, time: now, v: 1 }],
  offers: [{ id: "o", point: "p", item: "Blankets", q: 1, state: "Pending", due: now + 60000 }],
};
const base = { me: volunteer, board, members: [{ ...volunteer, status: "pending" as const }], positions: [], now, hi: false };
const empty = emptyInbox("test");
const kinds = (inbox: typeof empty) => inbox.history.filter(n => !n.read).map(n => n.kind).sort();
const first = updateInbox(empty, base);
assert.deepEqual(kinds(first), ["approved", "chat", "urgent"]);
assert.ok(!JSON.stringify(first).includes("Private"));
const read = { ...first, history: first.history.map(n => ({ ...n, read: true })) };
const later = updateInbox(read, { ...base, now: now + 1 });
assert.deepEqual(kinds(later), ["deadline"]);
assert.deepEqual(kinds(updateInbox(later, { ...base, now: now + 200 })), ["deadline"]);
assert.deepEqual(kinds(updateInbox(empty, { ...base, now: run.expires })), ["approved", "chat", "urgent"]);
assert.deepEqual(kinds(updateInbox(empty, { ...base, me: { ...volunteer, status: "rejected" } })), ["rejected"]);
assert.deepEqual(kinds(updateInbox(empty, { ...base, me: { ...volunteer, role: "Coordinator" } })),
  ["application", "approved", "donation"]);
board.bundles[0].state = "In transit";
run.log = [{ what: "reduce", time: now }];
assert.deepEqual(kinds(updateInbox(read, base)), ["route"]);
const shelter = { ...base, me: { ...volunteer, role: "Shelter" as const, site: "s" },
  positions: [{ runId: "r", stopId: "n", at: now, minutes: 5, lat: 0, lng: 0, accuracy: 1 }] };
assert.deepEqual(kinds(updateInbox(empty, shelter)), ["approaching", "approved"]);
assert.deepEqual(kinds(updateInbox(empty, { ...shelter, now: now + 61000 })), ["approved"]);
run.arrivedAtNeed = "n";
assert.deepEqual(kinds(updateInbox(empty, shelter)), ["approved", "arrived"]);
assert.deepEqual(kinds(updateInbox(empty, { ...shelter, me: { ...shelter.me, site: "other" } })), ["approved"]);
