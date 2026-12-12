<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Target from '@lucide/svelte/icons/target';
	import Tags from '@lucide/svelte/icons/tags';
	import Settings from '@lucide/svelte/icons/settings';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import { useSidebar } from '#lib/components/ui/sidebar/context.svelte.js';
	import { formatHotkeyInline, isMacPlatform } from '#lib/shortcuts/format.js';
	import { SHORTCUT_DEFS, type ShortcutId } from '#lib/shortcuts/registry.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { SessionUser } from '#lib/server/auth/session.js';

	interface Props {
		user: SessionUser;
		dueRoutinesCount: number;
	}

	let { user, dueRoutinesCount }: Props = $props();
	const sidebar = useSidebar();
	let isMac = $state(false);

	onMount(() => {
		isMac = isMacPlatform();
	});

	afterNavigate(() => {
		sidebar.setOpenMobile(false);
	});

	let pathname = $derived(page.url.pathname);

	function isActive(href: string): boolean {
		if (href === '/') return pathname === '/';
		return pathname === href || pathname.startsWith(`${href}/`);
	}

	function tooltipWithShortcut(title: string, shortcutId: ShortcutId): string {
		const hint = formatHotkeyInline(SHORTCUT_DEFS[shortcutId].hotkey, isMac);
		return `${title} · ${hint}`;
	}

	const overviewItems = $derived<
		Array<{ title: string; href: string; icon: typeof LayoutDashboard; shortcutId: ShortcutId }>
	>([
		{ title: m.nav_dashboard(), href: '/', icon: LayoutDashboard, shortcutId: 'nav.today' },
		{ title: m.nav_tomorrow(), href: '/tomorrow', icon: Sunrise, shortcutId: 'nav.tomorrow' },
		{ title: m.nav_calendar(), href: '/calendar', icon: CalendarDays, shortcutId: 'nav.calendar' },
		{ title: m.nav_stats(), href: '/stats', icon: BarChart3, shortcutId: 'nav.stats' }
	]);

	const workspaceItems = $derived<
		Array<{
			title: string;
			href: string;
			icon: typeof ListChecks;
			shortcutId: ShortcutId;
			badge?: number;
		}>
	>([
		{
			title: m.nav_activities(),
			href: '/activities',
			icon: ListChecks,
			shortcutId: 'nav.activities'
		},
		{
			title: m.nav_routines(),
			href: '/routines',
			icon: Repeat,
			shortcutId: 'nav.routines',
			badge: dueRoutinesCount > 0 ? dueRoutinesCount : undefined
		},
		{ title: m.nav_goals(), href: '/goals', icon: Target, shortcutId: 'nav.goals' },
		{ title: m.nav_categories(), href: '/categories', icon: Tags, shortcutId: 'nav.categories' }
	]);
</script>

<Sidebar.Root collapsible="icon" variant="inset">
	<Sidebar.Header>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" tooltipContent={m.app_name()}>
					{#snippet child({ props })}
						<a href="/" {...props}>
							<div
								class="flex aspect-square size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
							>
								<DiemLogo class="size-6!" />
							</div>
							<div class="grid flex-1 text-left text-sm leading-tight">
								<span class="truncate font-semibold tracking-tight">{m.app_name()}</span>
								<span class="truncate text-xs text-muted-foreground">{m.app_subtitle()}</span>
							</div>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>

	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.GroupLabel>{m.nav_group_overview()}</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each overviewItems as item (item.href)}
						{@const Icon = item.icon}
						<Sidebar.MenuItem>
							<Sidebar.MenuButton
								isActive={isActive(item.href)}
								tooltipContent={tooltipWithShortcut(item.title, item.shortcutId)}
							>
								{#snippet child({ props })}
									<a href={item.href} {...props}>
										<Icon />
										<span>{item.title}</span>
									</a>
								{/snippet}
							</Sidebar.MenuButton>
						</Sidebar.MenuItem>
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>

		<Sidebar.Group>
			<Sidebar.GroupLabel>{m.nav_group_workspace()}</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each workspaceItems as item (item.href)}
						{@const Icon = item.icon}
						<Sidebar.MenuItem>
							<Sidebar.MenuButton
								isActive={isActive(item.href)}
								tooltipContent={tooltipWithShortcut(item.title, item.shortcutId)}
							>
								{#snippet child({ props })}
									<a href={item.href} {...props}>
										<Icon />
										<span>{item.title}</span>
									</a>
								{/snippet}
							</Sidebar.MenuButton>
							{#if item.badge}
								<Sidebar.MenuBadge>{item.badge}</Sidebar.MenuBadge>
							{/if}
						</Sidebar.MenuItem>
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>
	</Sidebar.Content>

	<Sidebar.Footer>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton
					isActive={isActive('/settings')}
					tooltipContent={`${m.nav_settings()} (@${user.username})`}
				>
					{#snippet child({ props })}
						<a href="/settings" {...props}>
							<Settings />
							<span class="flex-1 truncate">{m.nav_settings()}</span>
							<span class="truncate font-mono text-xs opacity-65">@{user.username}</span>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>

	<Sidebar.Rail />
</Sidebar.Root>
