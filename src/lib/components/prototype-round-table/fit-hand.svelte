<script lang="ts" module>
	export const handModes = { fan: 'Fan', groups: 'Rank groups', rows: 'Rows' };
	export type HandMode = keyof typeof handModes;
</script>

<script lang="ts">
	// PROTOTYPE (#48, variant D): three ways to fit a whole hand without sideways scrolling.
	// Fan and Rank groups shrink the overlap to the available width; Rows wraps onto a second line.
	// Overlapped cards keep their badges on the visible left edge and dim without turning see-through.
	import { flip } from 'svelte/animate';
	import { cn } from '#lib/utils.js';
	import { arrive } from './flight';
	import { send } from './motion';
	import PlayingCard from './playing-card.svelte';
	import { cardKey, cardLabel, same, type Card, type Table } from './table.svelte';

	let {
		table,
		mode,
		from
	}: { table: Table; mode: HandMode; from: () => Element | null | undefined } = $props();

	const order = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
	const cardWidth = 64;
	let width = $state(0);

	// Rank groups sort the hand, so a Same rank group sits together; the others keep deal order.
	const cards = $derived(
		mode === 'groups'
			? table.hand.toSorted((a, b) => order.indexOf(a.rank) - order.indexOf(b.rank))
			: table.hand
	);
	// Horizontal step between card edges. A step under the card width means overlap.
	const steps = $derived.by(() => {
		const room = (width || 328) - cardWidth;
		const n = cards.length;
		if (mode === 'fan') {
			const step = Math.min(cardWidth + 6, room / Math.max(n - 1, 1));
			return cards.map((_, i) => (i ? step : 0));
		}
		// Groups: cards of one rank overlap tightly (inner), groups overlap less (outer).
		const starts = cards.map((card, i) => i > 0 && card.rank !== cards[i - 1].rank);
		const groups = starts.filter(Boolean).length;
		const ratio = 0.38;
		const outer = Math.min(cardWidth + 10, room / Math.max(groups + (n - 1 - groups) * ratio, 1));
		return cards.map((_, i) => (i === 0 ? 0 : starts[i] ? outer : Math.min(outer * ratio, 26)));
	});
	const overlapping = $derived(mode !== 'rows' && steps.slice(1).some((step) => step < cardWidth));
	const isFresh = (card: Card) => table.fresh.some((item) => same(item, card));
</script>

<ul
	bind:clientWidth={width}
	class={cn(
		'flex pt-5',
		mode === 'rows' ? 'flex-wrap justify-center gap-x-1.5 gap-y-3' : 'justify-center'
	)}
	aria-label="Hand"
>
	{#each cards as card, i (cardKey(card))}
		{@const position = table.selected(card)}
		{@const selectable = table.selectable(card)}
		{@const marked = isFresh(card)}
		<li
			style:margin-left={mode === 'rows' || i === 0 ? undefined : `${steps[i] - cardWidth}px`}
			animate:flip={{ duration: 250 }}
			in:arrive={{ from, delay: Math.min(i, 8) * 40 }}
			out:send={{ key: cardKey(card) }}
		>
			<button
				type="button"
				aria-pressed={position > 0}
				aria-label="{cardLabel(card)}{marked ? ', just drawn' : ''}{selectable
					? ''
					: ', not playable now'}"
				aria-disabled={!selectable}
				onclick={() => table.toggle(card)}
				class={cn(
					'block transition-transform duration-200 motion-reduce:transition-none',
					position ? '-translate-y-4' : selectable && table.isTurn && '-translate-y-1'
				)}
			>
				<PlayingCard
					{card}
					size={mode === 'rows' ? 'md' : 'hand'}
					order={position}
					{marked}
					stacked={overlapping}
					dim={table.isTurn && !selectable}
					class="shadow-md"
				/>
			</button>
		</li>
	{/each}
</ul>
