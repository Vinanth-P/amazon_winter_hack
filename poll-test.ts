import assert from "node:assert/strict";
import { poll } from "./poll";

// Drive the browser timer by hand, including a write during a slow read.
const doc = Object.assign(new EventTarget(), { hidden: false });
let next: (() => Promise<void>) | undefined, delay = 0;
const win = Object.assign(new EventTarget(), {
  setTimeout(fn: () => Promise<void>, ms: number) {
    next = fn;
    delay = ms;
    return 1;
  },
  clearTimeout() { next = undefined; },
});
Object.assign(globalThis, { document: doc, window: win });
try {
  let calls = 0, release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const feed = poll(async () => {
    calls++;
    if (calls === 1) return slow;
    if (calls >= 2 && calls <= 5) return false as const;
  }, 2000);
  const edits = [feed.refresh(), feed.refresh()];
  assert.equal(calls, 1);
  assert.equal(next, undefined);
  release();
  await Promise.all(edits);
  assert.equal(calls, 2);
  assert(delay >= 3600 && delay <= 4400);
  await feed.refresh();
  assert(delay >= 7200 && delay <= 8800);
  await feed.refresh();
  assert(delay >= 7200 && delay <= 8800);
  win.dispatchEvent(new Event("online"));
  assert.equal(delay, 0);
  await feed.refresh();
  assert(delay >= 3600 && delay <= 4400);
  await feed.refresh();
  assert(delay >= 1500 && delay <= 2200);
  doc.hidden = true;
  await feed.refresh();
  assert(delay >= 10000);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(delay, 0);
  feed.stop();
  win.dispatchEvent(new Event("online"));
  assert.equal(next, undefined);
  console.log("PASS serial polling, post-write refresh, backoff, hidden tabs and cleanup");
} finally {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "document");
}
