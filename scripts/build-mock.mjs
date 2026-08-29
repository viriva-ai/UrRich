import { spawn } from "node:child_process";

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const child = spawn(npmCommand, ["run", "build", "--workspaces", "--if-present"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATA_SOURCE: "mock",
  },
});

child.on("error", (error) => {
  console.error("Failed to start the mock build:", error.message);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});