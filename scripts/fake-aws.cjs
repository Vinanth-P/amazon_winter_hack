const fs = require("node:fs");
const path = require("node:path");

const asExe = path.basename(process.execPath).toLowerCase().startsWith("aws");
if (asExe || require.main === module) {
  const args = asExe
    ? [path.basename(process.argv[1]), ...process.argv.slice(2)]
    : process.argv.slice(2);
  const dir = process.env.FAKE_AWS;
  const answers = JSON.parse(
    fs.readFileSync(path.join(dir, "answers.json"), "utf8"),
  );
  const log = path.join(dir, "calls.jsonl");
  const call = { args };
  for (const a of args) {
    if (a.startsWith("file://"))
      call.input = JSON.parse(fs.readFileSync(a.slice(7), "utf8"));
    if (a.startsWith("fileb://")) {
      call.file = path.join(dir, fs.readdirSync(dir).length + ".bin");
      fs.copyFileSync(a.slice(8), call.file);
    }
  }
  const op = args[0] + " " + args[1];
  const seen = fs.existsSync(log)
    ? fs
        .readFileSync(log, "utf8")
        .split("\n")
        .filter((l) => l && JSON.parse(l).args.slice(0, 2).join(" ") === op)
        .length
    : 0;
  fs.appendFileSync(log, JSON.stringify(call) + "\n");
  const answer = Array.isArray(answers[op])
    ? answers[op][Math.min(seen, answers[op].length - 1)]
    : answers[op];
  if (answer === undefined) {
    fs.writeSync(2, "fake aws has no answer for " + op + "\n");
    process.exit(1);
  }
  if (answer && answer.error) {
    fs.writeSync(
      2,
      "\nAn error occurred (" +
        answer.error +
        ") when calling the " +
        args[1] +
        " operation: recorded\n",
    );
    process.exit(254);
  }
  if (answer !== null) fs.writeSync(1, JSON.stringify(answer));
  process.exit(0);
}
