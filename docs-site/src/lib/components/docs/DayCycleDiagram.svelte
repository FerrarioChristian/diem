<figure class="not-prose my-7 overflow-hidden rounded-xl border border-border bg-card/35 p-5">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
		<span class="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
			Overnight Execution Day vs. True Calendar Day
		</span>
		<span class="font-mono text-[11px] text-muted-foreground">
			Example: 12:00 → 04:00 (+2h rollover)
		</span>
	</div>

	<svg
		viewBox="0 0 720 196"
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		class="h-auto w-full"
		role="img"
		aria-label="Diagram comparing Diem's overnight execution day cycle (12:00 to 06:00 rollover) with true local calendar day boundaries (00:00 to 23:59) used in Calendar and Statistics"
	>
		<!-- Time scale ticks -->
		<g class="font-mono" font-size="10" fill="#a3a3a3">
			<text x="24" y="18">12:00</text>
			<text x="236" y="18">18:00</text>
			<text x="444" y="18" fill="#fafafa" font-weight="600">00:00</text>
			<text x="582" y="18">04:00</text>
			<text x="650" y="18" fill="#f59e0b">06:00</text>
		</g>

		<!-- Vertical midnight reference line -->
		<line
			x1="460"
			y1="26"
			x2="460"
			y2="180"
			stroke="#fafafa"
			stroke-opacity="0.28"
			stroke-dasharray="3 4"
		/>

		<!-- Row 1: Today & Tomorrow Execution Day -->
		<text
			x="24"
			y="48"
			fill="#fafafa"
			font-size="11"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Today &amp; Tomorrow (day-cycle.ts)
		</text>
		<rect x="24" y="58" width="570" height="32" rx="6" fill="#262626" stroke="#404040" />
		<rect x="24" y="58" width="436" height="32" rx="6" fill="#303030" />
		<rect
			x="594"
			y="58"
			width="80"
			height="32"
			rx="6"
			fill="#f59e0b"
			fill-opacity="0.16"
			stroke="#f59e0b"
			stroke-opacity="0.45"
		/>
		<text x="38" y="78" fill="#e5e5e5" font-size="11" font-family="Inter Variable, sans-serif">
			Active waking window (Day D)
		</text>
		<text x="472" y="78" fill="#d4d4d4" font-size="10.5" font-family="Inter Variable, sans-serif">
			After midnight
		</text>
		<text
			x="606"
			y="78"
			fill="#fbbf24"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			+2h grace
		</text>

		<!-- Row 2: Calendar & Statistics -->
		<text
			x="24"
			y="126"
			fill="#fafafa"
			font-size="11"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Calendar &amp; Statistics (splitSessionByDay)
		</text>
		<rect x="24" y="136" width="434" height="32" rx="6" fill="#1f1f1f" stroke="#363636" />
		<rect x="462" y="136" width="212" height="32" rx="6" fill="#171717" stroke="#363636" />
		<text x="38" y="156" fill="#a3a3a3" font-size="11" font-family="Inter Variable, sans-serif">
			Calendar Day D (00:00 – 23:59)
		</text>
		<text x="476" y="156" fill="#a3a3a3" font-size="11" font-family="Inter Variable, sans-serif">
			Calendar Day D+1 (00:00 →)
		</text>

		<!-- Split indicator dot -->
		<circle cx="460" cy="152" r="4" fill="#10b981" />
	</svg>

	<figcaption class="mt-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
		Late-night work stays inside your active execution day until <code
			class="font-mono text-foreground"
		>
			bedTime + 2h
		</code>, while retrospective analytics split sessions strictly at local midnight so historical
		charts never drift.
	</figcaption>
</figure>
