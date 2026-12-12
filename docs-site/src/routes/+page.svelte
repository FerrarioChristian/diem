<script lang="ts">
	import HeroSection from '#lib/components/landing/HeroSection.svelte';
	import CoreWorkflowSection from '#lib/components/landing/CoreWorkflowSection.svelte';
	import KeyConceptsSection from '#lib/components/landing/KeyConceptsSection.svelte';
	import KeyboardFocusSection from '#lib/components/landing/KeyboardFocusSection.svelte';
	import TechStackMcpSection from '#lib/components/landing/TechStackMcpSection.svelte';
	import { SITE } from '#lib/config/site.js';
</script>

<svelte:head>
	<title>{SITE.name} — Self-Hosted Time Tracking, Routines &amp; Daily Planner</title>
	<meta name="description" content={SITE.description} />
</svelte:head>

<HeroSection />
<CoreWorkflowSection />
<KeyConceptsSection />
<KeyboardFocusSection />
<TechStackMcpSection />
