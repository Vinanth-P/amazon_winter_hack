import { writeFileSync } from "node:fs";
import { amazon, route, suggest, reverse, useAsk, type Op } from "../location";
import { seed } from "../model";

const calls: { op: Op; input: unknown; output: unknown }[] = [];
useAsk(async (op, input) => {
  const output = await amazon(op, input);
  calls.push({ op, input, output });
  return output;
});
const s = seed(),
  [hub, , rajendra] = s.points,
  [paharganj, yamuna] = s.sites;
await route(hub, [paharganj], "car")[0];
await route(hub, [paharganj], "scooter")[0];
await route(rajendra, [paharganj, yamuna], "car")[0];
await suggest("Lajpat Nagar")[0];
await reverse(paharganj)[0];
writeFileSync(
  "fixtures/location.json",
  JSON.stringify(
    {
      recorded: new Date().toISOString(),
      region: process.env.LOCATION_REGION || "ap-south-1",
      calls,
    },
    null,
    1,
  ) + "\n",
);
console.log(calls.length + " Amazon Location calls recorded");
