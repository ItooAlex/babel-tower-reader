# Changelog

All notable changes are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows [Semantic Versioning](https://semver.org/).

## [1.1.1] - 2026-12-03

### Fixed

- Electron broker requests are restricted to origins approved by the AI/WebDAV configuration flow; redirects remain same-origin only.
- EPUB/FB2 metadata and Anki text fields now use DOM text extraction instead of regex HTML stripping.
- Corrected the Android network documentation to match the current WebView request path.

### Changed

- Android versionCode 8 / versionName 1.1.1.

## [1.1.0] - 2026-12-03

### Security

- Electron: removed `secretGet` from the preload bridge; the renderer can only query whether a key exists and write a key.
- Electron: AI requests are now built and sent by the main process. The renderer sends provider, Base URL, model and body, never an `Authorization` header or API key.
- Electron: WebDAV requests use a `sync:request` bridge with a relative path; the main process attaches Basic Auth from `safeStorage`.
- Electron: removed the generic `http:request` proxy. New AI/WebDAV hosts require a native confirmation; public plaintext HTTP is rejected.
- Electron: HTTP redirects are cancelled rather than followed, preventing credentials from being forwarded to another origin.
- Electron: enabled `sandbox`, `contextIsolation`, disabled `<webview>`, added a strict CSP and denied permission requests.
- WebDAV/folder sync: reject `..`, absolute paths, backslashes and encoded traversal segments; filter unsafe remote filenames.
- Android: credentials are encrypted with Android Keystore AES-GCM; cleartext HTTP is disabled except loopback, with `networkSecurityConfig`.

### Added

- MIT license, third-party notices and brand notice.
- `SECURITY.md`, `PRIVACY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, issue/PR templates.
- Vitest unit-test setup and CI, CodeQL, Dependabot and release workflows.
- `README.en.md` and open-source download/security documentation.

### Changed

- Repository/package name is `babel-tower-reader`; product name remains “巴别塔阅读 / Babel Reader”.
- Version is now shown from `package.json` at build time.
- Android versionCode 7 / versionName 1.1.0.
- Internal security review/fix logs are kept out of the public tree by default; `SECURITY.md` contains the public threat model.

### Known limitations

- Android still uses the WebView to make AI/HTTP requests; a full native Android network broker is not implemented. Android is beta.
- Windows and Android builds are not commercially code-signed.
- PDF import remains removed; no DRM/MOBI/AZW3 support.

## [1.0.5] - 2026-11-30

### Fixed

- Anki preview XSS could reach Electron preload capabilities; preview is now sandboxed and untrusted content is not injected as HTML.
- FSRS clock/`reviewedAt` handling and due-date calculations.
- Anki duplicate export/GUID collisions and answer leakage in templates.
- Android WebDAV binary upload/download handling.
- Backup and sync malformed-data handling; invalid remote state no longer overwrites local data.
- Review-write atomicity and duplicate review logs.

### Added

- New icon set for Windows, Android, favicon and splash.
- Windows portable build and Android debug build.

[1.1.1]: https://github.com/ItooAlex/babel-tower-reader/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/ItooAlex/babel-tower-reader/compare/v1.0.5...v1.1.0
[1.0.5]: https://github.com/ItooAlex/babel-tower-reader/releases/tag/v1.0.5
