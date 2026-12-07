<script lang="ts" module>
	export const handModes = {
		adaptive: 'Adaptive',
		fan: 'Fan',
		groups: 'Rank groups',
		rows: 'Rows'
	};
	export type HandMode = keyof typeof handModes;
</script>

<script lang="ts">
	// PROTOTYPE (#48, variant D): ways to fit a whole hand without sideways scrolling.
	// Fan and Rank groups shrink the overlap to the available width; Rows wraps onto a second line.
	// Adaptive sorts by rank with a small gap between ranks, keeps every card's visible strip at
	// least `minStrip` wide, and past that splits into two rows, the back one tucked behind.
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
	const cardHeight = cardWidth * 1.4;
	const minStrip = 28;
	const rankGap = 6;
	// How far the front row sits below the back one: enough to show the back row's corner index.
	const rowOffset = 50;
	let width = $state(0);

	// Rank groups sort the hand, so a Same rank group sits together; the others keep deal order.
	const cards = $derived(
		mode === 'groups' || mode === 'adaptive'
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
	// Adaptive: x/y for every card. One row while each strip can stay at least `minStrip` wide.
	const layout = $derived.by(() => {
		const room = width || 328;
		const row = (list: Card[]) => {
			const gaps = list.filter((card, i) => i > 0 && card.rank !== list[i - 1].rank).length;
			const step = Math.min(
				cardWidth + 6,
				(room - cardWidth - gaps * rankGap) / Math.max(list.length - 1, 1)
			);
			let x = 0;
			const xs = list.map((card, i) => {
				if (i > 0) x += step + (card.rank !== list[i - 1].rank ? rankGap : 0);
				return x;
			});
			const offset = (room - (x + cardWidth)) / 2;
			return { step, xs: xs.map((value) => value + offset) };
		};
		const single = row(cards);
		if (single.step >= minStrip || cards.length < 4)
			return { rows: 1, step: single.step, spots: single.xs.map((x) => ({ x, y: 0 })) };
		// Split near the middle, preferring a rank boundary so a group stays on one row.
		const middle = Math.ceil(cards.length / 2);
		const split =
			[0, 1, -1, 2, -2]
				.map((delta) => middle + delta)
				.find((i) => cards[i] && cards[i].rank !== cards[i - 1].rank) ?? middle;
		const back = row(cards.slice(0, split));
		const front = row(cards.slice(split));
		return {
			rows: 2,
			step: Math.min(back.step, front.step),
			spots: [...back.xs.map((x) => ({ x, y: 0 })), ...front.xs.map((x) => ({ x, y: rowOffset }))]
		};
	});
	const overlapping = $derived(
		mode === 'adaptive'
			? layout.step < cardWidth
			: mode !== 'rows' && steps.slice(1).some((step) => step < cardWidth)
	);
	const isFresh = (card: Card) => table.fresh.some((item) => same(item, card));
</script>

<ul
	bind:clientWidth={width}
	class={cn(
		'flex pt-5',
		mode === 'rows' && 'flex-wrap justify-center gap-x-1.5 gap-y-3',
		(mode === 'fan' || mode === 'groups') && 'justify-center',
		mode === 'adaptive' && 'relative box-content'
	)}
	style:height={mode === 'adaptive' ? `${cardHeight + (layout.rows - 1) * rowOffset}px` : undefined}
	aria-label="Hand"
>
	{#each cards as card, i (cardKey(card))}
		{@const position = table.selected(card)}
		{@const selectable = table.selectable(card)}
		{@const marked = isFresh(card)}
		{@const spot = mode === 'adaptive' ? layout.spots[i] : null}
		<li
			class={spot ? 'absolute' : undefined}
			style:left={spot ? `${spot.x}px` : undefined}
			style:top={spot ? `calc(1.25rem + ${spot.y}px)` : undefined}
			style:margin-left={mode === 'rows' || mode === 'adaptive' || i === 0
				? undefined
				: `${steps[i] - cardWidth}px`}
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
					corner={mode === 'adaptive' && layout.rows > 1}
					dim={table.isTurn && !selectable}
					class="shadow-md"
				/>
			</button>
		</li>
	{/each}
</ul>
