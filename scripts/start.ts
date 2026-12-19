// Isolate the persistent walkthrough from browser tests that reset the QA board.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { emails } from "../auth";

const port = "18145";
const realEmail = process.argv.includes("--real-email");
const settings = ".env.cognito-preview.json";
if (realEmail && !existsSync(settings)) {
  throw Error("Configure a Cognito preview with npm run auth:setup -- --local-email first.");
}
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
if (realEmail) {
  const cfg = JSON.parse(readFileSync(settings, "utf8"));
  if (!cfg.userPoolId || !cfg.clientId || !cfg.region || !cfg.userPoolId.startsWith(cfg.region + "_"))
    throw Error("Invalid Cognito preview configuration.");
  process.env.TABLE = "BlanketEmailPreview";
  process.env.SEED = "empty";
  process.env.COORDINATORS = emails(process.env.COORDINATORS ??
    (existsSync("coordinators.txt") ? readFileSync("coordinators.txt", "utf8") : "")).join(",");
  process.env.COGNITO_USER_POOL_ID = cfg.userPoolId;
  process.env.COGNITO_CLIENT_ID = process.env.VITE_SIGNUP_CLIENT_ID = cfg.clientId;
  process.env.VITE_SIGNUP_REGION = cfg.region;
  process.env.VITE_COGNITO_ENDPOINT = "";
  process.env.VITE_EMPTY_BOARD = "1";
  if (process.env.LOCATION === "fixture") process.env.VITE_DEMO_ROUTES = "1";
  console.log("Real email verification via Cognito · local board only");
  await import("../dev");
} else {
  await import("./dev-local");
}
