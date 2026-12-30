<script lang="ts">
	// PROTOTYPE (#110), throwaway. Question: how does the Breakdown stay reachable during the vote to
	// continue on small phones? Today's panel and four versions via `?panel=`, on the real Round
	// table with a mock Round. Run it with `bun run prototype:vote`, then open /prototype/vote.
	import { onMount } from 'svelte';
	import { dev } from '$app/env';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { PUBLIC_CONVEX_URL } from '$app/env/public';
	import type { Path } from '$app/types';
	import RoundTable from '#lib/components/round/round-table.svelte';
	import { panels } from '#lib/components/round/vote-panel-prototype.svelte';
	import { cn } from '#lib/utils.js';
	import { getLocale, locales, localizeHref } from '#lib/paraglide/runtime.js';
	import { choices, mockVote, readSettings, type Phase, type Settings } from './mock-vote';

	// CI builds against an invalid backend to measure the panels; real builds show nothing.
	const enabled = dev || PUBLIC_CONVEX_URL.endsWith('.invalid');
	let settings = $state<Settings>();
	let phase = $state<Phase>('result');
	let menu = $state(false);
	let probe = $state<{ panel: number; covered: number; scrolls: boolean }>();
	const mock = $derived(settings && mockVote(settings, phase));

	/** The panel's height, and the share of the winner card it hides. */
	function measure() {
		const card = document.querySelector('[data-winner-card]')?.getBoundingClientRect();
		const section = document.querySelector('[data-result-sheet], section[aria-label].absolute');
		const panel = section?.getBoundingClientRect();
		if (!section || !panel) return;
		const hidden = card ? Math.min(card.height, Math.max(0, card.bottom - panel.top)) : 0;
		probe = {
			panel: Math.round(panel.height),
			covered: card ? Math.round((hidden / card.height) * 100) : 0,
			scrolls: section.scrollHeight > section.clientHeight + 1
		};
	}
	onMount(() => {
		settings = readSettings(location.search);
		const timer = setInterval(measure, 200);
		return () => clearInterval(timer);
	});

	const queryOf = (next: Settings) => `?${new URLSearchParams(next)}`;
	function set<K extends keyof Settings>(key: K, value: Settings[K]) {
		if (!settings) return;
		settings[key] = value;
		clearTimeout(timer);
		phase = 'result';
		// The same page with other settings, so the current locale's path stays.
		replaceState(queryOf(settings), {});
	}
	function cycle(step: number) {
		if (!settings) return;
		const { panel } = choices;
		set('panel', panel.at((panel.indexOf(settings.panel) + step) % panel.length)!);
	}
	function onkeydown(event: KeyboardEvent) {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		const { target } = event;
		if (!step || event.defaultPrevented) return;
		if (target instanceof Element && target.closest('input, textarea, [contenteditable]')) return;
		cycle(step);
	}
	function onvote(choice: boolean) {
		if (!choice) return void (phase = 'ended');
		set('viewer', 'voted');
		// The others agree a moment later.
		timer = setTimeout(() => (phase = 'agreed'), 2500);
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Plays the Round's last card, to see the hand's sheet turn into the result. */
	function replay() {
		menu = false;
		clearTimeout(timer);
		phase = 'playing';
		if (settings?.viewer === 'voted') set('viewer', 'vote');
		phase = 'playing';
		if (settings?.scene !== 'youwin' && settings?.scene !== 'gameyouwin')
			timer = setTimeout(() => (phase = 'result'), 1500);
	}
	function onnext() {
		if (phase === 'playing') phase = 'result';
		else replay();
	}

	const labels = {
		scene: {
			title: 'The Round ends with',
			names: {
				vote: 'A vote',
				win: 'Mila’s win',
				youwin: 'Your win',
				reset: 'Exactly 200',
				gamewin: 'Mila wins the game',
				gameyouwin: 'You win the game'
			}
		},
		look: {
			title: 'Behind the sheet',
			names: { glow: 'Dim and glow', suits: 'Glow and suits', dim: 'Dim', off: 'Nothing' }
		},
		opens: { title: 'The sheet opens at', names: { scores: 'Scores', winner: 'Winner only' } },
		host: { title: 'Host', names: { no: 'Mila', yes: 'You' } },
		viewer: {
			title: 'You',
			names: {
				vote: 'Can vote',
				voted: 'Voted to continue',
				crossed: 'Crossed the cutoff',
				watching: 'Already out'
			}
		},
		leaving: { title: 'Players over the cutoff', names: { '1': '1', '2': '2' } },
		names: { title: 'Usernames', names: { short: 'Short', long: 'Long' } }
	} as const;
</script>

<svelte:head><title>Prototype · Vote to continue</title></svelte:head>
<svelte:window {onkeydown} />

{#snippet choice<K extends keyof typeof labels>(key: K)}
	<fieldset class="flex flex-col gap-1">
		<legend class="mb-1 text-xs text-stone-400">{labels[key].title}</legend>
		<div class="flex flex-wrap gap-1.5">
			{#each Object.entries(labels[key].names) as [value, name] (value)}
				<button
					type="button"
					class={cn(
						'min-h-10 rounded-lg px-3 text-sm',
						settings?.[key] === value ? 'bg-amber-300 text-stone-950' : 'bg-stone-800'
					)}
					aria-pressed={settings?.[key] === value}
					onclick={() => set(key, value as Settings[K])}>{name}</button
				>
			{/each}
		</div>
	</fieldset>
{/snippet}

{#snippet bar()}
	<div class="flex h-11 items-center rounded-xl bg-stone-900 text-stone-50">
		<button class="size-11 text-xl" aria-label="Previous version" onclick={() => cycle(-1)}
			>‹</button
		>
		<p class="min-w-0 flex-1 text-center leading-tight">
			<span class="block truncate text-sm font-semibold">{settings && panels[settings.panel]}</span>
			<span class="block truncate text-[11px] text-stone-300 tabular-nums"
				>{#if phase === 'ended'}You ended the game · pick any setting to reset{:else if probe}<span
						class={probe.covered ? 'text-red-400' : 'text-emerald-400'}
						data-probe={JSON.stringify(probe)}
						>{settings?.panel === 'sheet'
							? 'no winner card'
							: `winner card ${probe.covered}% covered`}</span
					>
					· panel {probe.panel}px{probe.scrolls ? ', scrolls' : ''}{/if}</span
			>
		</p>
		<button class="size-11 text-xl" aria-label="Next version" onclick={() => cycle(1)}>›</button>
		<button class="h-11 w-12 text-xs font-semibold" onclick={replay}>Replay</button>
		<button
			class="h-11 w-12 text-xs font-semibold"
			aria-label="Prototype settings"
			aria-expanded={menu}
			onclick={() => (menu = !menu)}>{menu ? 'Close' : 'Set'}</button
		>
	</div>
{/snippet}

{#if enabled && settings && mock}
	<RoundTable
		game={mock.game}
		account={{ signedIn: false, viewer: null, readOnly: false }}
		mock={{
			table: mock.table,
			panel: settings.panel,
			look: settings.look,
			opens: settings.opens,
			bar,
			onvote,
			onnext
		}}
	/>
	{#if menu}
		<div
			class="fixed inset-x-2 top-14 z-[70] mx-auto flex max-h-[calc(100svh-4.5rem)] max-w-xl flex-col gap-3 overflow-y-auto rounded-xl bg-stone-900 p-3 text-stone-50 shadow-2xl"
		>
			{@render choice('scene')}
			{@render choice('look')}
			{@render choice('opens')}
			{#if settings.scene === 'vote'}
				{@render choice('viewer')}
				{@render choice('leaving')}
			{/if}
			{@render choice('host')}
			{@render choice('names')}
			<div class="flex flex-wrap gap-1.5">
				{#each locales as locale (locale)}
					<a
						class={cn(
							'grid min-h-10 place-items-center rounded-lg px-3 text-sm uppercase',
							getLocale() === locale ? 'bg-amber-300 text-stone-950' : 'bg-stone-800'
						)}
						data-sveltekit-reload
						href={resolve(
							`${localizeHref('/prototype/vote', { locale })}${queryOf(settings)}` as Path
						)}>{locale}</a
					>
				{/each}
			</div>
		</div>
	{/if}
{/if}
