import type { Component } from 'svelte';

declare module '*.md' {
	export const metadata: Record<string, unknown> | undefined;
	const component: Component;
	export default component;
}

declare global {
	namespace App {}
}

export {};
