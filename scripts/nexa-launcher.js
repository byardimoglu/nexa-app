const net = require("net");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const ROOT = (() => {
  // When packaged with `pkg`, __dirname points to a virtual /snapshot path.
  // We want the real project root on disk.
  if (process.pkg) {
    // Expected layout: <root>\dist\nexa-local.exe
    return path.resolve(path.dirname(process.execPath), "..");
  }
  return path.resolve(__dirname, "..");
})();
const DEFAULT_URL = process.env.NEXA_URL || "http://localhost:3000";

function system32Path(exeName) {
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  return path.join(systemRoot, "System32", exeName);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPortOpen({ host = "127.0.0.1", port, timeoutMs = 750 }) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;

    const finish = (result) => {
      if (done) return;
      done = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));

    socket.connect(port, host);
  });
}

function openBrowser(url) {
  // From a packaged EXE, detached `cmd start` can be flaky.
  // Use a few Windows-native strategies, synchronously.
  try {
    const r1 = spawnSync(system32Path("explorer.exe"), [url], {
      cwd: ROOT,
      stdio: "ignore",
      windowsHide: true,
    });
    if (r1.status === 0) return;
  } catch {
    // ignore
  }

  try {
    const r2 = spawnSync(system32Path("cmd.exe"), ["/c", "start", '""', url], {
      cwd: ROOT,
      stdio: "ignore",
      windowsHide: true,
    });
    if (r2.status === 0) return;
  } catch {
    // ignore
  }

  try {
    // Fallback that usually works even when shell associations are weird.
    spawnSync(
      system32Path("WindowsPowerShell\\v1.0\\powershell.exe"),
      ["-NoProfile", "-Command", `Start-Process ${JSON.stringify(url)}`],
      {
        cwd: ROOT,
        stdio: "ignore",
        windowsHide: true,
      }
    );
  } catch {
    // ignore
  }
}

async function waitForListening({ port, tries, delayMs }) {
  for (let i = 0; i < tries; i++) {
    // eslint-disable-next-line no-await-in-loop
    const open = await isPortOpen({ port });
    if (open) return true;
    // eslint-disable-next-line no-await-in-loop
    await sleep(delayMs);
  }
  return false;
}

function runStartLocal(mode) {
  const ps1 = path.join(ROOT, "scripts", "start-local.ps1");
  return new Promise((resolve) => {
    const child = spawn(
      system32Path("WindowsPowerShell\\v1.0\\powershell.exe"),
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        ps1,
        "-Mode",
        mode,
      ],
      {
        cwd: ROOT,
        windowsHide: true,
        stdio: "inherit",
      }
    );

    child.on("exit", (code) => resolve(typeof code === "number" ? code : 1));
    child.on("error", () => resolve(1));
  });
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const port = 3000;

  // Always try prod first; start-local.ps1 will no-op if already running,
  // or restart if it detects a stale build.
  if (!args.has("--dev")) {
    await runStartLocal("prod");
    if (await waitForListening({ port, tries: 60, delayMs: 1000 })) {
      openBrowser(DEFAULT_URL);
      return;
    }
  }

  await runStartLocal("dev");
  if (await waitForListening({ port, tries: 60, delayMs: 1000 })) {
    openBrowser(DEFAULT_URL);
    return;
  }

  // Last attempt: open anyway (user will see the error page), but exit non-zero.
  openBrowser(DEFAULT_URL);
  process.exitCode = 1;
}

main().catch(() => {
  try {
    openBrowser(DEFAULT_URL);
  } finally {
    process.exitCode = 1;
  }
});
