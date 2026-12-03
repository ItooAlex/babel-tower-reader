# Babel Tower Reader

> A local-first EPUB reader for English original books: bilingual AI reading, sentence explanations, vocabulary, Anki export and cross-device sync.
> Windows (Electron) + Android (Capacitor). No account. Bring your own API key.

[中文说明](README.md) · [MIT License](LICENSE) · [Releases](https://github.com/ItooAlex/babel-tower-reader/releases)

> Status: v1.1.1. Windows portable builds are available; Android is currently a debug/beta APK. Neither is commercially code-signed, so the OS may warn about an unknown developer.
>
> Name note: this project is not affiliated with any other product or organization called “Babel Reader”. The repository name `babel-tower-reader` is used to reduce confusion. Do your own trademark search before commercial distribution or app-store release.

## What it solves

Reading an English original is not mainly a vocabulary problem. It is three interruptions:

1. You stop every page to look up words.
2. Lookups are scattered across browser tabs and never reviewed.
3. Progress is lost when you switch devices.

Babel Tower Reader keeps all three in one local app: sentence-level bilingual text, double-click lookup with one-tap vocabulary capture, FSRS review and Anki export, plus progress/vocabulary/highlight sync over WebDAV or a synced folder.

## Features

- EPUB / TXT / Markdown / HTML / FB2
- Custom multi-column pagination; position is stored as chapter + block, not page number
- Typography panel: font family, size, line height, letter spacing, paragraph spacing, page width, justification, hyphenation, five paper themes
- Directory drawer, chapter navigation, keyboard and touch paging
- AI bilingual mode: paragraph or sentence-level translation, prefetched on page turn and cached by source hash
- Sentence deep-dive: translation, literal reading, syntax skeleton, grammar notes, key words, tone hints
- Word lookup: lemma, IPA, POS, contextual meaning, English definition, examples, collocations, CEFR level, etymology
- Providers: DeepSeek, OpenAI, Anthropic Claude, Google Gemini, Xiaomi MiMo, Moonshot, Zhipu GLM, Qwen, SiliconFlow, OpenRouter, Ollama and any OpenAI-compatible endpoint
- FSRS-6 spaced repetition, review logs, SM-2 migration
- Anki `.apkg` export with four presets and custom field templates; TSV export
- WebDAV / synced-folder sync with field-level merge and tombstones
- Local `.babelbak` backup and merge restore
- No telemetry, no server, no account

## Security model

- **Local-first.** Books, notes and review data live in IndexedDB by default.
- **Electron key isolation.** The renderer can only ask whether a key exists (`secretHas`) and write a key (`secretSet`). It cannot read a key (`secretGet` is not exposed). AI requests and WebDAV requests are built in the Electron main process; the main process attaches credentials.
- **Host approval.** A new custom AI Base URL or WebDAV host requires a native confirmation dialog. Public plaintext HTTP is rejected by default.
- **No generic HTTP proxy.** The old `window.babel.request` bridge was removed.
- **Android is beta.** Android Keystore encrypts credentials at rest, but the WebView still holds the plaintext key when making a request. A full native Android network broker is still on the roadmap.

Read [SECURITY.md](SECURITY.md) before deploying this in a high-risk environment.

## Download

Use [GitHub Releases](https://github.com/ItooAlex/babel-tower-reader/releases/latest):

- Windows: `BabelReader-<version>-portable.exe` or the NSIS installer
- Android: `BabelReader-<version>-android.apk` (debug/beta, unsigned)
- Each release has `SHA256SUMS.txt`

The `release/` directory is local build output and is not committed.

## Quick start

Requirements: Node.js 24+, npm 10+. Windows builds need Windows 10/11; Android builds need JDK 21 and Android SDK 35.

```powershell
npm ci
npm run dev       # browser mode: http://localhost:5173
npm run build     # typecheck + Vite build
npm test          # Vitest unit tests
```

### Windows

```powershell
npm run electron:dev
npm run electron:portable
npm run electron:build
```

### Android

```powershell
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

A release APK needs your own keystore, injected through environment variables or GitHub Secrets. Never commit a keystore.

### Browser only

Browser mode has no native file dialog or OS credential store. The AI key is kept in memory only and must be re-entered after refresh. Browser mode cannot defend against XSS; do not use it for untrusted books.

## Configure AI

Settings → AI service → choose a provider → enter your API key. The default is DeepSeek. Any OpenAI-compatible endpoint can be used via “Custom”. A new host triggers a native confirmation dialog; use HTTPS for public hosts.

## Configure sync

Settings → Sync → WebDAV or folder. Examples:

- Nutstore: `https://dav.jianguoyun.com/dav/your-folder` (use an app password)
- Nextcloud: `https://your.host/remote.php/dav/files/username/Books`
- Folder sync: Windows only; choose a OneDrive/Syncthing directory

Both devices must use the same remote directory. Merge is field-level “newest wins”, not whole-file overwrite.

> Android permits HTTPS by default; cleartext HTTP is allowed only for `localhost`/`127.0.0.1`. For a LAN Ollama/WebDAV over HTTP, use HTTPS or a reverse proxy on Android. Windows asks for confirmation before using a private-network HTTP host.

## Development

```powershell
npm ci
npm run dev
npm test
npm run build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow, and [docs/架构设计.md](docs/架构设计.md) for architecture notes.

## Known limitations

- EPUB text and images only; book scripts and custom CSS are not executed
- No DRM; no MOBI/AZW3 (convert with Calibre)
- PDF import was removed in v1.0.5; old records are kept but cannot be opened
- Sync is manual/startup, at most once per 30 minutes
- FSRS uses official FSRS-6 default weights; personal parameter training is not implemented
- Android has no streaming AI output and no full native network broker yet
- Windows and Android builds are not commercially code-signed

## License

MIT. See [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [NOTICE](NOTICE). The project name and icon are not granted as trademarks under the MIT License.
