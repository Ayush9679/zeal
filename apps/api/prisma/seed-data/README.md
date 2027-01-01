# Private approved seed configuration

`festival-config.json` is created by the read-only local configuration exporter after management confirms all event edits are complete. It is gitignored because it contains approved public contact and payment configuration. Transfer it to the management deployment only through the authorized private handover channel.

The exporter deliberately selects configuration tables only. It does not read registration, payment, session, audit, outbox or barcode-claim history. Official barcode eligibility and the authorized administrator account/hash are written to the separate ignored `.private/handover/authorized-provisioning.json` file.
