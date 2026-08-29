# DEPLOYMENT.md

## Local verification

No AWS account, domain, public website, or Razorpay endpoint is needed to prove
the application flow locally.

```bash
npm ci
npm run deploy:check
```

The command runs typecheck, lint, all tests, the real-PostgreSQL URL-to-rank
simulation, and both production images on loopback. Metadata DNS/HTML and
Razorpay are injected only at their network boundaries. No fake payment-success
HTTP route exists.

Local ports remain:
- frontend `3000`
- backend `4000`
- PostgreSQL `5432`, bound to loopback
- isolated E2E `3200`/`4200`, automatically stopped
- container smoke uses an internal-only Docker network with no host ports and is automatically stopped

## AWS topology

The production path is containerized Next.js and Fastify on ECS Fargate:

```text
Internet -> Route 53 -> HTTPS 443 ALB
												 |-- urrich.lol / www -> private frontend:3000
												 `-- api.urrich.lol    -> private backend:4000

private backend -> private RDS PostgreSQL:5432
private app subnets -> NAT -> Razorpay/public metadata destinations
```

Controls:
- the ALB is the only public compute entry point and exposes only `443`
- frontend/backend tasks have no public IPs
- backend `4000` accepts traffic only from the ALB security group
- PostgreSQL `5432` accepts traffic only from the backend security group
- database subnets have no internet route and RDS is not publicly accessible
- RDS storage is encrypted, retains seven days of automated backups, and takes
	a snapshot on CloudFormation replacement/deletion
- ECR tags are immutable, images are scanned on push, and 20 releases are kept
- ECS deployment circuit breakers roll back failed service revisions
- application secrets are injected from Secrets Manager JSON keys
- CloudWatch retains application logs for 30 days
- ACM and Route 53 own certificate validation and aliases

The starter topology uses one NAT gateway and single-AZ RDS by default to limit
cost. Set `DB_MULTI_AZ=true` for database failover. A second NAT gateway,
autoscaling, WAF, and alarms are traffic/availability upgrades, not correctness
requirements.

## One-command deployment

Requirements:
- official AWS CLI v2 with a configured non-root deployment profile/SSO session,
  or non-root access-key credentials
- Docker with BuildKit, `jq`, `dig`, Node.js 22.19+, and npm 10+
- permissions for CloudFormation, VPC/EC2, ALB, ECS, ECR, RDS, IAM,
	Secrets Manager, CloudWatch Logs, ACM, and Route 53
- a registered domain whose registrar can be delegated to Route 53

Prepare the ignored value file:

```bash
cp deploy/aws/deploy.env.example deploy/aws/deploy.env
chmod 600 deploy/aws/deploy.env
```

Fill every `REPLACE` value, then run:

```bash
npm run deploy:aws
```

Authentication options in `deploy.env`:
- recommended: set `AWS_PROFILE` to a non-root CLI or SSO profile and leave the
	three access-key fields empty
- alternative: leave `AWS_PROFILE` empty and set `AWS_ACCESS_KEY_ID` plus
	`AWS_SECRET_ACCESS_KEY`; temporary `ASIA...` credentials also require
	`AWS_SESSION_TOKEN`

The ignored file must remain mode `600`. AWS credentials are passed only to AWS
CLI child processes; they are not exported to Docker builds or ECS tasks. The
script calls STS and rejects root-account credentials before provisioning.

By default this one command:
1. performs a clean install and every local simulation/check
2. validates both CloudFormation templates in AWS
3. locates the public Route 53 zone, or creates one and prints its nameservers
4. creates/updates networking, ACM, ALB, private RDS, ECS, ECR, logs, and roles
5. generates database credentials and writes the assembled `DATABASE_URL` plus
	 application credentials to Secrets Manager without printing them
6. builds and pushes immutable `linux/amd64` frontend/backend images
7. runs checked Drizzle migrations as a private one-off Fargate task
8. rolls out both services and waits for stability
9. checks frontend health, API health, and the board over HTTPS

If the script creates a Route 53 zone, changing nameservers at the external
registrar is the one unavoidable manual domain step. The script exits before
creating the application infrastructure; update the registrar, wait for
delegation, and rerun the same command.

## Razorpay activation

Deploy Test Mode first. In the Razorpay dashboard create a Test Mode webhook:
- URL: `https://api.urrich.lol/v1/webhooks/razorpay`
- event: `payment.captured` only
- secret: exactly `RAZORPAY_WEBHOOK_SECRET` from the ignored deploy file

Perform one real Razorpay Test Mode payment through public HTTPS and confirm the
listing becomes live. This provider-originated delivery cannot be truthfully
simulated as external Razorpay infrastructure; all application behavior around
it is covered locally.

For live activation, replace all three Razorpay values together, set
`RAZORPAY_MODE=live`, configure a separate Live Mode webhook with its separate
secret, and rerun `npm run deploy:aws`. Never reuse Test Mode secrets.

## Migrations and rollback

Migrations run before ECS service rollout and must succeed. They are forward
only. A failed migration stops deployment before application replacement.

To roll application images back without reverting schema, use an immutable tag
retained in ECR:

```bash
DEPLOY_IMAGE_TAG=KNOWN_GOOD_TAG \
DEPLOY_SKIP_BUILD=true \
DEPLOY_SKIP_MIGRATION=true \
npm run deploy:aws
```

Do not delete or reverse payment-ledger migrations. Restore data only from a
verified snapshot when forward repair is impossible.

## Backup and restore verification

RDS automated backups retain seven days. Before risky database work, create a
manual snapshot and wait for it:

```bash
aws rds create-db-snapshot \
	--db-instance-identifier DB_IDENTIFIER \
	--db-snapshot-identifier urrich-before-change-YYYYMMDD
aws rds wait db-snapshot-available \
	--db-snapshot-identifier urrich-before-change-YYYYMMDD
```

Quarterly, restore the snapshot to a new private RDS instance in the same DB
subnet group/security group, create a temporary Secrets Manager value pointing
to the restored endpoint, run migrations, and start one temporary backend task.
Verify `/health`, `/v1/board`, captured ledger row counts, and total sums before
deleting the restore test. Never restore over the active database.

## Supabase PostgreSQL option

The application remains portable through a standard PostgreSQL `DATABASE_URL`.
A Supabase PostgreSQL database may replace RDS only through its direct/pooled
PostgreSQL connection URL. Do not add Supabase Auth, Realtime, Edge Functions,
or SDK business logic. The supplied one-command AWS script provisions RDS; a
Supabase deployment requires replacing the generated `DATABASE_URL` secret and
allowing the backend task to reach that endpoint.
