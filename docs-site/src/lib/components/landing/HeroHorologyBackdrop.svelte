<script lang="ts">
	// 72 precision dial tick marks around a 24-hour / circadian horology ring
	const OUTER_TICKS = Array.from({ length: 72 }, (_, i) => {
		const angle = i * 5;
		const isMajor = i % 6 === 0;
		const isQuarter = i % 18 === 0;
		return { angle, isMajor, isQuarter };
	});

	const INNER_TICKS = Array.from({ length: 48 }, (_, i) => ({
		angle: i * 7.5,
		isMajor: i % 4 === 0
	}));
</script>

<!-- Thematic Circadian / Horological Backdrop (pure dark-neutral monochrome, zero grid, zero blue wash) -->
<div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden select-none">
	<!-- Soft Top Eclipse Rim Glow (monochrome neutral luminance) -->
	<div
		class="absolute -top-44 left-1/2 h-[540px] w-[960px] -translate-x-1/2 rounded-full opacity-55 blur-3xl dark:opacity-100"
		style="background: radial-gradient(ellipse at center, oklch(0.95 0 0 / 0.09) 0%, oklch(0.75 0 0 / 0.03) 42%, transparent 72%);"
	></div>

	<!-- Secondary Horizon Sheen behind the Product Frame -->
	<div
		class="absolute top-[360px] left-1/2 h-[380px] w-[1120px] -translate-x-1/2 rounded-full opacity-40 blur-3xl dark:opacity-80"
		style="background: radial-gradient(ellipse at center, oklch(0.85 0 0 / 0.05) 0%, transparent 70%);"
	></div>

	<!-- Precision Architectural Chronograph & Orbital Arcs -->
	<div
		class="absolute -top-40 left-1/2 w-[1160px] max-w-none -translate-x-1/2 opacity-[0.42] sm:-top-48 sm:w-[1340px] dark:opacity-[0.55]"
		style="mask-image: radial-gradient(ellipse 68% 62% at 50% 34%, #000 30%, transparent 86%); -webkit-mask-image: radial-gradient(ellipse 68% 62% at 50% 34%, #000 30%, transparent 86%);"
	>
		<svg viewBox="0 0 1200 900" fill="none" class="h-auto w-full text-foreground">
			<!-- Outer Slow-Rotating 72-Tick Chronograph Ring -->
			<g class="origin-[600px_420px] motion-safe:animate-[spin_240s_linear_infinite]">
				<circle
					cx="600"
					cy="420"
					r="440"
					stroke="currentColor"
					stroke-opacity="0.11"
					stroke-width="1"
				/>
				<circle
					cx="600"
					cy="420"
					r="426"
					stroke="currentColor"
					stroke-opacity="0.06"
					stroke-width="1"
					stroke-dasharray="2 8"
				/>
				{#each OUTER_TICKS as tick (tick.angle)}
					<line
						x1="600"
						y1={tick.isQuarter ? '4' : tick.isMajor ? '10' : '15'}
						x2="600"
						y2="24"
						transform="rotate({tick.angle} 600 420)"
						stroke="currentColor"
						stroke-opacity={tick.isQuarter ? '0.32' : tick.isMajor ? '0.2' : '0.09'}
						stroke-width={tick.isQuarter ? '1.5' : '1'}
					/>
				{/each}
			</g>

			<!-- Mid Circadian Awakening / Night Arc Segments -->
			<g class="origin-[600px_420px] motion-safe:animate-[spin_180s_linear_infinite_reverse]">
				<circle
					cx="600"
					cy="420"
					r="336"
					stroke="currentColor"
					stroke-opacity="0.09"
					stroke-width="1"
				/>
				<!-- Awake window arc highlight (neutral alabaster sheen) -->
				<path
					d="M 284 304 A 336 336 0 0 1 916 304"
					stroke="currentColor"
					stroke-opacity="0.28"
					stroke-width="1.5"
					stroke-linecap="round"
				/>
				<!-- Overnight rollover arc (subtle dashed extension) -->
				<path
					d="M 916 304 A 336 336 0 0 1 886 595"
					stroke="currentColor"
					stroke-opacity="0.18"
					stroke-width="1.25"
					stroke-dasharray="4 6"
					stroke-linecap="round"
				/>
				<!-- Minimalist focus-tier orbital micro-nodes on the ring -->
				<circle cx="430" cy="130" r="3" fill="#f43f5e" fill-opacity="0.7" />
				<circle cx="772" cy="132" r="2.5" fill="#f59e0b" fill-opacity="0.65" />
				<circle cx="916" cy="304" r="2.5" fill="#10b981" fill-opacity="0.65" />
			</g>

			<!-- Inner Vernier Scale Ring -->
			<g class="origin-[600px_420px]">
				<circle
					cx="600"
					cy="420"
					r="228"
					stroke="currentColor"
					stroke-opacity="0.08"
					stroke-width="1"
				/>
				{#each INNER_TICKS as tick (tick.angle)}
					<line
						x1="600"
						y1={tick.isMajor ? '194' : '198'}
						x2="600"
						y2="205"
						transform="rotate({tick.angle} 600 420)"
						stroke="currentColor"
						stroke-opacity={tick.isMajor ? '0.18' : '0.08'}
						stroke-width="1"
					/>
				{/each}
			</g>

			<!-- Architectural Meridian Axis Hairlines -->
			<line
				x1="600"
				y1="0"
				x2="600"
				y2="260"
				stroke="currentColor"
				stroke-opacity="0.08"
				stroke-width="1"
			/>
			<line
				x1="120"
				y1="420"
				x2="372"
				y2="420"
				stroke="currentColor"
				stroke-opacity="0.06"
				stroke-width="1"
			/>
			<line
				x1="828"
				y1="420"
				x2="1080"
				y2="420"
				stroke="currentColor"
				stroke-opacity="0.06"
				stroke-width="1"
			/>
		</svg>
	</div>

	<!-- Subtle Fine Film-Grain Texture Overlay for tactile dark-studio depth -->
	<div
		class="absolute inset-0 opacity-[0.025] dark:opacity-[0.04]"
		style="background-image: radial-gradient(currentColor 0.5px, transparent 0.5px); background-size: 24px 24px; mask-image: radial-gradient(ellipse 70% 50% at 50% 20%, #000 10%, transparent 80%);"
	></div>
</div>
