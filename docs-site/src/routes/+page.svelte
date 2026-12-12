<script lang="ts">
	import HeroSection from '#lib/components/landing/HeroSection.svelte';
	import CoreWorkflowSection from '#lib/components/landing/CoreWorkflowSection.svelte';
	import KeyConceptsSection from '#lib/components/landing/KeyConceptsSection.svelte';
	import KeyboardFocusSection from '#lib/components/landing/KeyboardFocusSection.svelte';
	import TechStackMcpSection from '#lib/components/landing/TechStackMcpSection.svelte';
	import { SITE } from '#lib/config/site.js';

	const title = `${SITE.name} — Self-Hosted Time Tracking, Routines & Daily Planner`;
	const ogUrl = SITE.siteUrl;
	const ogImageUrl = `${SITE.siteUrl}${SITE.ogImage}`;
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={SITE.description} />
	<link rel="canonical" href={ogUrl} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={SITE.name} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={SITE.description} />
	<meta property="og:url" content={ogUrl} />
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={SITE.description} />
	<meta name="twitter:image" content={ogImageUrl} />
</svelte:head>

<HeroSection />
<CoreWorkflowSection />
<KeyConceptsSection />
<KeyboardFocusSection />
<TechStackMcpSection />
