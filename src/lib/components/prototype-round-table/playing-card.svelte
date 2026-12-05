<script lang="ts">
	// PROTOTYPE (#48): a card face or back. Callers wrap it in a button when it is selectable.
	import { cn } from '#lib/utils.js';
	import { isRed, suitSymbol, type Card } from './table.svelte';

	let {
		card,
		size = 'md',
		marked = false,
		order = 0,
		dim = false,
		stacked = false,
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
		/** In an overlapping hand: badges hug the visible left edge and dimming stays opaque. */
		stacked?: boolean;
		class?: string;
	} = $props();
	const sizes = {
		xs: 'w-6 rounded-[4px] text-[0px]',
		sm: 'w-10 rounded-md text-xs',
		md: 'w-15 rounded-lg text-base',
		hand: 'w-16 rounded-lg text-base',
		lg: 'w-22 rounded-xl text-xl',
		xl: 'w-28 rounded-xl text-2xl'
	};
</script>

<div
	class={cn(
		'relative aspect-[5/7] shrink-0 border shadow-sm select-none',
		sizes[size],
		card
			? 'border-stone-300/80 bg-[#fffdf8] dark:border-stone-600 dark:bg-stone-100'
			: 'border-white/40 bg-[repeating-linear-gradient(45deg,#2f4a6d_0_4px,#36557c_4px_8px)]',
		card && (isRed(card.suit) ? 'text-rose-600' : 'text-stone-900'),
		marked && 'ring-2 ring-amber-400 ring-offset-1 ring-offset-transparent',
		order > 0 && 'ring-2 ring-sky-500',
		dim && (stacked ? 'brightness-[0.82] grayscale' : 'opacity-55 saturate-50'),
		className
	)}
>
	{#if card}
		<span class="absolute top-[6%] left-[10%] leading-none font-semibold tracking-tight"
			>{card.rank}<span class="block text-[0.85em]">{suitSymbol[card.suit]}</span></span
		>
		<span
			class="absolute inset-0 grid place-items-center pt-[18%] text-[1.9em] leading-none"
			aria-hidden="true">{suitSymbol[card.suit]}</span
		>
	{/if}
	{#if marked}<span
			class="absolute {stacked
				? '-bottom-2 left-0.5'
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
