<script lang="ts" module>
	import { Clubs02Icon, DiamondIcon, HeartIcon, SpadesIcon } from '@hugeicons/core-free-icons';
	import type { Suit } from '../../../convex/cards';

	const shapes = {
		spades: SpadesIcon,
		clubs: Clubs02Icon,
		hearts: HeartIcon,
		diamonds: DiamondIcon
	} satisfies Record<Suit, unknown>;
	/** The filled Hugeicons outline for a suit, inlined so it renders without the icon component. */
	export const suitPath = (suit: Suit) => String(shapes[suit][0][1].d);
	export const isRed = (suit: Suit) => suit === 'hearts' || suit === 'diamonds';
</script>

<script lang="ts">
	// A card face or back, always decorative: callers name it, for example on the button around it.
	// Rank and suit sit on the left edge, so a card stays readable under heavy overlap.
	import { cn } from '#lib/utils.js';
	import type { Card } from '../../../convex/cards';

	let {
		card,
		size = 'md',
		dim = false,
		corner = false,
		class: className
	}: {
		/** Omit for a face-down card. */
		card?: Card;
		size?: 'xs' | 'sm' | 'md' | 'hand' | 'xl';
		/** Unplayable right now: solid grey, never see-through. */
		dim?: boolean;
		/** Also print a small suit under the rank, for hand rows whose lower half is covered. */
		corner?: boolean;
		class?: string;
	} = $props();
	const sizes = {
		xs: 'w-6 rounded-[5px] text-[0px]',
		sm: 'w-10 rounded-lg text-[15px]',
		md: 'w-15 rounded-xl text-[22px]',
		hand: 'w-16 rounded-xl text-2xl',
		// Short screens keep the piles small, so the hand panel never covers the table.
		xl: 'w-24 rounded-[18px] text-[34px] sm:w-28 sm:rounded-[20px] sm:text-[40px] [@media(max-height:700px)]:w-18 [@media(max-height:700px)]:rounded-xl [@media(max-height:700px)]:text-[26px]'
	};
</script>

{#snippet suit(card: Card, className: string)}
	<svg viewBox="0 0 24 24" class={className} aria-hidden="true"
		><path
			d={suitPath(card.suit)}
			fill="currentColor"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linejoin="round"
		/></svg
	>
{/snippet}

<div
	aria-hidden="true"
	class={cn(
		'relative aspect-[5/7] shrink-0 shadow-[0_1px_2px_rgb(0_0_0/0.1),0_4px_14px_rgb(0_0_0/0.08)] transition-colors duration-200 select-none motion-reduce:transition-none',
		sizes[size],
		card
			? dim
				? 'bg-stone-400 text-stone-700 dark:bg-stone-600 dark:text-stone-800'
				: cn('bg-white', isRed(card.suit) ? 'text-[#e5534b]' : 'text-stone-900')
			: 'bg-[repeating-linear-gradient(45deg,#2f4a6d_0_4px,#36557c_4px_8px)] ring-[1.5px] ring-white ring-inset',
		className
	)}
>
	{#if card}
		<span
			class="absolute top-[7%] left-[13%] flex flex-col items-start gap-[0.12em] leading-none font-medium tracking-tight"
			>{card.rank}{#if corner}{@render suit(card, 'size-[0.55em]')}{/if}</span
		>
		{@render suit(card, 'absolute bottom-[9%] left-[11%] size-[0.8em]')}
	{/if}
</div>
