import { error } from '@sveltejs/kit';
import { DOC_PAGES, getDocPage } from '#lib/docs/manifest.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () => {
	return DOC_PAGES.map((p) => ({ slug: p.slug }));
};

export const load: PageLoad = ({ params }) => {
	const doc = getDocPage(params.slug);
	if (!doc) {
		error(404, `Documentation page "${params.slug}" not found.`);
	}
	return {
		slug: params.slug,
		meta: doc.meta,
		toc: doc.toc,
		prev: doc.prev,
		next: doc.next
	};
};
