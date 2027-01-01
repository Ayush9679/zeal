import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import dotenv from 'dotenv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databaseName = process.argv[2] ?? '';
if (!/^zeal_isolated_test_[a-f0-9]{10}$/.test(databaseName)) {
  throw new Error('Pass the name of a dedicated zeal_isolated_test database.');
}
dotenv.config({ path: resolve(root, 'apps/api/.env'), quiet: true });
const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1', '::1'].includes(databaseUrl.hostname) || databaseUrl.port !== '5433' || decodeURIComponent(databaseUrl.pathname.slice(1)) !== 'zeal_dev') {
  throw new Error('Runtime smoke setup requires the verified local PostgreSQL server connection.');
}
databaseUrl.pathname = `/${databaseName}`;
process.env.DATABASE_URL = databaseUrl.toString();
process.env.EXPECTED_DATABASE_NAME = databaseName;
process.env.NODE_ENV = 'test';
process.env.REGISTRATION_ENABLED = 'true';
process.env.EMAIL_ENABLED = 'false';
process.env.SESSION_SECRET = 'isolated-runtime-smoke-secret-32-characters';
process.env.FRONTEND_URL = 'http://127.0.0.1:4173';

const source = JSON.parse(await readFile(resolve(root, 'apps/api/prisma/seed-data/festival-config.json'), 'utf8'));
const { createApp } = await import(pathToFileURL(resolve(root, 'apps/api/dist/app.js')).href);
const apiServer = createApp().listen(0, '127.0.0.1');
const vite = spawn(process.execPath, [
  resolve(root, 'node_modules/vite/bin/vite.js'), 'preview',
  '--host', '127.0.0.1', '--port', '4173', '--strictPort',
], { cwd: resolve(root, 'apps/web'), env: process.env, stdio: 'ignore', windowsHide: true });

async function waitFor(url, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      await new Promise((done) => setTimeout(done, 250));
    }
  }
  throw new Error(`Service did not become ready at ${url}.`);
}

async function check(response, label) {
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}.`);
  return response;
}

try {
  await new Promise((resolveReady, reject) => {
    apiServer.once('listening', resolveReady);
    apiServer.once('error', reject);
  });
  const apiUrl = `http://127.0.0.1:${apiServer.address().port}`;
  const frontendUrl = 'http://127.0.0.1:4173';
  const [health, eventsResponse, departmentsResponse, collegesResponse, coordinatorsResponse, settingsResponse, adminPage] = await Promise.all([
    check(await waitFor(`${apiUrl}/api/health`), 'API health'),
    check(await fetch(`${apiUrl}/api/events`), 'Public event catalogue'),
    check(await fetch(`${apiUrl}/api/departments`), 'Department catalogue'),
    check(await fetch(`${apiUrl}/api/colleges`), 'College dropdown'),
    check(await fetch(`${apiUrl}/api/public/student-coordinators`), 'Student coordinator directory'),
    check(await fetch(`${apiUrl}/api/settings/public`), 'Public portal settings'),
    check(await waitFor(`${frontendUrl}/admin/login`), 'Admin login route'),
  ]);
  const [events, departments, colleges, coordinators, settings] = await Promise.all([
    eventsResponse.json(), departmentsResponse.json(), collegesResponse.json(), coordinatorsResponse.json(), settingsResponse.json(),
  ]);
  const expectedPublic = source.events.filter((event) => event.published && !event.archived && !event.cancelled);
  const unavailableEvents = events.filter((event) => !event.registrationOpen).map((event) => event.slug);
  const missingEvents = expectedPublic.filter((expected) => !events.some((event) => event.slug === expected.slug)).map((event) => event.slug);
  if (events.length !== expectedPublic.length || unavailableEvents.length || missingEvents.length) {
    throw new Error(`Live public catalogue or registration availability differs from the approved source: ${JSON.stringify({ expected: expectedPublic.length, actual: events.length, unavailableEvents, missingEvents })}`);
  }
  if (departments.length !== source.departments.length || colleges.length !== source.colleges.length || coordinators.length !== source.studentCoordinators.length) {
    throw new Error('Live department, college or student coordinator directory count differs from the approved source.');
  }
  if (settings.qrStorageKey !== source.settings.qrStorageKey || settings.upiId !== source.settings.upiId) {
    throw new Error('Live public payment configuration differs from the approved source.');
  }

  const assetPaths = new Set([
    '/assets/mangalmay-logo.webp', '/assets/mangalmay-favicon.webp', '/assets/wordmark.webp',
    '/assets/hero-stage.webp', '/assets/phonepe.webp', '/assets/phonepe-qr.png',
    ...expectedPublic.map((event) => event.artworkKey?.replace(/\.png$/i, '.webp')).filter(Boolean),
  ]);
  for (const path of assetPaths) await check(await fetch(`${frontendUrl}${path}`), `Asset ${path}`);
  const adminHtml = await adminPage.text();
  if (!adminHtml.includes('Mangalmay ZEAL 25.0')) throw new Error('Admin SPA route did not load the production frontend shell.');
  const qr = await fetch(`${frontendUrl}/assets/phonepe-qr.png`);
  if (!qr.headers.get('content-type')?.includes('image/png')) throw new Error('Payment QR was not served as a PNG image.');

  console.log(JSON.stringify({
    result: 'passed', database: databaseName,
    apiHealth: (await health.json()).status,
    frontendAdminRoute: 'loaded',
    liveEvents: events.length,
    departments: departments.length,
    colleges: colleges.length,
    studentCoordinators: coordinators.length,
    registrationAvailability: 'enabled for all approved public events',
    paymentQr: 'served as image/png',
    publicAssetsServed: assetPaths.size,
    emailSent: false,
  }, null, 2));
} finally {
  vite.kill();
  await new Promise((done) => apiServer.close(done));
}
