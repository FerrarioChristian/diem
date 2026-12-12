<figure class="not-prose my-7 overflow-hidden rounded-xl border border-border bg-card/35 p-5">
	<div class="mb-4 flex items-center justify-between">
		<span class="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
			Closed Daily Execution Loop
		</span>
		<span class="font-mono text-[11px] text-muted-foreground">1 Route = 1 Primary Job</span>
	</div>

	<svg
		viewBox="0 0 720 156"
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		class="h-auto w-full"
		role="img"
		aria-label="Closed daily loop connecting Evening Planning in Tomorrow, Live Execution in Today, and Retrospective Review in Calendar and Statistics"
	>
		<!-- Node 1: Tomorrow -->
		<rect x="16" y="20" width="204" height="82" rx="10" fill="#171717" stroke="#363636" />
		<text
			x="32"
			y="42"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			01 · /tomorrow
		</text>
		<text
			x="32"
			y="64"
			fill="#fafafa"
			font-size="13.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Plan Capacity
		</text>
		<text x="32" y="84" fill="#a3a3a3" font-size="11" font-family="Inter Variable, sans-serif">
			Triage inbox, reflow &amp; balance
		</text>

		<!-- Arrow 1 -> 2 -->
		<line x1="220" y1="61" x2="254" y2="61" stroke="#737373" stroke-width="1.5" />
		<path
			d="M249 56L256 61L249 66"
			stroke="#737373"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>

		<!-- Node 2: Today -->
		<rect x="258" y="20" width="204" height="82" rx="10" fill="#1f1f1f" stroke="#525252" />
		<text
			x="274"
			y="42"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			02 · / (Today)
		</text>
		<text
			x="274"
			y="64"
			fill="#fafafa"
			font-size="13.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Execute Live
		</text>
		<text x="274" y="84" fill="#a3a3a3" font-size="11" font-family="Inter Variable, sans-serif">
			Timers, Pomodoro, pacing bar
		</text>
		<circle cx="444" cy="38" r="3.5" fill="#f43f5e" />

		<!-- Arrow 2 -> 3 -->
		<line x1="462" y1="61" x2="496" y2="61" stroke="#737373" stroke-width="1.5" />
		<path
			d="M491 56L498 61L491 66"
			stroke="#737373"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>

		<!-- Node 3: Calendar & Stats -->
		<rect x="500" y="20" width="204" height="82" rx="10" fill="#171717" stroke="#363636" />
		<text
			x="516"
			y="42"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			03 · /calendar · /stats
		</text>
		<text
			x="516"
			y="64"
			fill="#fafafa"
			font-size="13.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Review Reality
		</text>
		<text x="516" y="84" fill="#a3a3a3" font-size="11" font-family="Inter Variable, sans-serif">
			Wall-clock hours, sleep &amp; streaks
		</text>

		<!-- Return feedback loop arrow -->
		<path
			d="M 602 102 V 130 C 602 136 598 140 592 140 H 128 C 122 140 118 136 118 130 V 106"
			stroke="#525252"
			stroke-width="1.25"
			stroke-dasharray="4 4"
		/>
		<path
			d="M113 111L118 104L123 111"
			stroke="#737373"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
		<rect x="278" y="129" width="164" height="20" rx="4" fill="#141414" />
		<text
			x="360"
			y="143"
			text-anchor="middle"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			Feeds next evening's plan
		</text>
	</svg>
</figure>
