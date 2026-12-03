# PAI-DOMEN MIS 4.6 — integration patch

This repository branch contains the API integration layer for the existing PAI-DOMEN PHP/MySQL application.

## Important
The legacy web application baseline is distributed separately as the complete project archive. This repository started with only a README, so this branch is an integration patch, not a standalone copy of every original PHP page.

Apply the files in this branch to the matching full PAI-DOMEN project version. Keep the existing server-side `config/database.php`, `storage/` and `storage/installed.lock` on an installed site. Do not run `install.php` again during an update.

## Integration
- PHP API: `/api/v1`
- Existing MySQL/MariaDB database configured by the site's installer
- Bearer-token login for staff, patients and hospital accounts
- Read-only profile, dashboard, patients, appointments, documents and patient notifications
- Native Android client integration is part of the full 4.6 archive

See [API_INTEGRATION_RU.md](API_INTEGRATION_RU.md) for deployment steps and limitations.

Do not use production patient data until the API permissions, hospital isolation, backup/restore and applicable medical privacy requirements have been independently audited.
