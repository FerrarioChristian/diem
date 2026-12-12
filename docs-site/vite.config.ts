import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { mdsvex } from 'mdsvex';
import { createHighlighter } from 'shiki';
import { defineConfig } from 'vite';

const LOADED_LANGS = [
	'bash',
	'shellscript',
	'typescript',
	'javascript',
	'json',
	'yaml',
	'dockerfile',
	'sql',
	'svelte',
	'html',
	'css',
	'dotenv',
	'http',
	'markdown',
	'text'
] as const;

const LANG_ALIASES: Record<string, string> = {
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	ts: 'typescript',
	js: 'javascript',
	yml: 'yaml',
	env: 'dotenv',
	txt: 'text',
	plaintext: 'text'
};

const loadedLangSet = new Set<string>(LOADED_LANGS);

const shiki = await createHighlighter({
	themes: ['github-light-default', 'github-dark-default'],
	langs: [...LOADED_LANGS]
});

export default defineConfig({
	plugins: [
		tailwindcss(),
		mdsvex({
			extensions: ['.md', '.svx'],
			heading_ids: true,
			text: { code_blocks: false },
			highlight: (code, { lang, inline }) => {
				if (inline) return null;
				const normalized = lang.trim().toLowerCase();
				const resolved = LANG_ALIASES[normalized] ?? normalized;
				const targetLang = resolved && loadedLangSet.has(resolved) ? resolved : 'text';
				return shiki.codeToHtml(code.trimEnd(), {
					lang: targetLang,
					themes: {
						light: 'github-light-default',
						dark: 'github-dark-default'
					},
					defaultColor: false,
					transformers: [
						{
							pre(node) {
								delete node.properties.tabindex;
							}
						}
					]
				});
			}
		}),
		sveltekit({
			extensions: ['.svelte', '.md', '.svx'],
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: '404.html'
			})
		})
	]
});
