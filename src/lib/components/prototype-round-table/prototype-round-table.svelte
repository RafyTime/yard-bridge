<script lang="ts">
	// PROTOTYPE (#48): three Round table layouts on /?prototype=table, switchable with
	// ?variant=A|B|C, each driven through every table state with ?state=<scenario>.
	// Sample data only; nothing reaches Convex. The switcher sits at the top so it never
	// covers the hand dock whose reach (#58) is the thing being judged.
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PrototypeSwitcher from '../prototype-switcher.svelte';
	import { scenarioIds, scenarios, Table, type ScenarioId } from './table.svelte';
	import VariantFelt from './variant-felt.svelte';
	import VariantLog from './variant-log.svelte';
	import VariantSheet from './variant-sheet.svelte';

	const variants = { A: 'Felt table', B: 'Page + hand sheet', C: 'Move log' };
	type Key = keyof typeof variants;
	const variant = $derived.by((): Key => {
		const key = page.url.searchParams.get('variant');
		return key === 'B' || key === 'C' ? key : 'A';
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
	function choose(id: string) {
		const url = new URL(page.url.href);
		url.searchParams.set('state', id);
		goto(url, { replace: true, reset: false });
	}
</script>

<svelte:head><title>Round table prototype</title></svelte:head>

{#if variant === 'A'}<VariantFelt {table} />
{:else if variant === 'B'}<VariantSheet {table} />
{:else}<VariantLog {table} />{/if}

<PrototypeSwitcher {variants} current={variant}>
	{#snippet extra()}
		<select
			class="h-7 w-36 rounded-full bg-white/15 px-2 text-xs sm:w-56"
			aria-label="Table state"
			value={scenario}
			onchange={(event) => choose(event.currentTarget.value)}
		>
			{#each scenarioIds as id (id)}<option value={id} class="text-black"
					>{scenarios[id].label} ({scenarios[id].refs})</option
				>{/each}
		</select>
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
