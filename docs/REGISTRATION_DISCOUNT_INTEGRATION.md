# Registration and Mangalmay student discount

The API validates registration participation mode and team bounds from the event configuration. It calculates payable amounts server-side from the current event fee and participation policy, stores a fee snapshot, and rejects client-supplied price fields. Uploaded payment proof is stored privately and retrieved only by authorized staff.

## Official barcode eligibility

The production verifier checks participant Mangalmay barcode values against the `CollegeStudent` table. The official dataset is not part of public source control. After management receives the private handover package, import it against the explicitly named fresh database:

```sh
EXPECTED_DATABASE_NAME=management_portal
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/management_portal?schema=public
ZEAL_PRIVATE_PACKAGE=/secure/path/authorized-provisioning.json
npm run import:official-barcodes --workspace @zeal/api
```

Use the deployment secret store for `DATABASE_URL` and set `EXPECTED_DATABASE_NAME` to the exact database path. The example assignment lines illustrate values only; do not save credentials in source files. The import validates the expected 4,761 unique values, uses conflict-safe insertion, and does not import historical claims.

## Pricing rules

- Verified eligible students receive a 50% discount per participant under the approved rules.
- An individual event priced at ₹50 receives no student discount.
- Fixed-team pricing remains per team, with its existing one-discount-per-team policy.
- Duplicate discount claims are prevented by a unique event/barcode constraint.
- Group participant verification is performed for each supplied participant barcode.

Management should verify student eligibility data, an individual ₹50 event and fixed-team pricing in a staging database before opening public registration. Do not use sample barcodes or synthetic registrations in the handover package.
