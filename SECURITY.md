# Security Policy

## Supported version

Security fixes apply to the current production deployment.

## Reporting a vulnerability

**Do not open a public issue.** Contact RoofMax USA privately through [roofmaxusa.com](https://roofmaxusa.com). Include:

- A description of the issue and its impact
- Steps to reproduce
- The affected page or component

Do not include real homeowner or customer data in the report.

## Security posture

- The application sits behind a Cloudflare Access sign-in.
- Nothing is sent to a customer without human approval.
- The system defines no cron triggers and no webhooks.

## Handling rules for contributors

- Never commit secrets. `.env.example` holds variable names only.
- Never commit customer, owner, or property data, including screenshots that show it.
- Rotate any credential that is exposed, then report it.
