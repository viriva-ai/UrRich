#!/usr/bin/env bash

set -Eeuo pipefail
IFS=$'\n\t'

SCRIPT_DIRECTORY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENVIRONMENT_FILE="${DEPLOY_ENV_FILE:-$SCRIPT_DIRECTORY/deploy.env}"

die() {
  printf 'ERROR: %s\n' "$1" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "Required command is missing: $1"
}

[[ -f "$ENVIRONMENT_FILE" ]] || die "Create $ENVIRONMENT_FILE from deploy.env.example."

source "$ENVIRONMENT_FILE"

AWS_PROFILE="${AWS_PROFILE:-default}"
AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-}"
AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-}"
AWS_SESSION_TOKEN="${AWS_SESSION_TOKEN:-}"
AWS_REGION="${AWS_REGION:-}"
ENVIRONMENT_NAME="${ENVIRONMENT_NAME:-urrich-prod}"

[[ "$AWS_REGION" =~ ^[a-z]{2}-[a-z]+-[0-9]+$ ]] || die "AWS_REGION is invalid."

for command_name in aws jq; do
  require_command "$command_name"
done

AWS_CLI_BINARY="$(type -P aws)"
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

APPLICATION_STACK="${ENVIRONMENT_NAME}-application"
INFRASTRUCTURE_STACK="${ENVIRONMENT_NAME}-infrastructure"

printf '\n=== Urrich AWS Teardown ===\n'
printf 'Region: %s\n' "$AWS_REGION"
printf 'Environment: %s\n' "$ENVIRONMENT_NAME"
printf '\nWARNING: This will destroy all AWS resources for %s.\n' "$ENVIRONMENT_NAME"
printf 'This includes RDS, ECS, ALB, ECR, VPC, and all associated resources.\n'
printf 'Type "destroy" to confirm: '
read -r CONFIRMATION
[[ "$CONFIRMATION" == "destroy" ]] || die "Cancelled."

# 1. Delete Application stack (ECS services, task definitions, target groups, ALB rules)
printf '\nDeleting application stack (%s)...\n' "$APPLICATION_STACK"
if aws_call cloudformation describe-stacks --stack-name "$APPLICATION_STACK" >/dev/null 2>&1; then
  aws_call cloudformation delete-stack --stack-name "$APPLICATION_STACK"
  aws_call cloudformation wait stack-delete-complete --stack-name "$APPLICATION_STACK"
  printf 'Application stack deleted.\n'
else
  printf 'Application stack does not exist, skipping.\n'
fi

# 2. Disable RDS deletion protection (so the infrastructure stack can delete it)
printf '\nChecking for RDS instances with deletion protection...\n'
DATABASE_INSTANCE="$(aws_call rds describe-db-instances --region "$AWS_REGION" --query "DBInstances[?contains(DBInstanceIdentifier, '${ENVIRONMENT_NAME}')].DBInstanceIdentifier" --output text 2>/dev/null || true)"
if [[ -n "$DATABASE_INSTANCE" ]]; then
  PROTECTION="$(aws_call rds describe-db-instances --db-instance-identifier "$DATABASE_INSTANCE" --region "$AWS_REGION" --query 'DBInstance.DeletionProtection' --output text)"
  if [[ "$PROTECTION" == "True" ]]; then
    printf 'Disabling deletion protection on %s...\n' "$DATABASE_INSTANCE"
    aws_call rds modify-db-instance --db-instance-identifier "$DATABASE_INSTANCE" --no-deletion-protection --region "$AWS_REGION" --apply-immediately >/dev/null
    printf 'Deletion protection disabled.\n'
  fi
else
  printf 'No matching RDS instance found, skipping.\n'
fi

# 3. Delete Infrastructure stack (VPC, subnets, RDS, ALB, ECR, etc.)
printf '\nDeleting infrastructure stack (%s)...\n' "$INFRASTRUCTURE_STACK"
if aws_call cloudformation describe-stacks --stack-name "$INFRASTRUCTURE_STACK" >/dev/null 2>&1; then
  # Delete ECR images first so the stack can delete the repos
  for REPO in backend frontend; do
    REPO_NAME="${ENVIRONMENT_NAME}/${REPO}"
    IMAGE_JSON="$(aws_call ecr list-images --repository-name "$REPO_NAME" --region "$AWS_REGION" --query 'imageIds[*]' --output json 2>/dev/null || true)"
    if [[ "$IMAGE_JSON" != "null" && -n "$IMAGE_JSON" ]]; then
      printf 'Deleting images from ECR repo %s...\n' "$REPO_NAME"
      printf '%s' "$IMAGE_JSON" | aws_call ecr batch-delete-image --repository-name "$REPO_NAME" --region "$AWS_REGION" --image-ids file:///dev/stdin >/dev/null 2>&1 || true
    fi
    # Force delete the repo itself
    aws_call ecr delete-repository --repository-name "$REPO_NAME" --region "$AWS_REGION" --force >/dev/null 2>&1 || true
  done

  aws_call cloudformation delete-stack --stack-name "$INFRASTRUCTURE_STACK"
  aws_call cloudformation wait stack-delete-complete --stack-name "$INFRASTRUCTURE_STACK"
  printf 'Infrastructure stack deleted.\n'
else
  printf 'Infrastructure stack does not exist, skipping.\n'
fi

# 4. Delete application secrets from Secrets Manager
printf '\nCleaning up Secrets Manager secrets...\n'
SECRET_NAME="${ENVIRONMENT_NAME}/application"
if aws_call secretsmanager describe-secret --secret-id "$SECRET_NAME" >/dev/null 2>&1; then
  aws_call secretsmanager delete-secret --secret-id "$SECRET_NAME" --force-delete-without-recovery >/dev/null
  printf 'Secret %s deleted.\n' "$SECRET_NAME"
else
  printf 'Secret %s not found, skipping.\n' "$SECRET_NAME"
fi

printf '\n=== Teardown complete ===\n'
printf 'All %s AWS resources have been destroyed.\n' "$ENVIRONMENT_NAME"
printf 'The domain %s may still point to old nameservers. Re-deploy to recreate.\n' "${DOMAIN:-urrich.lol}"