import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dist = resolve('dist');
const base = process.env.VITE_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '');
const publicPaths = ['/', '/events'];
const robots = [
  'User-agent: *',
  'Allow: /',
  // Keep SPA private and transactional routes crawlable so bots can see their
  // client-rendered noindex metadata. API authorization protects private data.
  ...(base && /^https:\/\//i.test(base) ? [`Sitemap: ${base}/sitemap.xml`] : []),
  '',
].join('\n');
await writeFile(resolve(dist, 'robots.txt'), robots);

if (base && /^https:\/\//i.test(base)) {
  const urls = publicPaths.map((path) => `  <url><loc>${base}${path}</loc></url>`).join('\n');
  await writeFile(resolve(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
}
