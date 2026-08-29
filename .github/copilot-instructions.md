# Copilot repository instructions

Read `/CLAUDE.md` and the specifications in `/docs` before implementing changes.

All six build and audit phases are complete. Do not restart or continue the
phase prompts. Preserve the existing product and payment invariants unless the
user explicitly changes `docs/PRODUCT_BIBLE.md` first.

`docs/PRODUCT_BIBLE.md` is the product source of truth. Do not add authentication, alternate payment providers, refunds, AI classification, chat, voting, social features, or unrelated modules.

Use Fastify + TypeScript + Drizzle + PostgreSQL in `Backend/`, and Next.js App Router + TypeScript + Tailwind in `frontend/`.

Keep code simple and explicit. Only a verified Razorpay `payment.captured` webhook may mutate paid totals. Never fulfill from Checkout.js success. Money is integer paise. Derive ranking from totals; do not persist rank numbers.

## Deployment handoff

`docs/DEPLOYMENT.md` is the single detailed deployment runbook. Read it before
helping with deployment. The executable entry points are:

```bash
npm run deploy:check
cp deploy/aws/deploy.env.example deploy/aws/deploy.env
chmod 600 deploy/aws/deploy.env
npm run deploy:aws
```

The deployer provisions all three application layers on AWS:
- Next.js frontend on private ECS Fargate tasks
- Fastify backend on private ECS Fargate tasks
- private RDS PostgreSQL

It also provisions Route 53, ACM, an HTTPS-only ALB, ECR, Secrets Manager,
CloudWatch logs, VPC subnets, NAT egress, and security groups. Only ALB port 443
is public. Backend port 4000 and PostgreSQL port 5432 remain private.

Never ask the user to paste credentials into chat or commit them. The user must
fill the gitignored `deploy/aws/deploy.env` locally. Prefer a non-root
`AWS_PROFILE`/SSO session. Alternatively, leave `AWS_PROFILE` empty and set
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_SESSION_TOKEN` when using
temporary credentials. Root-account AWS keys are forbidden.

Start with Razorpay Test Mode. The three Razorpay values and `ADMIN_SECRET`
must be distinct. After deployment, the user must manually configure this
Razorpay webhook in the matching mode:

```text
https://api.urrich.lol/v1/webhooks/razorpay
event: payment.captured only
```

If the first deploy creates a Route 53 hosted zone, it prints nameservers and
stops before provisioning the application. The user must replace the GoDaddy
nameservers with those Route 53 values, wait for delegation, and rerun the same
deploy command. Do not attempt to bypass the delegation check.

A new production RDS database starts with an empty leaderboard. Mock records
exist only when `DATA_SOURCE=mock`; never seed them into production. Checkout
may create a pending row, but a listing becomes public only after the verified
captured webhook is fulfilled.

Before calling deployment complete, require:
- `npm run deploy:check` passes
- AWS services stabilize and HTTPS health checks pass
- one genuine Razorpay Test Mode payment and provider-originated webhook makes
	a listing public
- company/support values and legal pages have human review

Deployment is not externally proven until those account-owned steps complete.
