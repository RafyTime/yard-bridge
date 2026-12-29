<script lang="ts">
	// The Adaptive hand (#48): sorted by rank, every card keeps a strip of at least 28px, and large
	// hands tuck into a second row. Drawn cards fly in from the draw pile, played cards fly to the
	// discard pile, and the rest reflow into place. The compact sheet (#94) tucks it into one row that
	// scrolls sideways, and `open` runs between the two.
	import { flip } from 'svelte/animate';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey, sameCard, type Card } from '../../../convex/cards';
	import {
		compactHand,
		fullHandHeight,
		handCard,
		handLift,
		layoutCompactHand,
		layoutHand
	} from '../../round/hand-layout';
	import { cardLabel } from '../../round/copy';
	import { appear, arrive, leave, reflow } from '../../round/motion';
	import PlayingCard from './playing-card.svelte';

	let {
		hand,
		chosen,
		drawn,
		isTurn,
		disabled,
		selectable,
		from,
		open = 1,
		reveal = [],
		ontoggle
	}: {
		hand: readonly Card[];
		/** The ordered group being arranged. */
		chosen: readonly Card[];
		/** A drawn card that must be played (#59). */
		drawn: Card | null;
		isTurn: boolean;
		disabled: boolean;
		selectable: (card: Card) => boolean;
		/** Where newly drawn cards come from. */
		from: () => Element | null | undefined;
		/** From 0, the compact row, to 1, the full hand. */
		open?: number;
		/** Cards the compact row scrolls to, such as Aces that can cancel an effect. */
		reveal?: readonly Card[];
		ontoggle: (card: Card) => void;
	} = $props();

	let width = $state(0);
	const layout = $derived(layoutHand(hand, width || 328));
	const overlapping = $derived(
		layout.cards.some(
			(spot, i) =>
				i > 0 && spot.y === layout.cards[i - 1].y && spot.x - layout.cards[i - 1].x < handCard.width
		)
	);
	const compact = $derived(layoutCompactHand(hand, width || 328));
	const lerp = (a: number, b: number) => a + (b - a) * open;
	const height = $derived(lerp(compactHand.height, fullHandHeight(layout.rows)));

	let scroller: HTMLElement | undefined = $state();
	const revealed = $derived(reveal.map(cardKey).join());
	// Again on every step towards compact, whose full width is only there at the end.
	$effect(() => {
		if (!scroller || !revealed || open === 1) return;
		const keys = revealed.split(',');
		const xs = compact.cards.flatMap(({ card, x }) => (keys.includes(cardKey(card)) ? [x] : []));
		if (!xs.length) return;
		scroller.scrollLeft = (Math.min(...xs) + Math.max(...xs) + handCard.width - width) / 2;
	});
</script>

<!-- Hidden: screen readers hear it only as the drawn card's description, never on its own. -->
<p id="drawn-note" hidden>{m.round_drawn_note()}</p>
<div bind:clientWidth={width}>
	<div
		bind:this={scroller}
		class={cn(
			'-mx-4 px-4',
			open < 1 &&
				'touch-pan-x [scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-x-contain'
		)}
		style:height="{height}px"
	>
		<ul
			class={cn('relative', open < 1 && 'overflow-y-clip')}
			style:width="{lerp(compact.width, width)}px"
			style:height="{height}px"
			aria-label={m.round_hand()}
		>
			{#each layout.cards as { card, x, y }, i (cardKey(card))}
				{@const order = chosen.findIndex((item) => sameCard(item, card)) + 1}
				{@const canPick = order > 0 || selectable(card)}
				{@const marked = !!drawn && sameCard(drawn, card)}
				<li
					class="absolute"
					style:left="{lerp(compact.cards[i].x, x)}px"
					style:top="{lerp(compactHand.lift, handLift + y)}px"
					animate:flip={{ duration: reflow }}
					in:arrive={{ from }}
					out:leave={{ card }}
				>
					<button
						type="button"
						class={cn(
							'relative block rounded-xl transition-transform duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/60 motion-reduce:transition-none',
							// A front-row card lifts only slightly, so the back-row suit beneath stays visible;
							// its ring and order badge already mark it chosen.
							order && open < 0.5
								? '-translate-y-1.5'
								: order && !y
									? '-translate-y-4'
									: (order || (canPick && isTurn)) && '-translate-y-1'
						)}
						aria-label={canPick ? m.round_select_card({ card: cardLabel(card) }) : cardLabel(card)}
						aria-pressed={canPick ? order > 0 : undefined}
						aria-describedby={marked ? 'drawn-note' : undefined}
						disabled={!canPick || disabled}
						onclick={() => ontoggle(card)}
					>
						<PlayingCard
							{card}
							size="hand"
							corner={layout.rows > 1 || open < 1}
							dim={isTurn && !canPick}
							class={cn(
								marked && 'ring-2 ring-amber-400 ring-offset-1',
								order > 0 && 'ring-2 ring-sky-500'
							)}
						/>
						<!-- The compact row has no room for the label; the ring marks the card there. -->
						{#if marked && open >= 0.5}<span
								aria-hidden="true"
								transition:appear
								class={cn(
									'absolute rounded-full bg-amber-400 px-1.5 text-[10px] leading-4 font-bold whitespace-nowrap text-amber-950',
									overlapping ? '-top-5 left-0' : '-top-2 left-1/2 -translate-x-1/2'
								)}>{m.round_new()}</span
							>{/if}
						{#if order}<span
								aria-hidden="true"
								transition:appear
								class={cn(
									'absolute grid size-5 place-items-center rounded-full bg-sky-500 text-[11px] font-bold text-white',
									open < 0.5
										? '-top-1.5 -left-1.5'
										: overlapping
											? '-top-2.5 -left-1.5'
											: '-top-2 -right-2'
								)}>{order}</span
							>{/if}
					</button>
				</li>
			{/each}
		</ul>
	</div>
</div>
