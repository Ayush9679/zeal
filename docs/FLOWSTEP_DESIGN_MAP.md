# Flowstep design map

Source: https://app.flowstep.ai/file?activeFileId=cec3812e-fd7a-4998-abc7-26c908fcfa18

All 14 screens were inspected through Flowstep MCP using `list-screens`, `get-screen-jsx`, and `get-screen-image`. The file uses the **Mangalmay Light** theme (Inter body, Manrope headings) with white surfaces, lavender pink accents, and magenta primary actions. Older screen prompts mention earlier editions; the current portal uses **ZEAL 25.0**.

| Screen                | Screen ID                              | Route                    |
| --------------------- | -------------------------------------- | ------------------------ |
| Landing Page          | `895fb331-8511-45b2-b4bf-e6c78364e7f1` | `/`                      |
| Explore Events        | `0567c134-db29-4dec-8c30-71252b4aca3b` | `/events`                |
| Event Details         | `de50c5b3-7e94-4c6e-b2e2-d9c94933f12a` | `/events/:slug`          |
| Student Registration  | `35bfae40-6a0d-4412-8c87-d71da772c3c2` | `/register`              |
| Payment Details       | `d6bffde4-d7c6-4682-8538-331651d3f7f2` | `/payment`               |
| Application Submitted | `cca8d333-3e24-49e8-ab75-25a73e518ce9` | `/application-submitted` |
| Application Status    | `85d4b0e6-ffa4-4254-ab75-ae0107f33f27` | `/application-status`    |
| Admin Login           | `2ff08e24-b55b-4a66-9453-2de42fa1ce58` | `/admin/login`           |
| Admin Dashboard       | `cbbe4cc4-428d-4d19-b4c2-610368c337ad` | `/admin`                 |
| Event Registrations   | `a2272262-eeb5-4f4e-a2d6-f791c6f77d98` | `/admin/registrations`   |
| Manage Events         | `75b8f60e-de4e-48eb-a35a-1bbc2ec74ee9` | `/admin/events`          |
| Payment Reviews       | `d7371d11-5965-46f7-a26b-9dd7aa0238b4` | `/admin/payment-reviews` |
| Departments           | `0e2e3f4a-d19a-4ffd-b6e6-99ed084d848f` | `/admin/departments`     |
| Admin Settings        | `3a2d1982-105e-4a87-98ff-885a677bcd23` | `/admin/settings`        |

## Shared components

- Public: announcement bar, institutional header, footer, event cards, filter controls, registration stepper.
- Admin: light sidebar and top bar, cards, tables, status badges, dialogs, charts, and demo payment viewer.
- The public header and admin shell appear as shared fragments in the Flowstep JSX and are implemented once in React.

## Assets

- Local crops extracted from approved Flowstep renders are served as optimized WebP assets in `apps/web/public/assets`; legacy PNG/JPEG paths from database settings resolve to those WebP files in the frontend. The lossless campus QR remains PNG.
- Quiz Competition uses the approved magenta trophy treatment because no quiz artwork is present.
- Flowstep asset URLs returned HTTP 401 when accessed directly, so local crops are used. The unused demo receipt crop is not shipped in the public asset directory.

## Missing or unconfirmed states

- Fees, festival dates and times, payment QR, UPI ID, and coordinator details are intentionally unconfirmed in the designs. The prototype labels them as such.
- Flowstep contains no separate approved 404 screen; the app uses a simple light-theme fallback.
- Flowstep provides desktop screens only; responsive layouts follow the screens' Tailwind breakpoints and were adapted for mobile.
