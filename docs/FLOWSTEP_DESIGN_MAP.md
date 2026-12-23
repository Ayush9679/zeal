# Flowstep design map

Reference: `https://app.flowstep.ai/file?activeFileId=cec3812e-fd7a-4998-abc7-26c908fcfa18`

## Access status

The Flowstep MCP tools are not available in this environment. The plugin directory returned no Flowstep connector. The web reader returned an internal error for the shared file, browser access was unavailable, and no Flowstep export or assets were present in the workspace. No screen image, JSX, screen ID, typography specification, or asset has been inspected. This map must be completed from a Flowstep export before visual implementation.

## Routes requested by the Phase 2 brief

These are requested application routes, **not verified Flowstep screen names or IDs**.

| Planned screen        | Flowstep screen ID | Route                    |
| --------------------- | ------------------ | ------------------------ |
| Homepage              | Unavailable        | `/`                      |
| Explore events        | Unavailable        | `/events`                |
| Event details         | Unavailable        | `/events/:slug`          |
| Student details       | Unavailable        | `/register`              |
| Payment details       | Unavailable        | `/payment`               |
| Application submitted | Unavailable        | `/application-submitted` |
| Application status    | Unavailable        | `/application-status`    |
| Admin login           | Unavailable        | `/admin/login`           |
| Dashboard             | Unavailable        | `/admin`                 |
| Manage events         | Unavailable        | `/admin/events`          |
| Registrations         | Unavailable        | `/admin/registrations`   |
| Payment reviews       | Unavailable        | `/admin/payment-reviews` |
| Departments           | Unavailable        | `/admin/departments`     |
| Settings              | Unavailable        | `/admin/settings`        |

## Components and assets to verify against the export

The brief calls for a public header, announcement bar, ZEAL wordmark, hero, event cards, registration stepper, payment uploader, status badges, admin navigation, tables, dialogs, and dashboard cards. Their appearance and composition remain unverified.

Required original assets include the ZEAL 20.0 wordmark, hero artwork, event banners, branding images, and payment QR placeholder. Do not substitute invented artwork for these approved assets. The provided color tokens remain in `apps/web/src/styles/global.css`.
