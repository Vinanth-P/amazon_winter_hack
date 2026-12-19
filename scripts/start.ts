// Isolate the persistent walkthrough from browser tests that reset the QA board.
import { spawnSync } from "node:child_process";

const port = "18145";
const result = spawnSync(
  "docker",
  ["compose", "-p", "blanket-preview", "up", "-d", "--wait", "dynamodb"],
  {
    env: { ...process.env, BR_DB_PORT: port, BR_DB_VOLUME: "br-preview-data" },
    stdio: "inherit",
    windowsHide: true,
  },
);
if (result.error || result.status !== 0) {
  console.error("Start Docker with Linux containers and try npm start again.");
  process.exit(1);
}
process.env.DB_URL = "http://127.0.0.1:" + port;
process.env.TABLE = process.env.SEED === "empty" ? "BlanketGroupPreview" : "BlanketPreview";
process.env.AWS_SAM_LOCAL = "true";
process.env.PORT = "5188";
process.env.COGNITO_LOCAL_PORT = "9245";
process.env.LOCATION ||= "fixture";
process.env.MAPS ||= process.env.LOCATION === "amazon" ? "amazon" : "osm";
await import("./dev-local");
