/**
 * Runs the Phuket Smart Bus server and worker on the Mac Studio and watches both.
 *
 * launchd starts this with node, not bash: macOS does not let a background
 * /bin/bash read the external drive (exit code 126), and node already may.
 * Everything it writes stays on the 7 TB drive, next to this file. If the drive
 * is not mounted this file is not there either, so launchd tries again each minute.
 */
import { spawn } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, statSync, truncateSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const logs = join(root, "studio-logs");
const LOG_LIMIT = 20_000_000;

const built = join(root, "dist/server/server");
if (!existsSync(join(built, "studio-index.mjs"))) {
  console.error("Not built yet. Run: npm run build");
  process.exit(1);
}
mkdirSync(logs, { recursive: true });
mkdirSync(join(root, "studio-data"), { recursive: true });
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: process.env.PORT || "3001",
  // This Mac only. Read the security note in docs/STUDIO.md before changing it.
  HOST: process.env.HOST || "127.0.0.1",
  // The drive can stall for minutes. The built pages are answered from memory.
  PAGES_IN_MEMORY: "1",
  // Stop and try again rather than run without the database.
  REQUIRE_DATABASE: "1",
  PKSB_DB_PATH: join(root, "studio-data/pksb.sqlite3")
};

const children = new Map();

const waiting = new Map();
/**
 * Writes a program's log here, in the background. A program that wrote its own
 * stopped for each line until the drive answered, and every page waited with it.
 */
async function keep(name, text) {
  const queue = waiting.get(name);
  if (queue) {
    // Never let a stalled drive fill the memory.
    if (queue.length < 20_000) queue.push(text);
    return;
  }
  const file = join(logs, `${name}.log`);
  let next = [text];
  while (next.length) {
    waiting.set(name, []);
    await appendFile(file, Buffer.concat(next)).catch(() => {}); // A lost log line must never stop the buses.
    next = waiting.get(name);
  }
  waiting.delete(name);
}

/** Starts one program, and starts it again two seconds after it stops. One that keeps failing waits longer each time, up to a minute. */
function run(name, file, wait = 2_000) {
  const startedAt = Date.now();
  const child = spawn(process.execPath, [join(built, file)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (text) => keep(name, text));
  child.stderr.on("data", (text) => keep(name, text));
  children.set(name, child);
  child.on("exit", (code, signal) => {
    if (stopping) return;
    const next = Date.now() - startedAt > 60_000 ? 2_000 : wait;
    note(`${name} stopped (${signal ?? code}). Starting it again in ${next / 1_000} s.`);
    setTimeout(() => { if (!stopping) run(name, file, Math.min(next * 2, 60_000)); }, next);
  });
}

function note(text) {
  appendFileSync(join(logs, "starter.log"), `${new Date().toISOString()} ${text}\n`);
}

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  note("Asked to stop.");
  for (const child of children.values()) child.kill("SIGTERM");
  setTimeout(() => process.exit(0), 2_000);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

note("Starting.");
// One file each: the drive is slow, and the unbundled server reads hundreds.
run("worker", "studio-worker.mjs");
run("web", "studio-index.mjs");

// One old copy of each log is kept, so the logs never pass about 80 MB.
setInterval(() => {
  for (const name of ["web", "worker"]) {
    const file = join(logs, `${name}.log`);
    if (existsSync(file) && statSync(file).size > LOG_LIMIT) {
      copyFileSync(file, `${file}.1`);
      truncateSync(file);
    }
  }
}, 60_000);
