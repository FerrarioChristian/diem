import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	// Populate process.env from .env in Vite dev so server services using process.env
	// (DATABASE_URL, AI_*, GEMINI_API_KEY) work identically under both `bun` and `node`.
	const loadedEnv = loadEnv(mode, process.cwd(), '');
	for (const [key, value] of Object.entries(loadedEnv)) {
		if (process.env[key] === undefined) {
			process.env[key] = value;
		}
	}

	return {
		plugins: [
			tailwindcss(),
			sveltekit({
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				inspector: {
					toggleKeyCombo: 'meta-shift',
					holdMode: true,
					showToggleButton: 'active',
					toggleButtonPos: 'bottom-right'
				},
				adapter: adapter()
			}),

			paraglideVitePlugin({
				project: './project.inlang',
				outdir: './src/lib/paraglide',
				emitTsDeclarations: true
			})
		]
	};
});
