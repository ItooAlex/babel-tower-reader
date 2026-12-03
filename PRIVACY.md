# Privacy

Babel Tower Reader is local-first. The project operates no account system, no backend and no telemetry.

## Data the app stores locally

- Imported book files and extracted text
- Reading progress, vocabulary, highlights and review logs
- App settings (theme, typography, AI provider/model, sync endpoint)
- AI provider API keys and WebDAV password (encrypted; see below)

On Electron, credentials are encrypted with the OS credential store (`safeStorage`) and stored in the app's user-data directory. On Android, credentials are encrypted with Android Keystore AES-GCM. On the browser, the AI key is kept in memory only and is not written to IndexedDB.

## Data the app sends

| Destination | Data | When |
| --- | --- | --- |
| User-configured AI provider | Selected book text, prompt, model name | When you request translation, explanation or lookup |
| User-configured WebDAV server | Progress, vocabulary, highlights, review logs, optional book files | When you run sync |
| User-configured synced folder | Same as WebDAV | When you run folder sync on Windows |

The project does not receive this data. The destination is chosen by you in Settings.

## Data the app does not collect

- No analytics, crash reporting, advertising IDs or device fingerprints
- No account, email or phone number
- No background upload

## Third parties

AI providers and WebDAV hosts have their own privacy policies. Review them before sending book text or credentials. If you use a third-party proxy (one-api, new-api, etc.), that proxy can see the request content and the key.

## Deletion

Remove books/vocabulary in the app, clear the app's local data, or uninstall the app. To remove encrypted credentials, clear the key in Settings or delete the app's user-data directory. A `.babelbak` backup intentionally excludes credentials and sync endpoints.

## Contact

Privacy questions can be opened as a normal GitHub issue **only if they contain no personal data or secrets**. Security issues must follow [SECURITY.md](SECURITY.md).
