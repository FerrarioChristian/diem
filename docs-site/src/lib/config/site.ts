export const SITE = {
	name: 'Diem',
	subtitle: 'Personal Workspace',
	repoName: 'diem',
	repoUrl: 'https://github.com/FerrarioChristian/diem',
	siteUrl: 'https://docs.diem.ferraa.it',
	appUrl: 'https://diem.ferraa.it',
	ogImage: '/og-image.png',
	description:
		'A self-hosted, keyboard-first productivity workspace unifying 3-mode live timers, Pomodoro blocks, first-class todos, cyclic routines, evening capacity planning, and two-tier AI + MCP tooling.'
} as const;

export interface NavLink {
	label: string;
	href: string;
	external?: boolean;
}

export const TOP_NAV_LINKS: readonly NavLink[] = [
	{ label: 'Overview', href: '/#workflow' },
	{ label: 'Concepts', href: '/#concepts' },
	{ label: 'Shortcuts', href: '/#keyboard' },
	{ label: 'AI & MCP', href: '/#stack' },
	{ label: 'Docs', href: '/docs/getting-started' }
];
