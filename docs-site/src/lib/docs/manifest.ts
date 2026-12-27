import type { Component } from 'svelte';
import type { DocumentText, TextSection } from 'mdsvex';

export interface DocNavItem {
	slug: string;
	title: string;
	shortTitle: string;
	description: string;
	section: 'Guide' | 'Reference' | 'Platform';
	order: number;
	readTime: string;
}

export interface DocTocItem {
	id: string;
	title: string;
	depth: number;
}

export interface DocSearchEntry {
	slug: string;
	pageTitle: string;
	section: DocNavItem['section'];
	heading: string;
	id?: string;
	href: string;
	excerpt: string;
	searchText: string;
}

export const DOC_PAGES: readonly DocNavItem[] = [
	{
		slug: 'getting-started',
		title: 'Getting Started',
		shortTitle: 'Getting Started',
		description:
			'Requirements, local Bun and PostgreSQL setup, Docker Compose (including the MCP profile), migrations, and the demo workspace.',
		section: 'Guide',
		order: 1,
		readTime: '5 min'
	},
	{
		slug: 'core-concepts',
		title: 'Core Concepts',
		shortTitle: 'Core Concepts',
		description:
			'Activities, Activity Blocks, first-class Todos (priority, due dates, checklists), Routines (including monthly dates & archiving), 3-mode timers, duration calibration, Focus Levels, and the Overnight Day Cycle.',
		section: 'Guide',
		order: 2,
		readTime: '10 min'
	},
	{
		slug: 'daily-workflow',
		title: 'Daily Workflow',
		shortTitle: 'Daily Workflow',
		description:
			'Execute in Today with live minute-by-minute budgets and inline checklists, balance Tomorrow capacity, drag-and-drop on Calendar, and review focus quality in Statistics.',
		section: 'Guide',
		order: 3,
		readTime: '9 min'
	},
	{
		slug: 'keyboard-shortcuts',
		title: 'Keyboard Shortcuts',
		shortTitle: 'Keyboard Shortcuts',
		description:
			'Linear-style single-key actions, Vim navigation, unified timer and Quick Add shortcuts, fuzzy Mod+K palette, and modal keymaps.',
		section: 'Reference',
		order: 4,
		readTime: '5 min'
	},
	{
		slug: 'architecture',
		title: 'Architecture & Self-Hosting',
		shortTitle: 'Architecture & Self-Hosting',
		description:
			'Layered SvelteKit architecture (#lib/*, domain/, ui/, stores/), unified active_timers, migrations 0010–0013, 5-locale Paraglide i18n, and Docker self-hosting.',
		section: 'Platform',
		order: 5,
		readTime: '9 min'
	},
	{
		slug: 'mcp-server',
		title: 'MCP Server & Eval Harness',
		shortTitle: 'MCP Server',
		description:
			'Connect AI agents via stdio or hardened Streamable HTTP (rate limits, timeouts, redacted audit log, Docker --profile mcp) with 14 tools, 3 resources, 2 prompts, and the multi-runner eval lab.',
		section: 'Platform',
		order: 6,
		readTime: '8 min'
	},
	{
		slug: 'ai-assistant',
		title: 'AI Assistant & Form Assist',
		shortTitle: 'AI Assistant',
		description:
			'System 1 Form Assist and Mod+K Intent Router (gemini-decision-2), System 2 streaming assistant over HTTP MCP, W3C OTLP observability, and AES-256-GCM encrypted BYOK settings.',
		section: 'Platform',
		order: 7,
		readTime: '7 min'
	},
	{
		slug: 'roadmap',
		title: 'AI Roadmap',
		shortTitle: 'AI Roadmap',
		description:
			'Four-layer intelligence roadmap combining statistical duration calibration, calibrated Decision Models, selective System 2 LLMs, and MCP client integration.',
		section: 'Platform',
		order: 8,
		readTime: '4 min'
	}
] as const;

export const DOC_SECTIONS: readonly { label: DocNavItem['section']; items: DocNavItem[] }[] = (
	['Guide', 'Reference', 'Platform'] as const
).map((label) => ({
	label,
	items: DOC_PAGES.filter((p) => p.section === label)
}));

interface MdsvexModule {
	default: Component;
	metadata?: Record<string, unknown>;
}

const componentModules = import.meta.glob<MdsvexModule>('/src/content/docs/*.md', {
	eager: true
});

const textModules = import.meta.glob<DocumentText>('/src/content/docs/*.md', {
	eager: true,
	query: '?text',
	import: 'default'
});

function slugFromPath(path: string): string {
	const match = /\/([^/]+)\.md$/.exec(path);
	return match?.[1] ?? '';
}

const componentsBySlug = new Map<string, MdsvexModule>();
for (const [path, mod] of Object.entries(componentModules)) {
	componentsBySlug.set(slugFromPath(path), mod);
}

const textBySlug = new Map<string, DocumentText>();
for (const [path, docText] of Object.entries(textModules)) {
	textBySlug.set(slugFromPath(path), docText);
}

export function getDocPage(slug: string): {
	meta: DocNavItem;
	Component: Component;
	toc: DocTocItem[];
	prev: DocNavItem | null;
	next: DocNavItem | null;
} | null {
	const index = DOC_PAGES.findIndex((p) => p.slug === slug);
	if (index === -1) return null;

	const meta = DOC_PAGES[index];
	const mod = componentsBySlug.get(slug);
	if (!mod) return null;

	const docText = textBySlug.get(slug);
	const toc: DocTocItem[] = (docText?.sections ?? [])
		.filter((s: TextSection) => s.depth >= 2 && s.depth <= 3 && Boolean(s.id) && Boolean(s.heading))
		.map((s: TextSection) => ({
			id: s.id!,
			title: s.heading,
			depth: s.depth
		}));

	return {
		meta,
		Component: mod.default,
		toc,
		prev: index > 0 ? DOC_PAGES[index - 1] : null,
		next: index < DOC_PAGES.length - 1 ? DOC_PAGES[index + 1] : null
	};
}

function summarizeText(raw: string, maxLen = 130): string {
	const cleaned = raw.replace(/\s+/g, ' ').trim();
	if (cleaned.length <= maxLen) return cleaned;
	return `${cleaned.slice(0, maxLen).trimEnd()}...`;
}

export function getDocSearchIndex(): DocSearchEntry[] {
	const entries: DocSearchEntry[] = [];

	for (const page of DOC_PAGES) {
		const docText = textBySlug.get(page.slug);
		entries.push({
			slug: page.slug,
			pageTitle: page.title,
			section: page.section,
			heading: page.title,
			href: `/docs/${page.slug}`,
			excerpt: page.description,
			searchText: `${page.title} ${page.description} ${page.section}`.toLowerCase()
		});

		if (!docText) continue;

		for (const sec of docText.sections) {
			if (sec.depth < 2 || sec.depth > 3 || !sec.heading || !sec.id) continue;
			const excerpt = summarizeText(sec.text || page.description);
			entries.push({
				slug: page.slug,
				pageTitle: page.title,
				section: page.section,
				heading: sec.heading,
				id: sec.id,
				href: `/docs/${page.slug}#${sec.id}`,
				excerpt,
				searchText: `${page.title} ${sec.heading} ${sec.text}`.toLowerCase()
			});
		}
	}

	return entries;
}
