<figure class="not-prose my-7 overflow-hidden rounded-xl border border-border bg-card/35 p-5">
	<div class="mb-4 flex items-center justify-between">
		<span class="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
			Unidirectional Layered Architecture
		</span>
		<span class="font-mono text-[11px] text-muted-foreground">Strict Server / Client Boundary</span>
	</div>

	<svg
		viewBox="0 0 720 276"
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		class="h-auto w-full"
		role="img"
		aria-label="Layered architecture diagram showing Routes and MCP Server calling userId-scoped Server Services backed by Pure Domain Logic and Drizzle ORM over PostgreSQL 17"
	>
		<!-- Layer 1: Entrypoints -->
		<rect x="20" y="14" width="460" height="46" rx="8" fill="#1c1c1c" stroke="#404040" />
		<text
			x="36"
			y="34"
			fill="#fafafa"
			font-size="12"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			SvelteKit Routes (+page.svelte · +page.server.ts · /api/*)
		</text>
		<text
			x="36"
			y="50"
			fill="#a3a3a3"
			font-size="10.5"
			font-family="JetBrains Mono Variable, monospace"
		>
			hooks.server.ts: sequence(handleParaglide, handleAuth)
		</text>

		<rect x="500" y="14" width="200" height="46" rx="8" fill="#1c1c1c" stroke="#404040" />
		<text
			x="516"
			y="34"
			fill="#fafafa"
			font-size="12"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			MCP Server (mcp/)
		</text>
		<text
			x="516"
			y="50"
			fill="#10b981"
			font-size="10.5"
			font-family="JetBrains Mono Variable, monospace"
		>
			stdio · HTTP (14 tools)
		</text>

		<!-- Down arrows from Entrypoints -->
		<line x1="160" y1="60" x2="160" y2="82" stroke="#525252" stroke-width="1.25" />
		<line x1="360" y1="60" x2="360" y2="148" stroke="#525252" stroke-width="1.25" />
		<line x1="600" y1="60" x2="600" y2="148" stroke="#525252" stroke-width="1.25" />

		<!-- Layer 2: Client UI & Shared Schemas -->
		<rect x="20" y="84" width="300" height="46" rx="8" fill="#171717" stroke="#333333" />
		<text
			x="36"
			y="104"
			fill="#e5e5e5"
			font-size="11.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Components, Stores &amp; UI Tokens
		</text>
		<text
			x="36"
			y="120"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			components/* · stores/* · ui/* · client/*
		</text>

		<rect x="380" y="84" width="200" height="46" rx="8" fill="#171717" stroke="#333333" />
		<text
			x="396"
			y="104"
			fill="#e5e5e5"
			font-size="11.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Zod Schemas &amp; Utils
		</text>
		<text
			x="396"
			y="120"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			schemas/* · fuzzy · date
		</text>

		<!-- Layer 3: Server Services -->
		<rect x="20" y="150" width="680" height="48" rx="8" fill="#222222" stroke="#525252" />
		<text
			x="36"
			y="171"
			fill="#fafafa"
			font-size="12.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Server Services (src/lib/server/services/* + http/api.ts)
		</text>
		<text
			x="36"
			y="188"
			fill="#a3a3a3"
			font-size="10.5"
			font-family="JetBrains Mono Variable, monospace"
		>
			Transactional · userId scoping · ownership.ts (Anti-IDOR) · AI Decision &amp; OTLP Telemetry
		</text>

		<!-- Down arrows from Services -->
		<line x1="190" y1="198" x2="190" y2="216" stroke="#525252" stroke-width="1.25" />
		<line x1="530" y1="198" x2="530" y2="216" stroke="#525252" stroke-width="1.25" />

		<!-- Layer 4: Pure Domain + Persistence -->
		<rect x="20" y="218" width="330" height="46" rx="8" fill="#171717" stroke="#333333" />
		<text
			x="36"
			y="238"
			fill="#e5e5e5"
			font-size="11.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Pure Domain Logic (src/lib/domain/*)
		</text>
		<text
			x="36"
			y="254"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			timer · calibration · day-cycle · bun test
		</text>

		<rect x="370" y="218" width="330" height="46" rx="8" fill="#171717" stroke="#333333" />
		<text
			x="386"
			y="238"
			fill="#e5e5e5"
			font-size="11.5"
			font-weight="600"
			font-family="Inter Variable, sans-serif"
		>
			Drizzle ORM + PostgreSQL 17
		</text>
		<text
			x="386"
			y="254"
			fill="#a3a3a3"
			font-size="10"
			font-family="JetBrains Mono Variable, monospace"
		>
			active_timers · CHECK · migrations 0000–0013
		</text>
	</svg>
</figure>
