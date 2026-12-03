# Third-Party Notices

Babel Tower Reader (巴别塔阅读) is distributed under the MIT License. It depends on open-source packages whose licenses remain with their respective authors.

## Runtime dependencies

| Package | License | Purpose |
| --- | --- | --- |
| React / React DOM | MIT | UI |
| Zustand | MIT | Local state |
| JSZip | MIT OR GPL-3.0-or-later (this project uses MIT) | EPUB and backup archives |
| sql.js | MIT | In-browser SQLite for Anki `.apkg` generation |
| ts-fsrs | MIT | FSRS-6 scheduling |
| Electron | MIT | Desktop runtime |
| Capacitor | MIT | Android runtime |
| @capacitor/filesystem, @capacitor/share | MIT | Android file/share bridges |

## Build and development dependencies

| Package | License |
| --- | --- |
| Vite | MIT |
| Vitest | MIT |
| TypeScript | Apache-2.0 |
| electron-builder | MIT |
| Puppeteer Core | Apache-2.0 |
| concurrently, cross-env, wait-on | MIT |
| @vitejs/plugin-react | MIT |

## Electron / Chromium

Electron bundles Chromium and other third-party components. Their license files are included by the Electron distribution and by electron-builder in the packaged application (`LICENSE.electron.txt`, `LICENSES.chromium.html`). If a packaged build does not contain them, add the files from the Electron release to the installer resources.

## Conceptual references

The project's architecture and product design learned from Readium/Thorium, Foliate, Koodo Reader, epub.js and Anki. No source code from those projects is intentionally copied into this repository. If a future contribution does copy code, the contributor must add the corresponding license notice and comply with that project's license.

## Artwork

The application icon, favicon set, Android launcher assets and screenshots were created for this project by the project owner. They are not automatically granted as trademarks under the MIT License; see `NOTICE`.
