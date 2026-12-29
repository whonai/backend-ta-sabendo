import { Router } from 'express';
import EventModel from '../models/event';

const router = Router();

function slugifyText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildEventSeoPath(evt: {
  id?: string;
  title?: string;
  citySlug?: string;
  municipalityName?: string;
  municipalityUf?: string;
}): string {
  const id = encodeURIComponent(String(evt.id || '').trim());
  const titleSlug = slugifyText(String(evt.title || 'evento')) || 'evento';
  const rawCity =
    String(evt.citySlug || '').trim() ||
    [evt.municipalityName, evt.municipalityUf].filter(Boolean).join('-');
  const city = slugifyText(rawCity);
  if (city) {
    return `/evento/${city}/${titleSlug}--${id}`;
  }
  return `/evento/${titleSlug}--${id}`;
}

router.get('/', async (_req, res) => {
  try {
    const siteUrl = (
      process.env.PUBLIC_SITE_URL ||
      process.env.FRONTEND_URL ||
      'https://girocultural.com.br'
    )
      .trim()
      .replace(/\/+$/, '');

    const todayYmd = new Date().toISOString().slice(0, 10);

    const events = await EventModel.find({
      status: 'published',
      $or: [
        { expiresAt: { $gte: new Date() } },
        { date: { $gte: todayYmd } },
      ],
    })
      .select({
        id: 1,
        title: 1,
        citySlug: 1,
        municipalityName: 1,
        municipalityUf: 1,
        updatedAt: 1,
      })
      .sort({ startDate: 1 })
      .limit(10000)
      .lean();

    const staticRoutes = [
      { loc: `${siteUrl}/`, changefreq: 'hourly', priority: '1.0' },
      { loc: `${siteUrl}/eventos`, changefreq: 'hourly', priority: '0.9' },
      { loc: `${siteUrl}/mapa`, changefreq: 'hourly', priority: '0.9' },
      { loc: `${siteUrl}/ta-rolando`, changefreq: 'always', priority: '0.9' },
    ];

    const urlEntries: string[] = staticRoutes.map(
      (r) =>
        `  <url>\n    <loc>${escapeXml(r.loc)}</loc>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
    );

    for (const row of events) {
      const evt = row as Record<string, unknown>;
      const id = String(evt.id || '').trim();
      if (!id) continue;

      const path = buildEventSeoPath({
        id,
        title: String(evt.title || ''),
        citySlug: String(evt.citySlug || ''),
        municipalityName: String(evt.municipalityName || ''),
        municipalityUf: String(evt.municipalityUf || ''),
      });

      const lastmodRaw = String(evt.updatedAt || '').trim();
      const lastmodTag = lastmodRaw ? `\n    <lastmod>${escapeXml(lastmodRaw.slice(0, 10))}</lastmod>` : '';

      urlEntries.push(
        `  <url>\n    <loc>${escapeXml(`${siteUrl}${path}`)}</loc>${lastmodTag}\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>`
      );
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.status(200).send(xml);
  } catch (err) {
    console.error('[sitemap] erro ao gerar sitemap.xml:', err);
    res.status(500).type('text/plain').send('Erro ao gerar sitemap');
  }
});

export default router;
