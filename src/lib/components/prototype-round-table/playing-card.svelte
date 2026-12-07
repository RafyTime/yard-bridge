<script lang="ts">
	// PROTOTYPE (#48): a card face or back. Callers wrap it in a button when it is selectable.
	// Rank and suit both sit on the left edge, so a card stays readable under heavy overlap.
	// Suits use the Hugeicons shapes, drawn filled and rendered inline so they server-render.
	import { Clubs02Icon, DiamondIcon, HeartIcon, SpadesIcon } from '@hugeicons/core-free-icons';
	import { cn } from '#lib/utils.js';
	import { isRed, suitName, type Card, type Suit } from './table.svelte';

	let {
		card,
		size = 'md',
		marked = false,
		order = 0,
		dim = false,
		stacked = false,
		corner = false,
		class: className
	}: {
		/** Omit for a face-down card. */
		card?: Card;
		size?: 'xs' | 'sm' | 'md' | 'hand' | 'lg' | 'xl';
		/** The freshly drawn card (#59). */
		marked?: boolean;
		/** Position in the selected group, 1-based; 0 when not selected. */
		order?: number;
		dim?: boolean;
		/** In an overlapping hand: badges hug the visible left edge. */
		stacked?: boolean;
		/** Also print a small suit under the rank, for hands whose lower half can be covered. */
		corner?: boolean;
		class?: string;
	} = $props();
	const sizes = {
		xs: 'w-6 rounded-[5px] text-[0px]',
		sm: 'w-10 rounded-lg text-[15px]',
		md: 'w-15 rounded-xl text-[22px]',
		hand: 'w-16 rounded-xl text-2xl',
		lg: 'w-22 rounded-2xl text-[32px]',
		xl: 'w-28 rounded-[20px] text-[40px]'
	};
	const shapes = {
		spades: SpadesIcon,
		clubs: Clubs02Icon,
		hearts: HeartIcon,
		diamonds: DiamondIcon
	} satisfies Record<Suit, unknown>;
	const path = (suit: Suit) => shapes[suit][0][1].d as string;
</script>

<div
	class={cn(
		'relative aspect-[5/7] shrink-0 shadow-[0_1px_2px_rgb(0_0_0/0.1),0_4px_14px_rgb(0_0_0/0.08)] select-none',
		sizes[size],
		card
			? dim
				? 'bg-stone-400 text-stone-700 dark:bg-stone-600 dark:text-stone-800'
				: cn('bg-white', isRed(card.suit) ? 'text-[#e5534b]' : 'text-stone-900')
			: 'bg-[repeating-linear-gradient(45deg,#2f4a6d_0_4px,#36557c_4px_8px)] ring-[1.5px] ring-white ring-inset',
		marked && 'ring-2 ring-amber-400 ring-offset-1 ring-offset-transparent',
		order > 0 && 'ring-2 ring-sky-500',
		className
	)}
>
	{#if card}
		<span
			class="absolute top-[7%] left-[13%] flex flex-col items-start gap-[0.12em] leading-none font-medium tracking-tight"
			>{card.rank}{#if corner}<svg viewBox="0 0 24 24" class="size-[0.55em]" aria-hidden="true"
					><path
						d={path(card.suit)}
						fill="currentColor"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linejoin="round"
					/></svg
				>{/if}</span
		>
		<svg
			viewBox="0 0 24 24"
			class="absolute bottom-[9%] left-[11%] size-[0.8em]"
			role="img"
			aria-label={suitName[card.suit]}
			><path
				d={path(card.suit)}
				fill="currentColor"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linejoin="round"
			/></svg
		>
	{/if}
	{#if marked}<span
			class="absolute {stacked
				? '-top-7 left-1'
				: '-top-2 left-1/2 -translate-x-1/2'} rounded-full bg-amber-400 px-1.5 text-[10px] leading-4 font-bold whitespace-nowrap text-amber-950"
			>New</span
		>{/if}
	{#if order}<span
			class="absolute {stacked
				? '-top-2.5 -left-1.5'
				: '-top-2 -right-2'} grid size-5 place-items-center rounded-full bg-sky-500 text-[11px] font-bold text-white"
			>{order}</span
		>{/if}
</div>
