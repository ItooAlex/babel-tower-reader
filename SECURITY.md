# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.1.x | Yes |
| 1.0.x and earlier | No; upgrade to 1.1.x |

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include affected version, platform, reproduction steps, impact, and any proof-of-concept.

If private reporting is unavailable, contact the maintainer [@ItooAlex](https://github.com/ItooAlex) through GitHub and ask for a private channel. Do not include secrets, book text, or personal data in the first message.

We aim to acknowledge a report within 5 days, agree on a disclosure window, and credit the reporter unless anonymity is requested. Please give us a reasonable window to ship a fix before public disclosure.

## Threat model

Babel Tower Reader is a local-first desktop/mobile reader. It has no account system and no project-operated server.

**Assets**

- Book files and extracted text
- Reading progress, vocabulary, highlights, review logs
- AI provider API keys
- WebDAV username/password
- Local files selected by the user

**Trust boundaries**

- Book files (EPUB/TXT/HTML) are **untrusted**. They may contain malicious HTML, scripts or links.
- AI provider responses are **untrusted**. Model output is rendered as text, not HTML.
- The Electron renderer is treated as the most exposed process. It must not receive plaintext API keys or WebDAV passwords.
- Custom AI Base URLs and WebDAV hosts are controlled by the user, but a compromised renderer could try to change them. The main process asks for confirmation before sending credentials to a new host.
- Android WebView is a weaker boundary than the Electron renderer; see residual risks.

**In scope**

- XSS or HTML injection from book content that reaches native capabilities
- Credential disclosure from Electron `safeStorage`
- SSRF or credential leakage through AI/WebDAV request handling
- Path traversal in folder sync or file bridges
- Backup/sync data causing code execution or arbitrary file writes
- Supply-chain compromise of build or release artifacts

**Out of scope**

- An attacker who already has code execution or the user's OS account
- A malicious AI provider or WebDAV server that the user deliberately configured
- Copyright/DRM circumvention
- Social engineering of the user's API key outside the app

## Implemented mitigations (v1.1.0)

- Electron preload exposes `secretSet` and `secretHas` but **not** `secretGet`.
- AI requests are built in the main process; the renderer sends provider/model/body, never an `Authorization` header.
- WebDAV requests are built in the main process; the renderer sends a relative path, never a password or absolute URL.
- Generic `http:request` was removed. AI and WebDAV have separate, narrower bridges.
- New AI/WebDAV hosts require a native confirmation dialog. Public plaintext HTTP is rejected by default.
- HTTP redirects are cancelled rather than followed, so `Authorization` cannot be forwarded to another origin by a redirect.
- Electron windows use `contextIsolation`, `sandbox`, no Node integration, no `<webview>`, a restrictive CSP, and deny all permission requests.
- Anki preview is rendered in a sandboxed iframe.
- Folder sync rejects `..`, absolute paths, backslashes and encoded traversal segments.
- Android uses Android Keystore AES-GCM for credential storage and disables arbitrary cleartext traffic.

## Residual risks

1. **Android WebView key exposure.** Android Keystore encrypts keys at rest, but the WebView still receives the plaintext key when building an HTTP request. A successful XSS in the Android WebView could read it. A full native Android network broker is not implemented in v1.1.0; Android is therefore beta.
2. **Configured providers are trusted.** A malicious or compromised AI/WebDAV host that the user approved can receive the data sent to it, including book text and credentials for that host.
3. **Unsigned builds.** Windows and current Android builds are not commercially signed. Verify SHA256 checksums from the release page before installing.
4. **Folder sync is Windows-only.** Android uses WebDAV. The folder bridge relies on the main-process allowlist; symlink edge cases should be reviewed before high-assurance use.
5. **Local device compromise.** Malware running as the same OS user can access IndexedDB, `safeStorage`, or the app's memory.

## Security testing in this repository

- `npm test` runs unit tests for pure logic.
- `test/electron-check2.mjs` checks that `secretGet`/generic `request` are absent, that AI requests work through the main process, and that WebDAV traversal is rejected.
- `test/electron-secrets-check.mjs` checks that migration leaves no plaintext key in settings and that `secrets.json` is encrypted.
- `test/electron-ui.mjs` covers import, reading, lookup and vocabulary flows.

These are regression tests, not a formal audit. Treat the application as beta software until an independent review is available.
