# Private approved seed configuration

`festival-config.json` is created by the read-only local configuration exporter after management confirms all event edits are complete. It is gitignored because it contains approved public contact and payment configuration. Transfer it to the management deployment only through the authorized private handover channel.

The exporter deliberately selects configuration tables only. It does not read registration, payment, session, audit, outbox or barcode-claim history. Official barcode eligibility and the authorized administrator account/hash are written to the separate ignored `.private/handover/authorized-provisioning.json` file.

Dynamic event banners are exported separately from PostgreSQL by `npm run export:event-banners --workspace @zeal/api`. The image package is written below the ignored `.private/handover/` directory, includes only referenced optimized banner bytes and a hash manifest, and contains no credentials or student data. After configuration seeding on a target database, import it with `ZEAL_BANNER_PACKAGE_DIR=<private-directory> npm run import:event-banners --workspace @zeal/api`. Bundled `/assets/...` artwork remains part of the application and is not copied into this package.
