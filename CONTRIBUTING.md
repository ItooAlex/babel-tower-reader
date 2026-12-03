# Contributing

Thanks for helping improve Babel Tower Reader. This is a small local-first project; focused pull requests are easier to review than large rewrites.

## Before you start

- Read [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md).
- For a bug, open an issue with the version, platform and reproduction steps.
- For a security issue, do **not** open a public issue; follow SECURITY.md.
- For a new format, AI provider or sync backend, open an issue first so the data model and security boundary can be agreed.

## Development setup

Requirements: Node.js 24+, npm 10+. Windows builds need Windows 10/11; Android needs JDK 21 and Android SDK 35.

```powershell
npm ci
npm run dev
npm test
npm run build
```

For the Electron shell:

```powershell
npm run electron:dev
```

For Android:

```powershell
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

## Pull request checklist

- [ ] The change is scoped to one problem.
- [ ] `npm run build` passes.
- [ ] `npm test` passes (or the PR explains why a test cannot run).
- [ ] New behavior has a test or a manual verification note.
- [ ] No API keys, passwords, `.env`, `secrets.json`, keystore, `local.properties`, `release/` binaries or test profiles are committed.
- [ ] Security-sensitive changes explain the threat model impact in the PR description.
- [ ] New dependencies have a compatible license and are added to `THIRD_PARTY_NOTICES.md`.
- [ ] UI text is in Chinese (the primary UI language); code comments may be Chinese or English.

## Code style

- TypeScript, React function components, 2-space indentation.
- Keep core logic (`src/core`) independent of React and the DOM where practical.
- Do not put credentials in `AppSettings`, backups, sync state or logs.
- Prefer a narrow IPC bridge over a generic “request anything” API.
- Do not add telemetry, analytics or a project-operated backend without a separate design discussion.

## Commit messages

Use a short imperative subject, optionally with a scope:

```text
fix(security): build AI requests in the main process
feat(reader): add paragraph spacing control
docs: add Android beta limitations
```

## Tests

- Unit tests live next to the core logic or under `test/` with the `*.test.ts` suffix and run with Vitest.
- Existing `test/*.mjs` scripts are manual/browser E2E checks; they are not all suitable for CI.
- If you add a network mock, keep it local (`127.0.0.1`) and never point tests at a real provider with a real key.

## License

By contributing, you agree that your contribution is licensed under the project's MIT License. Do not paste code from a project with an incompatible license; if you adapt code, add the required notice and update `THIRD_PARTY_NOTICES.md`.
