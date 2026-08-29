import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const temporaryDirectory = await mkdtemp(join(tmpdir(), "urrich-deploy-sim-"));
const binaryDirectory = join(temporaryDirectory, "bin");
const callLog = join(temporaryDirectory, "calls.log");
const environmentFile = join(temporaryDirectory, "deploy.env");

try {
  await mkdir(binaryDirectory);
  await writeExecutable(join(binaryDirectory, "aws"), awsStub());
  await writeExecutable(join(binaryDirectory, "docker"), commandStub("docker"));
  await writeExecutable(join(binaryDirectory, "dig"), digStub());
  await writeExecutable(join(binaryDirectory, "curl"), commandStub("curl"));
  await writeFile(callLog, "", "utf8");
  await writeFile(
    environmentFile,
    `AWS_PROFILE=
  AWS_ACCESS_KEY_ID=AKIALOCALSIMULATE00
  AWS_SECRET_ACCESS_KEY=local-aws-secret-access-key-1234567890
  AWS_SESSION_TOKEN=
AWS_REGION=us-east-1
DOMAIN=urrich.lol
ENVIRONMENT_NAME=urrich-prod
APP_NAME=Urrich
COMPANY_LEGAL_NAME='Local Simulation Pvt Ltd'
SUPPORT_EMAIL=support@urrich.lol
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_local_simulation
RAZORPAY_KEY_SECRET=local-key-secret-123
RAZORPAY_WEBHOOK_SECRET=local-webhook-secret-456
ADMIN_SECRET=local-admin-secret-789-at-least-32-characters
DB_NAME=urrich
DB_MASTER_USERNAME=urrich_admin
DB_INSTANCE_CLASS=db.t4g.micro
DB_MULTI_AZ=false
DB_DELETION_PROTECTION=true
DESIRED_COUNT=1
IMAGE_TAG=local-simulation
TARGET_PLATFORM=linux/amd64
SKIP_INSTALL=true
SKIP_LOCAL_CHECK=true
SKIP_BUILD=true
SKIP_MIGRATION=false
RUN_POST_DEPLOY_SMOKE=true
`,
    { mode: 0o600 },
  );
  await chmod(environmentFile, 0o600);

  const awsProbe = spawnSync(join(binaryDirectory, "aws"), ["--version"], {
    encoding: "utf8",
    env: {
      ...process.env,
      DEPLOY_SIM_LOG: callLog,
      PATH: `${binaryDirectory}:${process.env.PATH ?? ""}`,
    },
  });
  assert.equal(awsProbe.status, 0, awsProbe.stderr);
  assert.match(awsProbe.stdout, /^aws-cli\//);

  const result = await runDeployment({
    ...process.env,
    DEPLOY_ENV_FILE: environmentFile,
    DEPLOY_SIM_LOG: callLog,
    PATH: `${binaryDirectory}:${process.env.PATH ?? ""}`,
  });
  assert.equal(result.exitCode, 0, result.stderr || result.stdout);

  for (const secret of [
    "local-aws-secret-access-key-1234567890",
    "local-key-secret-123",
    "local-webhook-secret-456",
    "local-admin-secret-789-at-least-32-characters",
    "local-database-password-123456",
  ]) {
    assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, new RegExp(secret));
  }

  const calls = await readFile(callLog, "utf8");
  assertOrdered(calls, [
    "sts get-caller-identity with access key",
    "cloudformation validate-template infrastructure.yaml",
    "cloudformation validate-template application.yaml",
    "route53 list-hosted-zones-by-name",
    "cloudformation deploy urrich-prod-infrastructure",
    "secretsmanager put-secret-value",
    "ecr describe-images urrich-prod/backend",
    "ecr describe-images urrich-prod/frontend",
    "ecs register-task-definition",
    "ecs run-task",
    "ecs wait tasks-stopped",
    "ecs describe-tasks",
    "ecs deregister-task-definition",
    "cloudformation deploy urrich-prod-application",
    "ecs wait services-stable",
    "curl --fail --silent --show-error https://api.urrich.lol/health",
    "curl --fail --silent --show-error https://urrich.lol/health",
    "curl --fail --silent --show-error https://api.urrich.lol/v1/board",
  ]);

  const secretFile = /^SECRET_FILE=(.+)$/m.exec(calls)?.[1];
  assert.ok(secretFile);
  await assert.rejects(access(secretFile));
  assert.match(result.stdout, /Deployment complete\./);
  assert.match(result.stdout, /payment\.captured/);

  const incompleteEnvironmentFile = join(
    temporaryDirectory,
    "deploy-incomplete.env",
  );
  await writeFile(
    incompleteEnvironmentFile,
    (await readFile(environmentFile, "utf8")).replace(
      "AWS_SECRET_ACCESS_KEY=local-aws-secret-access-key-1234567890",
      "AWS_SECRET_ACCESS_KEY=",
    ),
    { mode: 0o600 },
  );
  const incompleteResult = await runDeployment({
    ...process.env,
    DEPLOY_ENV_FILE: incompleteEnvironmentFile,
    DEPLOY_SIM_LOG: callLog,
    PATH: `${binaryDirectory}:${process.env.PATH ?? ""}`,
  });
  assert.equal(incompleteResult.exitCode, 1);
  assert.match(incompleteResult.stderr, /Set both AWS_ACCESS_KEY_ID/);

  const callsBeforeRootCheck = await readFile(callLog, "utf8");
  const rootResult = await runDeployment({
    ...process.env,
    DEPLOY_ENV_FILE: environmentFile,
    DEPLOY_SIM_LOG: callLog,
    DEPLOY_SIM_ROOT: "1",
    PATH: `${binaryDirectory}:${process.env.PATH ?? ""}`,
  });
  assert.equal(rootResult.exitCode, 1);
  assert.match(rootResult.stderr, /Root-account AWS credentials are not allowed/);
  const rootCalls = (await readFile(callLog, "utf8")).slice(
    callsBeforeRootCheck.length,
  );
  assert.doesNotMatch(rootCalls, /cloudformation deploy/);

  console.log("\nAWS deployment orchestration simulation passed");
  console.log("- no AWS, DNS, Docker registry, Razorpay, or website request was made");
  console.log("- template validation preceded every cloud mutation");
  console.log("- infrastructure, secret update, immutable images, and migration were sequenced");
  console.log("- migration completion was checked before ECS service rollout");
  console.log("- service stability and all three HTTPS smoke URLs were checked");
  console.log("- plaintext secrets were absent from output and their temp file was removed\n");
  console.log("- incomplete and root AWS credentials failed before provisioning\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

async function runDeployment(environment) {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["deploy/aws/deploy.sh"], {
      cwd: repositoryRoot,
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", reject);
    child.once("exit", (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
}

function assertOrdered(log, expectedEntries) {
  let previousIndex = -1;
  for (const entry of expectedEntries) {
    const index = log.indexOf(entry, previousIndex + 1);
    assert.notEqual(index, -1, `Missing simulated call: ${entry}\n${log}`);
    assert.ok(index > previousIndex, `Call was out of order: ${entry}`);
    previousIndex = index;
  }
}

async function writeExecutable(path, content) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, { mode: 0o700 });
  await chmod(path, 0o700);
}

function commandStub(name) {
  return `#!/usr/bin/env bash
set -Eeuo pipefail
if [[ '${name}' == 'docker' && -n "\${AWS_SECRET_ACCESS_KEY:-}\${AWS_SESSION_TOKEN:-}" ]]; then
  printf 'AWS credentials leaked into Docker\\n' >&2
  exit 9
fi
printf '%s %s\\n' '${name}' "$*" >>"$DEPLOY_SIM_LOG"
exit 0
`;
}

function digStub() {
  return `#!/usr/bin/env bash
set -Eeuo pipefail
printf 'dig %s\\n' "$*" >>"$DEPLOY_SIM_LOG"
printf 'ns-1.local.\\nns-2.local.\\n'
`;
}

function awsStub() {
  return `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") {
  fs.writeSync(1, "aws-cli/2.99.0 Python/3.13 local-simulation\\n");
  process.exit(0);
}
while (args[0] === "--region" || args[0] === "--profile") args.splice(0, 2);
const service = args.shift();
const action = args.shift();
const valueAfter = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const query = valueAfter("--query") || "";
const log = message => fs.appendFileSync(process.env.DEPLOY_SIM_LOG, message + "\\n");
const output = value => process.stdout.write(String(value) + "\\n");

if (service === "sts" && action === "get-caller-identity") {
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) process.exit(3);
  log("sts get-caller-identity with access key");
  output(JSON.stringify({ Account: "111122223333", Arn: process.env.DEPLOY_SIM_ROOT === "1" ? "arn:aws:iam::111122223333:root" : "arn:aws:iam::111122223333:user/local-deployer", UserId: "LOCAL" }));
} else if (service === "cloudformation" && action === "validate-template") {
  const template = (valueAfter("--template-body") || "").split("/").pop();
  log("cloudformation validate-template " + template);
  output("{}");
} else if (service === "route53" && action === "list-hosted-zones-by-name") {
  log("route53 list-hosted-zones-by-name");
  output(JSON.stringify({ HostedZones: [{ Name: "urrich.lol.", Id: "/hostedzone/ZLOCAL", Config: { PrivateZone: false } }] }));
} else if (service === "route53" && action === "get-hosted-zone") {
  log("route53 get-hosted-zone");
  output(query.includes("DelegationSet") ? "ns-1.local.\\tns-2.local." : "urrich.lol.");
} else if (service === "cloudformation" && action === "deploy") {
  log("cloudformation deploy " + valueAfter("--stack-name"));
} else if (service === "cloudformation" && action === "describe-stacks") {
  const key = /OutputKey=='([^']+)'/.exec(query)?.[1];
  const outputs = {
    AppSubnetIds: "subnet-a,subnet-b",
    BackendECRRepositoryUri: "111122223333.dkr.ecr.us-east-1.amazonaws.com/urrich-prod/backend",
    BackendLogGroupName: "/ecs/urrich-prod/backend",
    BackendSecurityGroupId: "sg-backend",
    ClusterArn: "arn:aws:ecs:us-east-1:111122223333:cluster/urrich-prod",
    ClusterName: "urrich-prod",
    DatabaseCredentialsSecretArn: "arn:aws:secretsmanager:us-east-1:111122223333:secret:urrich-prod/database-master-local",
    DatabaseEndpoint: "database.local",
    DatabasePort: "5432",
    ECSTaskExecutionRoleArn: "arn:aws:iam::111122223333:role/urrich-prod-execution",
    ECSTaskRoleArn: "arn:aws:iam::111122223333:role/urrich-prod-task",
    FrontendECRRepositoryUri: "111122223333.dkr.ecr.us-east-1.amazonaws.com/urrich-prod/frontend",
    FrontendLogGroupName: "/ecs/urrich-prod/frontend",
    FrontendSecurityGroupId: "sg-frontend",
    HTTPSListenerArn: "arn:aws:elasticloadbalancing:us-east-1:111122223333:listener/app/local",
    VPCId: "vpc-local",
    BackendServiceName: "urrich-prod-backend",
    FrontendServiceName: "urrich-prod-frontend"
  };
  log("cloudformation describe-stacks " + key);
  output(outputs[key] || "None");
} else if (service === "secretsmanager" && action === "get-secret-value") {
  log("secretsmanager get-secret-value");
  output(JSON.stringify({ username: "urrich_admin", password: "local-database-password-123456" }));
} else if (service === "secretsmanager" && action === "describe-secret") {
  log("secretsmanager describe-secret");
  if (query === "ARN") output("arn:aws:secretsmanager:us-east-1:111122223333:secret:urrich-prod/application-local");
} else if (service === "secretsmanager" && action === "put-secret-value") {
  const secretArgument = valueAfter("--secret-string") || "";
  const secretFile = secretArgument.startsWith("file://") ? secretArgument.slice(7) : secretArgument;
  const secret = JSON.parse(fs.readFileSync(secretFile, "utf8"));
  if (Object.keys(secret).sort().join(",") !== "ADMIN_SECRET,DATABASE_URL,RAZORPAY_KEY_ID,RAZORPAY_KEY_SECRET,RAZORPAY_WEBHOOK_SECRET") process.exit(2);
  log("secretsmanager put-secret-value");
  log("SECRET_FILE=" + secretFile);
} else if (service === "ecr" && action === "describe-images") {
  log("ecr describe-images " + valueAfter("--repository-name"));
  output("{}");
} else if (service === "ecs" && action === "register-task-definition") {
  log("ecs register-task-definition");
  output("arn:aws:ecs:us-east-1:111122223333:task-definition/urrich-prod-migration:1");
} else if (service === "ecs" && action === "run-task") {
  log("ecs run-task");
  output(JSON.stringify({ failures: [], tasks: [{ taskArn: "arn:aws:ecs:us-east-1:111122223333:task/local" }] }));
} else if (service === "ecs" && action === "wait") {
  log("ecs wait " + args[0]);
} else if (service === "ecs" && action === "describe-tasks") {
  log("ecs describe-tasks");
  output("0");
} else if (service === "ecs" && action === "deregister-task-definition") {
  log("ecs deregister-task-definition");
} else {
  log([service, action, ...args].filter(Boolean).join(" "));
}
`;
}