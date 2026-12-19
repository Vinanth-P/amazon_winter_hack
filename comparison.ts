import { apply } from "./engine";
import { people, seed } from "./model";

// Deterministic sensitivity analysis. Each pair starts from a fresh board.
// A message is visible at its arrival time, including a tie.
export function comparePickups(delaySeconds: number) {
  if (!Number.isFinite(delaySeconds) || delaySeconds < 0)
    throw Error("Invalid delay");
  return Array.from({ length: 11 }, (_, gap) => {
    const board = seed();
    const requests = [
      { who: "Aarav", at: 0 },
      { who: "Meera", at: gap },
    ];
    const posts: number[] = [];
    let approved: string | undefined;
    const authorized: string[] = [];
    for (const { who, at } of requests) {
      if (!posts.some((arrival) => arrival <= at))
        posts.push(at + delaySeconds);
      // A single coordinator processes the two bids in order.
      if (!approved) {
        approved = who;
        authorized.push(who);
      }
      try {
        apply(
          board,
          "/bundles/b0/claim",
          { role: "Volunteer", who, op: "trial-" + who, need: "n0" },
          at * 1000,
          people,
        );
      } catch (e) {
        if (!(e instanceof Error && e.message.startsWith("Already claimed")))
          throw e;
      }
    }
    return {
      gap,
      chat: posts.length,
      approval: authorized.length,
      dispatch: board.runs.filter((r) => r.b === "b0" && r.left > 0).length,
    };
  });
}
