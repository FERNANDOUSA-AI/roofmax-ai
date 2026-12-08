# Contributing

This is a proprietary repository. Contributions are accepted from the RoofMax AI team only.

## Workflow

1. Open an issue that describes the problem or change.
2. Create a branch from `main`.
3. Make a focused change and add or update tests.
4. Run the checks locally.
5. Open a pull request using the template.

```bash
npm ci
npm run typecheck
npm run build
npm test
```

Continuous integration runs typecheck, build, and tests on every change. All must pass before merge.

## Product rules that a change must not break

- Nothing is ever sent automatically. Every delivery passes a human approval gate.
- Google Solar segment slope areas are the sole measurement authority.
- The OnePrice Flyer is rendered inside the message body, never attached.
- No real customer data in code, tests, issues, or screenshots.

A change to any of these needs the Project Owner's approval and an entry in the [engineering record](docs/engineering-record.md).

## Roles

| Area | Owner |
| --- | --- |
| Project ownership and final approval | Fernando Guerrero |
| Product engineering | Muse |
| Design | Gemini |
| Development | DeepSeek |
| Quality assurance | Codex |
