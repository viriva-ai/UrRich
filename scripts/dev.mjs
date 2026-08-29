import { spawn } from "node:child_process";

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const children = [
  spawn(npmCommand, ["run", "dev", "--workspace", "Backend"], {
    stdio: "inherit",
    env: process.env,
  }),
  spawn(npmCommand, ["run", "dev", "--workspace", "frontend"], {
    stdio: "inherit",
    env: process.env,
  }),
];

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}

for (const child of children) {
  child.on("error", (error) => {
    console.error("Failed to start a development process:", error.message);
    shutdown("SIGTERM");
    process.exitCode = 1;
  });

  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      shutdown("SIGTERM");
      process.exitCode = code ?? (signal ? 1 : 0);
    }
  });
}