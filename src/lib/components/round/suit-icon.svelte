<script lang="ts" module>
	import { Clubs02Icon, DiamondIcon, HeartIcon, SpadesIcon } from '@hugeicons/core-free-icons';
	import type { Suit } from '../../../convex/cards';

	const shapes = {
		spades: SpadesIcon,
		clubs: Clubs02Icon,
		hearts: HeartIcon,
		diamonds: DiamondIcon
	} satisfies Record<Suit, unknown>;
	const red = (suit: Suit) => suit === 'hearts' || suit === 'diamonds';
	/** A suit's colour on a white card face, which stays white in dark mode. */
	export const suitColor = (suit: Suit) => (red(suit) ? 'text-[#e5534b]' : 'text-stone-900');
	/** A suit's colour on the app's own surfaces, which follow the theme. */
	export const suitTint = (suit: Suit) => (red(suit) ? 'text-[#e5534b]' : 'text-foreground');
</script>

<script lang="ts">
	// A suit drawn with its filled Hugeicons shape, inlined so it needs no icon component. Always
	// decorative: callers name the suit.
	import { cn } from '#lib/utils.js';

	let { suit, class: className }: { suit: Suit; class?: string } = $props();
</script>

<svg viewBox="0 0 24 24" class={cn('shrink-0', className)} aria-hidden="true"
	><path
		d={String(shapes[suit][0][1].d)}
		fill="currentColor"
		stroke="currentColor"
		stroke-width="1.5"
		stroke-linejoin="round"
	/></svg
>
