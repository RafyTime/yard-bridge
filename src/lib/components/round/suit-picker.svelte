<script lang="ts">
	// The Jack suit choice (#57): tapping a suit only selects it, and Play or Confirm commits it.
	// A radio group, so arrow keys move the choice and screen readers announce the checked suit.
	import { cn } from '#lib/utils.js';
	import { suits, type Suit } from '../../../convex/cards';
	import { isRed, suitPath } from './playing-card.svelte';

	let {
		value = $bindable(null),
		label,
		names,
		disabled = false
	}: {
		value: Suit | null;
		label: string;
		names: Record<Suit, string>;
		disabled?: boolean;
	} = $props();
	let buttons: HTMLButtonElement[] = $state([]);
	function onkeydown(event: KeyboardEvent, index: number) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		const next = (index + step + suits.length) % suits.length;
		value = suits[next];
		buttons[next]?.focus();
	}
</script>

<div role="radiogroup" aria-label={label} class="grid grid-cols-4 gap-2">
	{#each suits as suit, index (suit)}
		{@const checked = value === suit}
		<button
			bind:this={buttons[index]}
			type="button"
			role="radio"
			aria-checked={checked}
			aria-label={names[suit]}
			tabindex={checked || (!value && index === 0) ? 0 : -1}
			{disabled}
			onclick={() => (value = suit)}
			onkeydown={(event) => onkeydown(event, index)}
			class={cn(
				'grid min-h-11 place-items-center rounded-xl border bg-background transition-[transform,background-color,box-shadow] duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 motion-reduce:transition-none',
				isRed(suit) ? 'text-[#e5534b]' : 'text-foreground',
				checked && 'scale-105 border-sky-500 bg-sky-50 ring-2 ring-sky-500 dark:bg-sky-950'
			)}
			><svg viewBox="0 0 24 24" class="size-6" aria-hidden="true"
				><path
					d={suitPath(suit)}
					fill="currentColor"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linejoin="round"
				/></svg
			></button
		>
	{/each}
</div>
