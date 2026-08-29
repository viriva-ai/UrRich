#!/usr/bin/env bash

set -Eeuo pipefail
IFS=$'\n\t'

SCRIPT_DIRECTORY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd "$SCRIPT_DIRECTORY/../.." && pwd)"
ENVIRONMENT_FILE="${DEPLOY_ENV_FILE:-$SCRIPT_DIRECTORY/deploy.env}"
INFRASTRUCTURE_TEMPLATE="$SCRIPT_DIRECTORY/infrastructure.yaml"
APPLICATION_TEMPLATE="$SCRIPT_DIRECTORY/application.yaml"

die() {
  printf 'ERROR: %s\n' "$1" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "Required command is missing: $1"
}

run_local_check() {
  require_command docker
  require_command node
  require_command npm
  require_command ruby
  ruby -e "require 'yaml'; ARGV.each { |path| YAML.parse_file(path) }" \
    "$INFRASTRUCTURE_TEMPLATE" "$APPLICATION_TEMPLATE"
  docker compose -f "$REPOSITORY_ROOT/compose.production-smoke.yaml" config --quiet
  cd "$REPOSITORY_ROOT"
  if [[ "${SKIP_INSTALL:-false}" != "true" ]]; then
    npm ci
  fi
  npm run verify:local
  printf '\nLocal shipping verification passed. No AWS, DNS, website, or Razorpay endpoint was used.\n'
}

if [[ "${1:-}" == "--local-check" ]]; then
  run_local_check
  exit 0
fi

[[ $# -eq 0 ]] || die "Usage: bash deploy/aws/deploy.sh [--local-check]"
[[ -f "$ENVIRONMENT_FILE" ]] || die "Create $ENVIRONMENT_FILE from deploy.env.example."

if [[ "$(uname -s)" == "Darwin" ]]; then
  ENVIRONMENT_PERMISSIONS="$(stat -f '%Lp' "$ENVIRONMENT_FILE")"
else
  ENVIRONMENT_PERMISSIONS="$(stat -c '%a' "$ENVIRONMENT_FILE")"
fi
(( (8#$ENVIRONMENT_PERMISSIONS & 077) == 0 )) || die "Run chmod 600 $ENVIRONMENT_FILE before deploying."

source "$ENVIRONMENT_FILE"
export -n AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN DATABASE_URL RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET ADMIN_SECRET 2>/dev/null || true
unset DATABASE_URL DATABASE_CREDENTIALS RAW_DATABASE_USERNAME RAW_DATABASE_PASSWORD DATABASE_USERNAME DATABASE_PASSWORD

AWS_PROFILE="${AWS_PROFILE:-default}"
AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-}"
AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-}"
AWS_SESSION_TOKEN="${AWS_SESSION_TOKEN:-}"
AWS_REGION="${AWS_REGION:-}"
DOMAIN="${DOMAIN:-}"
ENVIRONMENT_NAME="${ENVIRONMENT_NAME:-urrich-prod}"
APP_NAME="${APP_NAME:-Urrich}"
COMPANY_LEGAL_NAME="${COMPANY_LEGAL_NAME:-}"
SUPPORT_EMAIL="${SUPPORT_EMAIL:-}"
RAZORPAY_MODE="${RAZORPAY_MODE:-test}"
RAZORPAY_KEY_ID="${RAZORPAY_KEY_ID:-}"
RAZORPAY_KEY_SECRET="${RAZORPAY_KEY_SECRET:-}"
RAZORPAY_WEBHOOK_SECRET="${RAZORPAY_WEBHOOK_SECRET:-}"
ADMIN_SECRET="${ADMIN_SECRET:-}"
DB_NAME="${DB_NAME:-urrich}"
DB_MASTER_USERNAME="${DB_MASTER_USERNAME:-urrich_admin}"
DB_INSTANCE_CLASS="${DB_INSTANCE_CLASS:-db.t4g.micro}"
DB_ENGINE_VERSION="${DB_ENGINE_VERSION:-}"
DB_MULTI_AZ="${DB_MULTI_AZ:-false}"
DB_DELETION_PROTECTION="${DB_DELETION_PROTECTION:-true}"
DESIRED_COUNT="${DESIRED_COUNT:-1}"
BLOCKED_HOSTS="${BLOCKED_HOSTS:-}"
HOSTED_ZONE_ID="${HOSTED_ZONE_ID:-}"
IMAGE_TAG="${DEPLOY_IMAGE_TAG:-${IMAGE_TAG:-$(date -u +%Y%m%d%H%M%S)}}"
TARGET_PLATFORM="${TARGET_PLATFORM:-linux/amd64}"
SKIP_INSTALL="${SKIP_INSTALL:-false}"
SKIP_LOCAL_CHECK="${SKIP_LOCAL_CHECK:-false}"
SKIP_BUILD="${DEPLOY_SKIP_BUILD:-${SKIP_BUILD:-false}}"
SKIP_MIGRATION="${DEPLOY_SKIP_MIGRATION:-${SKIP_MIGRATION:-false}}"
RUN_POST_DEPLOY_SMOKE="${RUN_POST_DEPLOY_SMOKE:-true}"

[[ "$AWS_REGION" =~ ^[a-z]{2}-[a-z]+-[0-9]+$ ]] || die "AWS_REGION is invalid."
[[ "$DOMAIN" =~ ^[a-z0-9.-]+$ ]] || die "DOMAIN is invalid."
[[ "$ENVIRONMENT_NAME" =~ ^[a-z][a-z0-9-]{2,20}$ ]] || die "ENVIRONMENT_NAME is invalid."
[[ "$DB_NAME" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || die "DB_NAME is invalid."
[[ "$DB_MASTER_USERNAME" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || die "DB_MASTER_USERNAME is invalid."
[[ "$SUPPORT_EMAIL" == *@*.* ]] || die "SUPPORT_EMAIL is invalid."
[[ -n "$COMPANY_LEGAL_NAME" && "$COMPANY_LEGAL_NAME" != *REPLACE* ]] || die "Set COMPANY_LEGAL_NAME."
[[ "$RAZORPAY_MODE" == "test" || "$RAZORPAY_MODE" == "live" ]] || die "RAZORPAY_MODE must be test or live."
[[ "$RAZORPAY_KEY_ID" == "rzp_${RAZORPAY_MODE}_"* ]] || die "RAZORPAY_KEY_ID does not match RAZORPAY_MODE."
[[ "$RAZORPAY_KEY_ID" != *REPLACE* ]] || die "Set RAZORPAY_KEY_ID."
[[ ${#RAZORPAY_KEY_SECRET} -ge 8 ]] || die "RAZORPAY_KEY_SECRET is too short."
[[ ${#RAZORPAY_WEBHOOK_SECRET} -ge 8 ]] || die "RAZORPAY_WEBHOOK_SECRET is too short."
[[ ${#ADMIN_SECRET} -ge 32 ]] || die "ADMIN_SECRET must be at least 32 characters."
[[ "$RAZORPAY_KEY_SECRET" != *REPLACE* ]] || die "Set RAZORPAY_KEY_SECRET."
[[ "$RAZORPAY_WEBHOOK_SECRET" != *REPLACE* ]] || die "Set RAZORPAY_WEBHOOK_SECRET."
[[ "$ADMIN_SECRET" != *REPLACE* ]] || die "Set ADMIN_SECRET."
[[ "$RAZORPAY_KEY_SECRET" != "$RAZORPAY_WEBHOOK_SECRET" ]] || die "Razorpay API and webhook secrets must differ."
[[ "$RAZORPAY_KEY_SECRET" != "$ADMIN_SECRET" ]] || die "Razorpay and admin secrets must differ."
[[ "$RAZORPAY_WEBHOOK_SECRET" != "$ADMIN_SECRET" ]] || die "Webhook and admin secrets must differ."
[[ "$DB_MULTI_AZ" == "true" || "$DB_MULTI_AZ" == "false" ]] || die "DB_MULTI_AZ must be true or false."
[[ "$DB_DELETION_PROTECTION" == "true" || "$DB_DELETION_PROTECTION" == "false" ]] || die "DB_DELETION_PROTECTION must be true or false."
[[ "$DESIRED_COUNT" =~ ^[1-9][0-9]*$ && "$DESIRED_COUNT" -le 10 ]] || die "DESIRED_COUNT must be from 1 to 10."
[[ "$SKIP_BUILD" == "true" || "$SKIP_BUILD" == "false" ]] || die "SKIP_BUILD must be true or false."
[[ "$SKIP_MIGRATION" == "true" || "$SKIP_MIGRATION" == "false" ]] || die "SKIP_MIGRATION must be true or false."
[[ "$SKIP_INSTALL" == "true" || "$SKIP_INSTALL" == "false" ]] || die "SKIP_INSTALL must be true or false."
[[ "$SKIP_LOCAL_CHECK" == "true" || "$SKIP_LOCAL_CHECK" == "false" ]] || die "SKIP_LOCAL_CHECK must be true or false."
[[ "$RUN_POST_DEPLOY_SMOKE" == "true" || "$RUN_POST_DEPLOY_SMOKE" == "false" ]] || die "RUN_POST_DEPLOY_SMOKE must be true or false."
[[ "$IMAGE_TAG" =~ ^[A-Za-z0-9_.-]{1,128}$ ]] || die "IMAGE_TAG is invalid."
[[ "$TARGET_PLATFORM" == "linux/amd64" ]] || die "TARGET_PLATFORM must match the ECS X86_64 runtime: linux/amd64."

if [[ -n "$AWS_ACCESS_KEY_ID" || -n "$AWS_SECRET_ACCESS_KEY" || -n "$AWS_SESSION_TOKEN" ]]; then
  [[ -n "$AWS_ACCESS_KEY_ID" && -n "$AWS_SECRET_ACCESS_KEY" ]] || die "Set both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY."
  [[ "$AWS_ACCESS_KEY_ID" != *REPLACE* && "$AWS_SECRET_ACCESS_KEY" != *REPLACE* ]] || die "Replace the AWS access-key placeholders."
  [[ ${#AWS_ACCESS_KEY_ID} -ge 16 && ${#AWS_SECRET_ACCESS_KEY} -ge 32 ]] || die "The AWS access-key credentials are malformed."
  if [[ "$AWS_ACCESS_KEY_ID" == ASIA* ]]; then
    [[ -n "$AWS_SESSION_TOKEN" ]] || die "Temporary ASIA credentials require AWS_SESSION_TOKEN."
  fi
elif [[ -z "$AWS_PROFILE" ]]; then
  die "Set AWS_PROFILE or AWS access-key credentials."
fi

if [[ "$SKIP_LOCAL_CHECK" != "true" ]]; then
  run_local_check
fi

for command_name in curl dig docker jq; do
  require_command "$command_name"
done

AWS_CLI_BINARY="$(type -P aws || true)"
[[ -n "$AWS_CLI_BINARY" ]] || die "Install the official AWS CLI v2."
"$AWS_CLI_BINARY" --version 2>&1 | grep -q '^aws-cli/' || die "Install the official AWS CLI v2."
docker info >/dev/null 2>&1 || die "Docker is not running."

AWS_COMMAND=("$AWS_CLI_BINARY" --region "$AWS_REGION")
if [[ -z "$AWS_ACCESS_KEY_ID" && -n "$AWS_PROFILE" ]]; then
  AWS_COMMAND+=(--profile "$AWS_PROFILE")
fi

aws_call() {
  if [[ -n "$AWS_ACCESS_KEY_ID" ]]; then
    AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
    AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
    AWS_SESSION_TOKEN="$AWS_SESSION_TOKEN" \
      "${AWS_COMMAND[@]}" "$@"
  else
    "${AWS_COMMAND[@]}" "$@"
  fi
}

CALLER_IDENTITY="$(aws_call sts get-caller-identity --output json)"
ACCOUNT_ID="$(jq -r '.Account // empty' <<<"$CALLER_IDENTITY")"
CALLER_ARN="$(jq -r '.Arn // empty' <<<"$CALLER_IDENTITY")"
[[ "$ACCOUNT_ID" =~ ^[0-9]{12}$ ]] || die "AWS credentials are unavailable."
[[ "$CALLER_ARN" != *":root" ]] || die "Root-account AWS credentials are not allowed. Use an IAM role, user, or SSO profile."
unset CALLER_IDENTITY
aws_call cloudformation validate-template --template-body "file://${INFRASTRUCTURE_TEMPLATE}" >/dev/null
aws_call cloudformation validate-template --template-body "file://${APPLICATION_TEMPLATE}" >/dev/null

if [[ -z "$HOSTED_ZONE_ID" ]]; then
  ZONES_JSON="$(aws_call route53 list-hosted-zones-by-name --dns-name "$DOMAIN" --max-items 10 --output json)"
  HOSTED_ZONE_ID="$(jq -r --arg name "${DOMAIN}." '[.HostedZones[] | select(.Name == $name and .Config.PrivateZone == false)][0].Id // empty' <<<"$ZONES_JSON")"
fi

if [[ -z "$HOSTED_ZONE_ID" ]]; then
  CREATED_ZONE="$(aws_call route53 create-hosted-zone --name "$DOMAIN" --caller-reference "${ENVIRONMENT_NAME}-$(date -u +%s)" --output json)"
  HOSTED_ZONE_ID="$(jq -r '.HostedZone.Id' <<<"$CREATED_ZONE")"
  printf '\nA Route 53 hosted zone was created for %s.\n' "$DOMAIN"
  printf 'Set these nameservers at the domain registrar, wait for delegation, then rerun this command:\n'
  jq -r '.DelegationSet.NameServers[]' <<<"$CREATED_ZONE"
  exit 2
fi

HOSTED_ZONE_ID="${HOSTED_ZONE_ID#/hostedzone/}"
ZONE_NAME="$(aws_call route53 get-hosted-zone --id "$HOSTED_ZONE_ID" --query HostedZone.Name --output text)"
[[ "$ZONE_NAME" == "${DOMAIN}." ]] || die "HOSTED_ZONE_ID does not belong to $DOMAIN."

EXPECTED_NAMESERVERS="$(aws_call route53 get-hosted-zone --id "$HOSTED_ZONE_ID" --query 'DelegationSet.NameServers[]' --output text | tr '\t' '\n' | tr '[:upper:]' '[:lower:]' | sed 's/\.$//' | sort -u)"
PUBLIC_NAMESERVERS="$(dig +short NS "$DOMAIN" @8.8.8.8 | tr '[:upper:]' '[:lower:]' | sed 's/\.$//' | sort -u)"
while IFS= read -r nameserver; do
  [[ -z "$nameserver" ]] || grep -Fxq "$nameserver" <<<"$PUBLIC_NAMESERVERS" || {
    printf '\nRoute 53 nameservers for %s:\n%s\n' "$DOMAIN" "$EXPECTED_NAMESERVERS"
    die "The registrar is not delegated to this Route 53 zone yet."
  }
done <<<"$EXPECTED_NAMESERVERS"

INFRASTRUCTURE_STACK="${ENVIRONMENT_NAME}-infrastructure"
APPLICATION_STACK="${ENVIRONMENT_NAME}-application"
APP_SECRET_NAME="${ENVIRONMENT_NAME}/application"

printf '\nDeploying AWS foundation...\n'
aws_call cloudformation deploy \
  --stack-name "$INFRASTRUCTURE_STACK" \
  --template-file "$INFRASTRUCTURE_TEMPLATE" \
  --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
    "EnvironmentName=$ENVIRONMENT_NAME" \
    "DomainName=$DOMAIN" \
    "HostedZoneId=$HOSTED_ZONE_ID" \
    "AppSecretName=$APP_SECRET_NAME" \
    "DBName=$DB_NAME" \
    "DBMasterUsername=$DB_MASTER_USERNAME" \
    "DBInstanceClass=$DB_INSTANCE_CLASS" \
    "DBEngineVersion=$DB_ENGINE_VERSION" \
    "DBMultiAZ=$DB_MULTI_AZ" \
    "DBDeletionProtection=$DB_DELETION_PROTECTION" \
  --tags "Application=Urrich" "Environment=$ENVIRONMENT_NAME"

stack_output() {
  aws_call cloudformation describe-stacks \
    --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" \
    --output text
}

APP_SUBNET_IDS="$(stack_output "$INFRASTRUCTURE_STACK" AppSubnetIds)"
BACKEND_ECR_URI="$(stack_output "$INFRASTRUCTURE_STACK" BackendECRRepositoryUri)"
FRONTEND_ECR_URI="$(stack_output "$INFRASTRUCTURE_STACK" FrontendECRRepositoryUri)"
BACKEND_LOG_GROUP="$(stack_output "$INFRASTRUCTURE_STACK" BackendLogGroupName)"
FRONTEND_LOG_GROUP="$(stack_output "$INFRASTRUCTURE_STACK" FrontendLogGroupName)"
BACKEND_SECURITY_GROUP="$(stack_output "$INFRASTRUCTURE_STACK" BackendSecurityGroupId)"
FRONTEND_SECURITY_GROUP="$(stack_output "$INFRASTRUCTURE_STACK" FrontendSecurityGroupId)"
CLUSTER_ARN="$(stack_output "$INFRASTRUCTURE_STACK" ClusterArn)"
DATABASE_CREDENTIALS_SECRET="$(stack_output "$INFRASTRUCTURE_STACK" DatabaseCredentialsSecretArn)"
DATABASE_ENDPOINT="$(stack_output "$INFRASTRUCTURE_STACK" DatabaseEndpoint)"
DATABASE_PORT="$(stack_output "$INFRASTRUCTURE_STACK" DatabasePort)"
EXECUTION_ROLE_ARN="$(stack_output "$INFRASTRUCTURE_STACK" ECSTaskExecutionRoleArn)"
TASK_ROLE_ARN="$(stack_output "$INFRASTRUCTURE_STACK" ECSTaskRoleArn)"
HTTPS_LISTENER_ARN="$(stack_output "$INFRASTRUCTURE_STACK" HTTPSListenerArn)"
VPC_ID="$(stack_output "$INFRASTRUCTURE_STACK" VPCId)"

TEMPORARY_DIRECTORY="$(mktemp -d)"
trap 'rm -rf "$TEMPORARY_DIRECTORY"' EXIT

DATABASE_CREDENTIALS="$(aws_call secretsmanager get-secret-value --secret-id "$DATABASE_CREDENTIALS_SECRET" --query SecretString --output text)"
RAW_DATABASE_USERNAME="$(jq -er '.username | select(type == "string" and length > 0)' <<<"$DATABASE_CREDENTIALS")"
RAW_DATABASE_PASSWORD="$(jq -er '.password | select(type == "string" and length >= 16)' <<<"$DATABASE_CREDENTIALS")"
DATABASE_USERNAME="$(printf '%s' "$RAW_DATABASE_USERNAME" | node -e 'let value=""; process.stdin.on("data", chunk => value += chunk).on("end", () => process.stdout.write(encodeURIComponent(value)));')"
DATABASE_PASSWORD="$(printf '%s' "$RAW_DATABASE_PASSWORD" | node -e 'let value=""; process.stdin.on("data", chunk => value += chunk).on("end", () => process.stdout.write(encodeURIComponent(value)));')"
DATABASE_URL="postgresql://${DATABASE_USERNAME}:${DATABASE_PASSWORD}@${DATABASE_ENDPOINT}:${DATABASE_PORT}/${DB_NAME}?sslmode=require"
printf '%s' "$DATABASE_URL" | node -e '
  let value = "";
  process.stdin.on("data", chunk => value += chunk).on("end", () => {
    const url = new URL(value);
    if (url.protocol !== "postgresql:" || !url.username || !url.password || !url.hostname) process.exit(1);
  });
' || die "The generated DATABASE_URL is invalid."

printf '%s\0%s\0%s\0%s\0%s\0' \
  "$DATABASE_URL" \
  "$RAZORPAY_KEY_ID" \
  "$RAZORPAY_KEY_SECRET" \
  "$RAZORPAY_WEBHOOK_SECRET" \
  "$ADMIN_SECRET" | node -e '
    const fs = require("node:fs");
    const outputPath = process.argv[1];
    const chunks = [];
    process.stdin.on("data", chunk => chunks.push(chunk)).on("end", () => {
      const values = Buffer.concat(chunks).toString("utf8").split("\0");
      const [DATABASE_URL, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, ADMIN_SECRET] = values;
      fs.writeFileSync(outputPath, JSON.stringify({ DATABASE_URL, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, ADMIN_SECRET }), { mode: 0o600 });
    });
  ' "$TEMPORARY_DIRECTORY/application-secret.json"
chmod 600 "$TEMPORARY_DIRECTORY/application-secret.json"

if aws_call secretsmanager describe-secret --secret-id "$APP_SECRET_NAME" >/dev/null 2>&1; then
  aws_call secretsmanager put-secret-value \
    --secret-id "$APP_SECRET_NAME" \
    --secret-string "file://$TEMPORARY_DIRECTORY/application-secret.json" >/dev/null
else
  aws_call secretsmanager create-secret \
    --name "$APP_SECRET_NAME" \
    --description "$ENVIRONMENT_NAME application secrets" \
    --secret-string "file://$TEMPORARY_DIRECTORY/application-secret.json" >/dev/null
fi
APP_SECRET_ARN="$(aws_call secretsmanager describe-secret --secret-id "$APP_SECRET_NAME" --query ARN --output text)"
rm -f "$TEMPORARY_DIRECTORY/application-secret.json"
unset DATABASE_CREDENTIALS RAW_DATABASE_USERNAME RAW_DATABASE_PASSWORD DATABASE_USERNAME DATABASE_PASSWORD DATABASE_URL
unset RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET ADMIN_SECRET

BACKEND_IMAGE="${BACKEND_ECR_URI}:${IMAGE_TAG}"
FRONTEND_IMAGE="${FRONTEND_ECR_URI}:${IMAGE_TAG}"

if [[ "$SKIP_BUILD" != "true" ]]; then
  printf '\nBuilding and pushing immutable release images %s...\n' "$IMAGE_TAG"
  aws_call ecr get-login-password | docker login \
    --username AWS \
    --password-stdin "${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
  cd "$REPOSITORY_ROOT"
  docker build --platform "$TARGET_PLATFORM" -f Backend/Dockerfile -t "$BACKEND_IMAGE" .
  docker build --platform "$TARGET_PLATFORM" -f frontend/Dockerfile -t "$FRONTEND_IMAGE" \
    --build-arg DATA_SOURCE=api \
    --build-arg "API_URL=https://api.${DOMAIN}" \
    --build-arg "APP_NAME=$APP_NAME" \
    --build-arg "APP_DOMAIN=$DOMAIN" \
    --build-arg "COMPANY_LEGAL_NAME=$COMPANY_LEGAL_NAME" \
    --build-arg "SUPPORT_EMAIL=$SUPPORT_EMAIL" .
  docker push "$BACKEND_IMAGE"
  docker push "$FRONTEND_IMAGE"
else
  aws_call ecr describe-images --repository-name "${BACKEND_ECR_URI#*/}" --image-ids "imageTag=$IMAGE_TAG" >/dev/null
  aws_call ecr describe-images --repository-name "${FRONTEND_ECR_URI#*/}" --image-ids "imageTag=$IMAGE_TAG" >/dev/null
fi

if [[ "$SKIP_MIGRATION" != "true" ]]; then
  printf '\nRunning checked database migrations before rollout...\n'
  jq -n \
    --arg family "${ENVIRONMENT_NAME}-migration" \
    --arg executionRole "$EXECUTION_ROLE_ARN" \
    --arg taskRole "$TASK_ROLE_ARN" \
    --arg image "$BACKEND_IMAGE" \
    --arg secret "$APP_SECRET_ARN" \
    --arg logGroup "$BACKEND_LOG_GROUP" \
    --arg region "$AWS_REGION" \
    --arg frontendOrigin "https://${DOMAIN}" \
    '{family:$family,networkMode:"awsvpc",requiresCompatibilities:["FARGATE"],cpu:"256",memory:"512",executionRoleArn:$executionRole,taskRoleArn:$taskRole,runtimePlatform:{cpuArchitecture:"X86_64",operatingSystemFamily:"LINUX"},containerDefinitions:[{name:"migrate",image:$image,essential:true,command:["node","Backend/dist/db/migrate.js"],environment:[{name:"NODE_ENV",value:"production"},{name:"TRUST_PROXY",value:"1"},{name:"FRONTEND_ORIGIN",value:$frontendOrigin}],secrets:[{name:"DATABASE_URL",valueFrom:($secret+":DATABASE_URL::")},{name:"RAZORPAY_KEY_ID",valueFrom:($secret+":RAZORPAY_KEY_ID::")},{name:"RAZORPAY_KEY_SECRET",valueFrom:($secret+":RAZORPAY_KEY_SECRET::")},{name:"RAZORPAY_WEBHOOK_SECRET",valueFrom:($secret+":RAZORPAY_WEBHOOK_SECRET::")},{name:"ADMIN_SECRET",valueFrom:($secret+":ADMIN_SECRET::")}],logConfiguration:{logDriver:"awslogs",options:{"awslogs-group":$logGroup,"awslogs-region":$region,"awslogs-stream-prefix":"migration"}}}]}' \
    >"$TEMPORARY_DIRECTORY/migration-task.json"
  MIGRATION_TASK_DEFINITION="$(aws_call ecs register-task-definition --cli-input-json "file://$TEMPORARY_DIRECTORY/migration-task.json" --query 'taskDefinition.taskDefinitionArn' --output text)"
  NETWORK_CONFIGURATION="$(jq -n --arg subnets "$APP_SUBNET_IDS" --arg group "$BACKEND_SECURITY_GROUP" '{awsvpcConfiguration:{subnets:($subnets|split(",")),securityGroups:[$group],assignPublicIp:"DISABLED"}}')"
  RUN_RESULT="$(aws_call ecs run-task --cluster "$CLUSTER_ARN" --task-definition "$MIGRATION_TASK_DEFINITION" --launch-type FARGATE --network-configuration "$NETWORK_CONFIGURATION" --output json)"
  [[ "$(jq '.failures | length' <<<"$RUN_RESULT")" == "0" ]] || die "The ECS migration task could not start."
  MIGRATION_TASK_ARN="$(jq -r '.tasks[0].taskArn' <<<"$RUN_RESULT")"
  aws_call ecs wait tasks-stopped --cluster "$CLUSTER_ARN" --tasks "$MIGRATION_TASK_ARN"
  MIGRATION_EXIT_CODE="$(aws_call ecs describe-tasks --cluster "$CLUSTER_ARN" --tasks "$MIGRATION_TASK_ARN" --query "tasks[0].containers[?name=='migrate'].exitCode | [0]" --output text)"
  aws_call ecs deregister-task-definition --task-definition "$MIGRATION_TASK_DEFINITION" >/dev/null || true
  [[ "$MIGRATION_EXIT_CODE" =~ ^[0-9]+$ ]] || die "Database migration returned no numeric exit code."
  if [[ "$MIGRATION_EXIT_CODE" != "0" ]]; then
    aws_call logs tail "$BACKEND_LOG_GROUP" --since 10m --log-stream-name-prefix migration || true
    die "Database migration failed with exit code $MIGRATION_EXIT_CODE."
  fi
fi

printf '\nDeploying private ECS services...\n'
aws_call cloudformation deploy \
  --stack-name "$APPLICATION_STACK" \
  --template-file "$APPLICATION_TEMPLATE" \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
    "EnvironmentName=$ENVIRONMENT_NAME" \
    "DomainName=$DOMAIN" \
    "ClusterArn=$CLUSTER_ARN" \
    "VPCId=$VPC_ID" \
    "AppSubnetIds=$APP_SUBNET_IDS" \
    "FrontendSecurityGroupId=$FRONTEND_SECURITY_GROUP" \
    "BackendSecurityGroupId=$BACKEND_SECURITY_GROUP" \
    "HTTPSListenerArn=$HTTPS_LISTENER_ARN" \
    "ECSTaskExecutionRoleArn=$EXECUTION_ROLE_ARN" \
    "ECSTaskRoleArn=$TASK_ROLE_ARN" \
    "AppSecretArn=$APP_SECRET_ARN" \
    "FrontendLogGroupName=$FRONTEND_LOG_GROUP" \
    "BackendLogGroupName=$BACKEND_LOG_GROUP" \
    "FrontendImageUri=$FRONTEND_IMAGE" \
    "BackendImageUri=$BACKEND_IMAGE" \
    "AppName=$APP_NAME" \
    "CompanyLegalName=$COMPANY_LEGAL_NAME" \
    "SupportEmail=$SUPPORT_EMAIL" \
    "BlockedHosts=$BLOCKED_HOSTS" \
    "DesiredCount=$DESIRED_COUNT" \
  --tags "Application=Urrich" "Environment=$ENVIRONMENT_NAME" "Release=$IMAGE_TAG"

BACKEND_SERVICE="$(stack_output "$APPLICATION_STACK" BackendServiceName)"
FRONTEND_SERVICE="$(stack_output "$APPLICATION_STACK" FrontendServiceName)"
aws_call ecs wait services-stable \
  --cluster "$CLUSTER_ARN" \
  --services "$BACKEND_SERVICE" "$FRONTEND_SERVICE"

if [[ "$RUN_POST_DEPLOY_SMOKE" == "true" ]]; then
  check_url() {
    local url="$1"
    local attempt
    for attempt in {1..18}; do
      if curl --fail --silent --show-error "$url" >/dev/null; then
        return 0
      fi
      sleep 10
    done
    die "Post-deploy check failed: $url"
  }
  check_url "https://api.${DOMAIN}/health"
  check_url "https://${DOMAIN}/health"
  check_url "https://api.${DOMAIN}/v1/board"
fi

printf '\nDeployment complete.\n'
printf 'Release: %s\n' "$IMAGE_TAG"
printf 'Frontend: https://%s\n' "$DOMAIN"
printf 'API health: https://api.%s/health\n' "$DOMAIN"
printf 'Razorpay webhook URL: https://api.%s/v1/webhooks/razorpay\n' "$DOMAIN"
printf 'Enable only payment.captured and use the same webhook secret stored in deploy.env.\n'
printf 'For rollback, rerun with DEPLOY_IMAGE_TAG=<known-good-tag> DEPLOY_SKIP_BUILD=true DEPLOY_SKIP_MIGRATION=true npm run deploy:aws.\n'