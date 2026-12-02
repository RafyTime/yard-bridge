<script lang="ts">
	// PROTOTYPE (#57, #58, #15): the buttons for whatever the viewer can do right now.
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import SuitPicker from './suit-picker.svelte';
	import { cardKey, short, t, type Table } from './table.svelte';

	let {
		table,
		row = false,
		class: className
	}: { table: Table; row?: boolean; class?: string } = $props();
	const phase = $derived(table.phase);
	const playLabel = $derived(
		table.selection.length ? `Play ${table.selection.map(short).join(' ')}` : 'Play'
	);
</script>

{#if table.isTurn && !table.roundOver}
	<div class={cn('flex flex-col gap-2', className)}>
		{#if phase.kind === 'openingSuit'}
			<SuitPicker bind:value={table.jackSuit} label="Suit for the opening Jack" compact={row} />
			<Button
				class="min-h-12 text-base"
				disabled={!table.jackSuit}
				onclick={() => table.chooseOpeningSuit()}>Confirm suit</Button
			>
		{:else if phase.kind === 'effect'}
			<div class={cn('flex gap-2', !row && 'flex-col')}>
				<Button class="min-h-12 flex-1 text-base" onclick={() => table.accept()}
					>Take {t.cards(table.lang, phase.draw)}{phase.skip ? ' and skip' : ''}</Button
				>
				{#each table.aces as ace (cardKey(ace))}<Button
						variant="outline"
						class="min-h-12 flex-1 text-base"
						onclick={() => table.cancel(ace)}>Cancel with {short(ace)}</Button
					>{/each}
			</div>
		{:else}
			{#if table.needsSuit}<SuitPicker bind:value={table.jackSuit} compact={row} />{/if}
			<div class="flex gap-2">
				<Button
					class="min-h-12 flex-[2] text-base"
					disabled={!table.canPlay}
					onclick={() => table.play()}
					>{table.needsSuit && !table.jackSuit ? 'Pick a suit to play' : playLabel}</Button
				>
				{#if table.selection.length && phase.kind !== 'drawn'}<Button
						variant="ghost"
						class="min-h-12"
						onclick={() => table.clear()}>Clear</Button
					>
				{:else if table.canDraw}<Button
						variant="outline"
						class="min-h-12 flex-1 text-base"
						onclick={() => table.draw()}>Draw</Button
					>{/if}
			</div>
		{/if}
	</div>
{/if}
