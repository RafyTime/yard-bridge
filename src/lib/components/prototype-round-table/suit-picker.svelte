<script lang="ts">
	// PROTOTYPE (#57): tapping a suit only selects it; Play commits. Arrow keys move the choice.
	import { cn } from '#lib/utils.js';
	import { isRed, suitName, suits, suitSymbol, type Suit } from './table.svelte';

	let {
		value = $bindable(null),
		compact = false,
		label = 'Suit for the Jack'
	}: { value: Suit | null; compact?: boolean; label?: string } = $props();
	let buttons: HTMLButtonElement[] = $state([]);
	function onkeydown(event: KeyboardEvent, index: number) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		const next = (index + step + suits.length) % suits.length;
		value = suits[next];
		buttons[next]?.focus();
	}
</script>

<div role="radiogroup" aria-label={label} class={cn('grid grid-cols-4 gap-2', compact && 'gap-1')}>
	{#each suits as suit, index (suit)}
		{@const checked = value === suit}
		<button
			bind:this={buttons[index]}
			type="button"
			role="radio"
			aria-checked={checked}
			aria-label={suitName[suit]}
			tabindex={checked || (!value && index === 0) ? 0 : -1}
			onclick={() => (value = suit)}
			onkeydown={(event) => onkeydown(event, index)}
			class={cn(
				'flex min-h-11 flex-col items-center justify-center rounded-lg border bg-background text-2xl transition-[transform,background-color] motion-reduce:transition-none',
				isRed(suit) ? 'text-rose-600' : 'text-foreground',
				checked && 'scale-105 border-sky-500 bg-sky-50 ring-2 ring-sky-500 dark:bg-sky-950',
				compact && 'min-h-10 text-xl'
			)}
			><span aria-hidden="true">{suitSymbol[suit]}</span>{#if !compact}<span
					class="text-[11px] text-muted-foreground">{suitName[suit]}</span
				>{/if}</button
		>
	{/each}
</div>
