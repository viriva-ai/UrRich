import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const composeArguments = ["compose", "-f", "compose.production-smoke.yaml"];

try {
  run("docker", [...composeArguments, "config", "--quiet"]);
  run("docker", [...composeArguments, "up", "--build", "--wait"]);

  await assertStatus("frontend", "http://127.0.0.1:3000/health", 200);
  const homepage = requestFromContainer(
    "frontend",
    "http://127.0.0.1:3000/",
  ).body;
  assert.match(homepage, /Urrich/);
  assert.match(homepage, /Kiteframe/);

  const previewResponse = requestFromContainer(
    "frontend",
    "http://127.0.0.1:3000/api/listings/preview",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        destination: "https://local-product.example/path?campaign=smoke#top",
      }),
    },
  );
  assert.equal(previewResponse.status, 200);
  const preview = JSON.parse(previewResponse.body);
  assert.equal(
    preview.preview?.canonicalUrl,
    "https://local-product.example/path",
  );

  await assertStatus("backend", "http://127.0.0.1:4000/health", 200);
  await assertStatus("backend", "http://127.0.0.1:4000/v1/board", 400);
  await assertStatus(
    "backend",
    "http://127.0.0.1:4000/v1/board",
    200,
    { headers: { "x-forwarded-proto": "https" } },
  );

  for (const service of ["backend", "frontend"]) {
    const containerId = capture("docker", [
      ...composeArguments,
      "ps",
      "-q",
      service,
    ]).trim();
    assert.ok(containerId);
    assert.equal(
      capture("docker", ["inspect", "--format", "{{.Config.User}}", containerId]).trim(),
      "node",
    );
    assert.equal(
      capture("docker", [
        "inspect",
        "--format",
        "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}",
        containerId,
      ]).trim(),
      "healthy",
    );
  }

  console.log("\nProduction container smoke passed");
  console.log("- frontend and backend health checks returned 200");
  console.log("- Urrich and sample listings rendered from the production image");
  console.log("- metadata preview stayed deterministic and local");
  console.log("- backend rejected HTTP and accepted the simulated ALB HTTPS hop");
  console.log("- both application containers ran healthy as the node user\n");
} finally {
  run("docker", [...composeArguments, "down", "--remove-orphans"], false);
}

async function assertStatus(service, url, expectedStatus, init = {}) {
  const response = requestFromContainer(service, url, init);
  assert.equal(response.status, expectedStatus, `${url} returned ${response.status}`);
}

function requestFromContainer(service, url, init = {}) {
  const script = `
    const [url, encodedInit] = process.argv.slice(1);
    const init = JSON.parse(Buffer.from(encodedInit, "base64url").toString("utf8"));
    init.signal = AbortSignal.timeout(5000);
    fetch(url, init).then(async response => {
      process.stdout.write(JSON.stringify({ status: response.status, body: await response.text() }));
    }).catch(error => {
      console.error(error);
      process.exit(1);
    });
  `;
  const encodedInit = Buffer.from(JSON.stringify(init)).toString("base64url");
  return JSON.parse(
    capture("docker", [
      ...composeArguments,
      "exec",
      "-T",
      service,
      "node",
      "-e",
      script,
      url,
      encodedInit,
    ]),
  );
}

function run(command, arguments_, throwOnFailure = true) {
  const result = spawnSync(command, arguments_, {
    stdio: "inherit",
    timeout: 15 * 60 * 1_000,
  });
  if (throwOnFailure && result.status !== 0) {
    throw new Error(`${command} ${arguments_.join(" ")} failed.`);
  }
  return result;
}

function capture(command, arguments_) {
  const result = spawnSync(command, arguments_, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || `${command} failed.`);
  }
  return result.stdout;
}