#!/usr/bin/env node
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const HOST = "127.0.0.1";
const CHROME_PATHS = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

let preview;
let activeChild;
let interrupted = false;

function stopGroup(child, signal) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function stopPreview() {
  const child = preview;
  preview = undefined;
  stopGroup(child, "SIGTERM");
}

function interrupt(signal, code) {
  if (interrupted) return;
  interrupted = true;
  process.exitCode = code;
  stopGroup(activeChild, signal);
  stopPreview();
}

process.on("SIGINT", () => interrupt("SIGINT", 130));
process.on("SIGTERM", () => interrupt("SIGTERM", 143));

function findChrome() {
  const configured = process.env.CHROME;
  if (configured !== undefined) {
    if (!existsSync(configured)) throw new Error("The path set in CHROME does not exist.");
    return configured;
  }
  const chrome = CHROME_PATHS.find((path) => existsSync(path));
  if (!chrome) throw new Error("Chrome or Chromium was not found. Set CHROME to its executable path.");
  return chrome;
}

async function reservePort(port) {
  const server = createServer();
  server.listen(port, HOST);
  await once(server, "listening");
  const boundPort = server.address().port;
  const closed = once(server, "close");
  server.close();
  await closed;
  return boundPort;
}

async function run(command, args, env = process.env) {
  activeChild = spawn(command, args, { detached: true, stdio: "inherit", env });
  try {
    const [code] = await once(activeChild, "exit");
    return code ?? 1;
  } finally {
    activeChild = undefined;
  }
}

async function waitForPreview(child, url) {
  let launchError;
  child.once("error", (error) => { launchError = error; });
  const deadline = Date.now() + 60_000;
  while (!interrupted && Date.now() < deadline) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(1_000),
    }).catch(() => undefined);
    await response?.body?.cancel();
    if (launchError) throw new Error(`Could not start Vite preview: ${launchError.message}`);
    if (!interrupted && (child.exitCode !== null || child.signalCode !== null)) {
      throw new Error(`Vite preview exited before becoming ready (${child.exitCode ?? child.signalCode}).`);
    }
    if (response?.status === 200) return;
    await delay(250);
  }
  if (!interrupted) throw new Error(`Vite preview did not return HTTP 200 at ${url} within 60 seconds.`);
}

async function main() {
  const duration = process.argv[2] ?? process.env.FUZZ_DURATION ?? "90s";
  if (!/^\d+(s|m)$/.test(duration)) {
    throw new Error("Fuzz duration must be an integer followed by s or m (for example, 45s or 2m).");
  }
  const portOverride = process.env.FUZZ_PORT;
  const requestedPort = portOverride === undefined ? 0 : Number(portOverride);
  if (portOverride !== undefined && (!/^\d+$/.test(portOverride) || requestedPort < 1 || requestedPort > 65535)) {
    throw new Error("FUZZ_PORT must be an integer from 1 to 65535.");
  }
  const chrome = findChrome();
  const skipBuild = process.env.FUZZ_SKIP_BUILD === "1" && statSync("dist", { throwIfNoEntry: false })?.isDirectory();
  if (!skipBuild) {
    const code = await run("npx", ["vite", "build"]);
    if (interrupted) return;
    if (code !== 0) throw new Error(`Vite build failed with exit code ${code}.`);
  }

  const port = await reservePort(requestedPort);
  if (interrupted) return;
  const url = `http://${HOST}:${port}/`;
  preview = spawn("node_modules/.bin/vite", [
    "preview", "--host", HOST, "--port", String(port), "--strictPort",
  ], { detached: true, stdio: "inherit" });
  await waitForPreview(preview, url);
  if (interrupted) return;

  mkdirSync("fuzz-out", { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputDir = mkdtempSync(`fuzz-out/${timestamp}-`);
  console.log(`Bombadil traces: ${outputDir}/`);
  const code = await run("node_modules/.bin/bombadil", [
    "browser", "fuzz", "--headless", "--time-limit-fuzz", duration, "--time-limit-run", "30s",
    "--output-path", `${outputDir}/trace.bin`, url, "fuzz/properties.ts",
  ], { ...process.env, CHROME: chrome });
  if (!interrupted) process.exitCode = code;
}

try {
  await main();
} catch (error) {
  if (!interrupted) {
    console.error(`Fuzz: ${error.message}`);
    process.exitCode = 1;
  }
} finally {
  stopPreview();
}
