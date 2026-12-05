import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const [, , envFileName, ...cmdArgs] = process.argv;

if (!envFileName || cmdArgs.length === 0) {
  console.error("Usage: node scripts/run-with-env.mjs <env-file> <command...>");
  process.exit(1);
}

const envPath = path.resolve(process.cwd(), envFileName);
if (!fs.existsSync(envPath)) {
  console.error(`Env file not found: ${envPath}`);
  process.exit(1);
}

const content = fs.readFileSync(envPath, "utf8");
const loadedEnv = { ...process.env };

for (const rawLine of content.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#")) continue;

  const eqIdx = line.indexOf("=");
  if (eqIdx === -1) continue;

  const key = line.slice(0, eqIdx).trim();
  let val = line.slice(eqIdx + 1).trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1);
  }
  loadedEnv[key] = val;
}

console.log(
  `[env] Loaded ${envFileName} (project=${loadedEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "default"}, cashfree=${loadedEnv.CASHFREE_ENV || "unset"})`
);

const [cmd, ...args] = cmdArgs;
const child = spawn(cmd, args, {
  stdio: "inherit",
  env: loadedEnv,
  shell: process.platform === "win32",
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
