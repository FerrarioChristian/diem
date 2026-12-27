<script lang="ts">
	import { page } from '$app/state';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import * as Breadcrumb from '#lib/components/ui/breadcrumb/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import ActiveTimerPill from './ActiveTimerPill.svelte';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import type { ActiveSessionView } from '#lib/server/services/session.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		activeSessions: ActiveSessionView[];
	}

	interface Crumb {
		label: string;
		href?: string;
	}

	let { activeSessions }: Props = $props();

	let crumbs = $derived.by<Crumb[]>(() => {
		const p = page.url.pathname;
		const d = page.data as {
			activity?: { id?: string; name?: string };
			detail?: {
				routine?: { name?: string };
				todo?: { title?: string; activityId?: string; activityName?: string };
			};
		};

		if (p === '/') return [{ label: m.nav_dashboard() }];
		if (p.startsWith('/tomorrow')) return [{ label: m.nav_tomorrow() }];
		if (p.startsWith('/calendar')) return [{ label: m.nav_calendar() }];
		if (p.startsWith('/stats')) return [{ label: m.nav_stats() }];
		if (p.startsWith('/goals')) return [{ label: m.nav_goals() }];
		if (p.startsWith('/categories')) return [{ label: m.nav_categories() }];
		if (p.startsWith('/settings')) return [{ label: m.nav_settings() }];

		if (p.startsWith('/activities')) {
			if (p === '/activities') return [{ label: m.nav_activities() }];

			if (d.detail?.todo) {
				const todo = d.detail.todo;
				return [
					{ label: m.nav_activities(), href: '/activities' },
					{
						label: todo.activityName ?? m.activities_col_activity(),
						href: todo.activityId ? `/activities/${todo.activityId}` : '/activities'
					},
					{ label: todo.title ?? m.stats_col_todo() }
				];
			}

			return [
				{ label: m.nav_activities(), href: '/activities' },
				{ label: d.activity?.name ?? m.activities_col_activity() }
			];
		}

		if (p.startsWith('/routines')) {
			if (p === '/routines') return [{ label: m.nav_routines() }];
			return [
				{ label: m.nav_routines(), href: '/routines' },
				{ label: d.detail?.routine?.name ?? m.active_sessions_routine_badge() }
			];
		}

		return [{ label: m.app_name() }];
	});
</script>

<header class="flex h-12 shrink-0 items-center justify-between gap-3 px-4 md:pr-4 md:pl-2">
	<div class="flex min-w-0 items-center gap-2.5">
		<Sidebar.Trigger class="-ml-1 shrink-0" />
		<Separator
			orientation="vertical"
			class="h-4 shrink-0 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
		/>
		<Breadcrumb.Root class="min-w-0">
			<Breadcrumb.List class="flex-nowrap">
				{#each crumbs as crumb, idx (crumb.label + idx)}
					{#if idx > 0}
						<Breadcrumb.Separator class="shrink-0" />
					{/if}
					<Breadcrumb.Item class="min-w-0">
						{#if crumb.href && idx < crumbs.length - 1}
							<Breadcrumb.Link href={crumb.href} class="max-w-36 truncate sm:max-w-52">
								{crumb.label}
							</Breadcrumb.Link>
						{:else}
							<Breadcrumb.Page class="max-w-44 truncate font-medium sm:max-w-72">
								{crumb.label}
							</Breadcrumb.Page>
						{/if}
					</Breadcrumb.Item>
				{/each}
			</Breadcrumb.List>
		</Breadcrumb.Root>
	</div>

	<div class="flex shrink-0 items-center gap-2">
		<ActiveTimerPill {activeSessions} />
		<Button
			variant="ghost"
			size="icon-sm"
			onclick={() => aiAssistant.openSheet()}
			title={m.ai_assistant_title()}
		>
			<Sparkles class="size-4" />
		</Button>
	</div>
</header>
