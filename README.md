# Mangalmay ZEAL 20.0 Events Portal

Phase 1 project foundation for the ZEAL 20.0 events portal. Visual screens and domain APIs will follow the approved Flowstep design in later phases.

## Stack and structure

- `apps/web`: React, TypeScript, Vite, Tailwind, React Router, TanStack Query
- `apps/api`: Express, TypeScript, Prisma 7 with PostgreSQL adapter
- `docker-compose.yml`: local PostgreSQL 17
- npm workspaces manage both apps with one lockfile

The frontend currently contains route placeholders. The backend currently exposes `GET /api/health`. Authentication, registration, payments, and admin features are reserved for later phases. Payment evidence must stay in private storage and be served only through authorized API routes.

## Prerequisites

- Node.js 24 LTS and npm
- Docker with Compose for local PostgreSQL

## Installation and environment

From `mangalmay-zeal-portal`:

```sh
npm install
```

Copy `.env.example` to `.env`, `apps/api/.env.example` to `apps/api/.env`, and `apps/web/.env.example` to `apps/web/.env`. Change the backend `SESSION_SECRET` before enabling sessions. Keep all `.env` files out of Git. The examples use local PostgreSQL on port 5433. Set `DATABASE_URL` in `apps/api/.env` to match the Compose credentials. Set `VITE_API_BASE_URL` to the API origin. Production needs a real database URL and secure secret.

## Database and Prisma

```sh
npm run db:up
npm run db:generate
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:down
```

`db:down` stops containers without removing the persistent database volume. `db:migrate` creates a development migration and needs a running database. Schema validation and client generation do not need a running database. The Phase 1 seed is intentionally empty.

## Development and checks

```sh
npm run dev
npm run typecheck
npm run lint
npm run test
npm run build
npm run format
```

Frontend: http://localhost:5173. API: http://localhost:8000. Health endpoint: http://localhost:8000/api/health. `format` writes Prettier changes across the repository.

## Upcoming phases

1. Inspect the approved Flowstep sharing URL, JSX, theme tokens, screen images, and assets.
2. Implement the approved frontend design, responsive behavior, and interactions.
3. Build domain APIs, migrations, registration, payments, and admin approval.
4. Integrate, harden security, test, and deploy.
