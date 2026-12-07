<script lang="ts">
	// PROTOTYPE (#48): Round table layouts on /?prototype=table, switchable with
	// ?variant=A|B|C|D, each driven through every table state with ?state=<scenario>.
	// D combines the owner's picks from A–C and takes ?hand=adaptive|fan|groups|rows to compare hands.
	// Sample data only; nothing reaches Convex. The switcher sits at the top so it never
	// covers the hand dock whose reach (#58) is the thing being judged.
	import { untrack } from 'svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { SmartPhone01Icon } from '@hugeicons/core-free-icons';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PrototypeSwitcher from '../prototype-switcher.svelte';
	import { handModes, type HandMode } from './fit-hand.svelte';
	import { scenarioIds, scenarios, Table, type ScenarioId } from './table.svelte';
	import VariantCombined from './variant-combined.svelte';
	import VariantFelt from './variant-felt.svelte';
	import VariantLog from './variant-log.svelte';
	import VariantSheet from './variant-sheet.svelte';

	const variants = { A: 'Felt table', B: 'Page + hand sheet', C: 'Move log', D: 'Combined' };
	type Key = keyof typeof variants;
	const variant = $derived.by((): Key => {
		const key = page.url.searchParams.get('variant');
		return key === 'A' || key === 'B' || key === 'C' ? key : 'D';
	});
	const hand = $derived.by((): HandMode => {
		const mode = page.url.searchParams.get('hand');
		return mode === 'fan' || mode === 'groups' || mode === 'rows' ? mode : 'adaptive';
	});
	const scenario = $derived.by((): ScenarioId => {
		const id = page.url.searchParams.get('state');
		return scenarioIds.find((item) => item === id) ?? 'your-turn';
	});
	const table = new Table();
	// Load before the first render, so server rendering sees a populated table too.
	table.load(untrack(() => scenario));
	// Reloading a scenario (or picking it again) resets the in-memory table.
	let loads = $state(0);
	$effect(() => {
		void loads;
		const id = scenario;
		untrack(() => table.load(id));
	});
	function choose(key: 'state' | 'hand', id: string) {
		const url = new URL(page.url.href);
		url.searchParams.set(key, id);
		goto(url, { replace: true, reset: false });
	}
</script>

<svelte:head><title>Round table prototype</title></svelte:head>

{#if variant === 'A'}<VariantFelt {table} />
{:else if variant === 'B'}<VariantSheet {table} />
{:else if variant === 'C'}<VariantLog {table} />
{:else}<VariantCombined {table} {hand} />{/if}

<!-- Phones held sideways get a prompt instead of a broken table; the web can't lock rotation. -->
<div
	class="fixed inset-0 z-[60] hidden flex-col items-center justify-center gap-3 bg-background p-6 text-center [@media(orientation:landscape)_and_(max-height:500px)]:flex"
	role="alert"
>
	<HugeiconsIcon icon={SmartPhone01Icon} size={40} class="motion-safe:animate-pulse" />
	<p class="font-semibold">Turn your phone upright</p>
	<p class="text-sm text-muted-foreground">The table is laid out for portrait.</p>
</div>

<PrototypeSwitcher {variants} current={variant}>
	{#snippet extra()}
		<select
			class="h-7 w-28 rounded-full bg-white/15 px-2 text-xs sm:w-56"
			aria-label="Table state"
			value={scenario}
			onchange={(event) => choose('state', event.currentTarget.value)}
		>
			{#each scenarioIds as id (id)}<option value={id} class="text-black"
					>{scenarios[id].label} ({scenarios[id].refs})</option
				>{/each}
		</select>
		{#if variant === 'D'}<select
				class="h-7 w-20 rounded-full bg-white/15 px-2 text-xs sm:w-28"
				aria-label="Hand layout"
				value={hand}
				onchange={(event) => choose('hand', event.currentTarget.value)}
			>
				{#each Object.entries(handModes) as [id, label] (id)}<option value={id} class="text-black"
						>{label}</option
					>{/each}
			</select>{/if}
		<button
			type="button"
			class="h-7 rounded-full px-2 hover:bg-white/15"
			aria-label="Reset this state"
			onclick={() => loads++}>↺</button
		>
		<button
			type="button"
			class="h-7 rounded-full px-2 font-semibold hover:bg-white/15"
			aria-label="Plural language"
			onclick={() => (table.lang = table.lang === 'en' ? 'uk' : 'en')}
			>{table.lang.toUpperCase()}</button
		>
	{/snippet}
</PrototypeSwitcher>
