import assert from "node:assert/strict";
import { counts, get, type Board } from "./model";

// Read only the JSON returned on stdout. SAM runtime logs stay on stderr.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const response = JSON.parse(input.replace(/^\uFEFF/, ""));
assert.equal(response.statusCode, 200, "SAM /board request failed");
const board: Board = JSON.parse(response.body);
const expected = process.env.RECEIPT_ID?.toLowerCase();
const run = board.runs.find((r) =>
  expected
    ? r.id === expected
    : r.drops.length === 2 && get(board.bundles, r.b).item === "Blankets",
);
assert(run, "Complete the 4 + 6 demo before checking its receipt.");
const bundle = get(board.bundles, run.b);
assert.equal(bundle.item, "Blankets");
assert.equal(bundle.q, 10);
assert.equal(bundle.state, "Closed");
assert.equal(run.left, 0);
assert.equal(run.returned, 0);
assert.equal(run.drops.length, 2);
assert.deepEqual(Object.fromEntries(run.drops.map((d) => [d.name, d.q])), {
  "Paharganj Shelter": 4,
  "Yamuna Night Shelter": 6,
});
const [available, reserved, transit, delivered, total] = counts(board);
assert.equal(available + reserved + transit + delivered, total);
console.log("HTTP", response.statusCode, " |  Board revision", board.rev);
console.log("Receipt", run.id.slice(0, 8).toUpperCase(), " | ", run.who);
for (const d of run.drops) console.log(d.name.padEnd(23), d.q, "received");
console.log("Total received          10 blankets");
console.log(
  "Ledger",
  [available, reserved, transit, delivered].join(" + "),
  "=",
  total,
);
console.log("PASS  Both handoffs verified in the SAM response");
