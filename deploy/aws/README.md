# AWS deployment

Run the entirely local release gate:

```bash
npm run deploy:check
```

Create the ignored production value file:

```bash
cp deploy/aws/deploy.env.example deploy/aws/deploy.env
chmod 600 deploy/aws/deploy.env
```

Fill every `REPLACE` value. Start with Razorpay Test Mode, then deploy:

- Prefer a non-root `AWS_PROFILE`/SSO session.
- Alternatively leave `AWS_PROFILE` empty and fill the access-key fields.
- Never use AWS root-account access keys.

```bash
npm run deploy:aws
```

If a Route 53 zone must be created, the command prints the nameservers and
stops. Delegate the domain at its registrar and rerun the same command. After
deployment, register the printed `payment.captured` webhook URL in the matching
Razorpay mode.

See [../../docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) for architecture,
ports, permissions, migrations, rollback, backup, restore, and Live Mode steps.