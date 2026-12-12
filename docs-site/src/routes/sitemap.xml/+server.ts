import { SITE } from '#lib/config/site.js';
import { DOC_PAGES } from '#lib/docs/manifest.js';
import type { RequestHandler } from './$types';

export const prerender = true;

export const GET: RequestHandler = () => {
	const base = SITE.siteUrl.replace(/\/$/, '');
	const urls = [`${base}/`, ...DOC_PAGES.map((doc) => `${base}/docs/${doc.slug}`)];

	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((loc) => `  <url><loc>${loc}</loc></url>`).join('\n')}
</urlset>
`;

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8'
		}
	});
};
