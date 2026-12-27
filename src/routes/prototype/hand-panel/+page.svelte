<script lang="ts">
	// PROTOTYPE (#107), throwaway. Question: how do you accept a Pending effect, or cancel it with one
	// of several Aces, without the hand panel covering the table? Four action rows via `?actions=`, in
	// the sheet that #94 settled on (its other versions are under Set), on a copy of the phone Round
	// table with a mock Round. Run it with `bun run prototype:hand-panel`.
	import { dev } from '$app/env';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import { cn } from '#lib/utils.js';
	import { getLocale, locales, localizeHref } from '#lib/paraglide/runtime.js';
	import { MockRound } from './mock-round.svelte';
	import PrototypeTable from './prototype-table.svelte';
	import {
		actionNames,
		choices,
		Probe,
		readSettings,
		variantNames,
		type Settings
	} from './settings.svelte';

	const settings = $state(readSettings(location.search));
	const round = new MockRound(Number(settings.hand));
	const probe = new Probe();
	const attack = () => round.attack(Number(settings.aces), settings.effect);
	if (settings.scene === 'attack') attack();
	let menu = $state(false);

	const query = $derived(`?${new URLSearchParams(settings)}`);
	function set<K extends keyof Settings>(key: K, value: Settings[K]) {
		settings[key] = value;
		// The same page with other settings, so the current locale's path stays.
		replaceState(query, {});
		if (key === 'hand') round.deal(Number(value));
		if (['hand', 'aces', 'effect', 'actions'].includes(key) && settings.scene === 'attack')
			attack();
	}
	function cycle(step: number) {
		const { actions } = choices;
		set('actions', actions.at((actions.indexOf(settings.actions) + step) % actions.length)!);
	}
	function onkeydown(event: KeyboardEvent) {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		const { target } = event;
		if (!step || event.defaultPrevented) return;
		if (target instanceof Element && target.closest('input, textarea, [contenteditable]')) return;
		cycle(step);
	}

	// Opponents move on their own; Watch also plays for you, to judge quick turns hands-free.
	$effect(() => {
		const { pace } = settings;
		const { table } = round;
		if (menu || pace === 'paused') return;
		if (round.isMine && pace !== 'watch') return;
		const wait = pace === 'slow' ? 2500 : round.isMine ? 1200 : 700;
		const timer = setTimeout(() => {
			if (round.table === table) round.autoMove();
		}, wait);
		return () => clearTimeout(timer);
	});

	const labels = {
		aces: { title: 'Aces in your hand', names: { '1': '1', '2': '2', '3': '3', '4': '4' } },
		effect: {
			title: 'Effect',
			names: { '8': '8: draw 2, miss turn', '7': '7: draw 1, then play' }
		},
		variant: { title: 'Panel (#94)', names: variantNames },
		hand: { title: 'Cards in hand', names: { '5': '5', '9': '9', '14': '14', '20': '20' } },
		pace: {
			title: 'Other players',
			names: { slow: '2.5s', fast: '0.7s', watch: 'Watch all', paused: 'Paused' }
		},
		auto: {
			title: 'Automatic height',
			names: { instant: 'At once', settled: 'Shrink after 0.9s', off: 'Off' }
		},
		cover: {
			title: 'Your turn, but it would cover the table',
			names: { shrink: 'Stay compact', allow: 'Expand anyway' }
		},
		motion: { title: 'Sheet motion', names: { system: 'System', none: 'None' } }
	} as const;
</script>

<svelte:head><title>Prototype · Hand panel</title></svelte:head>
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
						settings[key] === value ? 'bg-amber-300 text-stone-950' : 'bg-stone-800'
					)}
					aria-pressed={settings[key] === value}
					onclick={() => set(key, value as Settings[K])}>{name}</button
				>
			{/each}
		</div>
	</fieldset>
{/snippet}

{#snippet bar()}
	<!-- In place of the table's header and just as tall. At the bottom it would cover the sheet. -->
	<div class="px-2 pt-2">
		<div class="flex h-11 items-center rounded-xl bg-stone-900 text-stone-50">
			<button class="size-11 text-xl" aria-label="Previous variant" onclick={() => cycle(-1)}
				>‹</button
			>
			<p class="min-w-0 flex-1 text-center leading-tight">
				<span class="block truncate text-sm font-semibold">{actionNames[settings.actions]}</span>
				<span class="block truncate text-[11px] text-stone-300 tabular-nums"
					><span class={probe.spare < 0 ? 'text-red-400' : 'text-emerald-400'}
						>{probe.spare < 0 ? `covers ${-probe.spare}px` : `${probe.spare}px clear`}</span
					>
					· {probe.level} · {probe.why}</span
				>
			</p>
			<button class="size-11 text-xl" aria-label="Next variant" onclick={() => cycle(1)}>›</button>
			<button
				class="h-11 w-12 text-xs font-semibold"
				aria-label="Attack me again"
				onclick={() => {
					set('scene', 'attack');
					attack();
				}}>Again</button
			>
			<button
				class="h-11 w-12 text-xs font-semibold"
				aria-label="Prototype settings"
				aria-expanded={menu}
				onclick={() => (menu = !menu)}>{menu ? 'Close' : 'Set'}</button
			>
		</div>
	</div>
{/snippet}

{#if dev}
	<PrototypeTable
		table={round.table}
		{settings}
		{probe}
		{bar}
		onmove={(command) => round.move(command)}
	/>
	{#if menu}
		<div
			class="fixed inset-x-2 top-14 z-[70] mx-auto flex max-h-[calc(100svh-4.5rem)] max-w-xl flex-col gap-3 overflow-y-auto rounded-xl bg-stone-900 p-3 text-stone-50 shadow-2xl"
		>
			{@render choice('aces')}
			{@render choice('effect')}
			{@render choice('hand')}
			{@render choice('pace')}
			{@render choice('variant')}
			{#if settings.variant !== 'today'}
				{@render choice('auto')}
				{@render choice('cover')}
				{@render choice('motion')}
			{/if}
			<div class="flex flex-wrap gap-1.5">
				<button
					class="min-h-10 rounded-lg bg-sky-700 px-3 text-sm"
					onclick={() => {
						set('scene', 'turn');
						round.deal(Number(settings.hand));
						menu = false;
					}}>Ordinary turn</button
				>
				<button
					class="min-h-10 rounded-lg bg-sky-700 px-3 text-sm"
					onclick={() => {
						set('scene', 'attack');
						attack();
						menu = false;
					}}>Attack me</button
				>
				{#each locales as locale (locale)}
					<a
						class={cn(
							'grid min-h-10 place-items-center rounded-lg px-3 text-sm uppercase',
							getLocale() === locale ? 'bg-amber-300 text-stone-950' : 'bg-stone-800'
						)}
						data-sveltekit-reload
						href={resolve(`${localizeHref('/prototype/hand-panel', { locale })}${query}` as Path)}
						>{locale}</a
					>
				{/each}
			</div>
			<p class="text-xs text-stone-300 tabular-nums">
				Last gesture: {probe.gesture}<br />
				Handle: {probe.counts.taps} taps, {probe.counts.drags} drags, {probe.counts.cancelled} taken by
				the system<br />
				Hand: {probe.counts.cards} card taps, {probe.counts.handSwipes} swipes<br />
				Panel {probe.height}px of {window.innerHeight}px
			</p>
		</div>
	{/if}
{/if}
