# PAI-DOMEN Hospitals — desktop application

## Build
Install Node.js LTS, open this folder in PowerShell, then run:

```powershell
npm install
npm start
npm run build:win
```

The Windows x64 NSIS installer is written to `dist/`.

## GitHub Actions
Use the repository's **Actions → Build Windows installer → Run workflow** action. The workflow uploads the generated `.exe` as a 30-day artifact.

## Features in 0.1.0
- Hospital directory stored locally on the Windows PC.
- Per-hospital contact info, public slug, department descriptions, status and theme.
- 30 site themes (24 standard + 6 Pro).
- Hospital public-site preview and static ZIP export.
- Per-hospital file library.
- Logo, stamp and signature image upload with square crop.
- Activity log and server URL setting.

## Not connected yet
This is a local-first desktop management tool, not yet a client for the production PAI-DOMEN database. Remote login, server-side synchronization, multi-user access, SMTP and clinical-record workflows require authenticated API endpoints and permission checks in the PHP application. Do not place real patient records in the local library until those controls are implemented and reviewed.

Stamp/signature uploads are image assets only and are not a qualified electronic signature.
