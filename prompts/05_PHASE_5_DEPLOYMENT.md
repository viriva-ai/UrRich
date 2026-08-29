# Phase 5 — Production Packaging

Read `docs/DEPLOYMENT.md`.

Prepare the existing app for deployment; do not redesign it.

Required:
- production Dockerfile(s)
- health checks
- production environment validation
- root deployment/runbook documentation
- AWS target documentation:
  - Next.js hosting path
  - Fastify on ECS Fargate + ALB
  - RDS PostgreSQL private networking
  - Secrets Manager
  - CloudWatch
  - ACM/Route 53
- explain security-group boundaries and public/private ports
- database migration procedure
- rollback/redeploy basics
- backup/restore verification notes
- Razorpay Test Mode and Live Mode webhook setup checklist
- optional section explaining how to use Supabase Postgres by changing `DATABASE_URL` only

Do not add Terraform/CDK unless explicitly requested.
Do not add Kubernetes.
Do not expose PostgreSQL publicly.

Definition of Done:
- production builds succeed locally
- required env vars documented
- only HTTPS 443 is public in the architecture
- backend port 4000 is behind ingress
- DB 5432 is private
- live/test Razorpay separation is clear
- deployment guide is executable by a developer familiar with AWS

Stop after reporting results.
