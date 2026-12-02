<script lang="ts" generics="Key extends string">
	// PROTOTYPE: floating variant switcher. ←/→ cycle variants (outside text fields); the
	// variant lives in ?variant= so links are shareable. Only mounted in dev builds.
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';

	let {
		variants,
		current,
		extra
	}: { variants: Record<Key, string>; current: Key; extra?: Snippet } = $props();
	const keys = $derived(Object.keys(variants) as Key[]);
	let hidden = $state(false);
	function step(by: number) {
		const index = keys.indexOf(current);
		const url = new URL(page.url.href);
		url.searchParams.set('variant', keys[(index + by + keys.length) % keys.length]);
		goto(url, { replace: true, reset: false });
	}
	function onkeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement;
		if (target.closest('input, textarea, select, [contenteditable], [role=radiogroup]')) return;
		if (event.key === 'ArrowLeft') step(-1);
		if (event.key === 'ArrowRight') step(1);
	}
</script>

<svelte:window {onkeydown} />

{#if hidden}
	<button
		type="button"
		class="fixed bottom-2 left-2 z-50 size-6 rounded-full bg-fuchsia-600 text-[10px] font-bold text-white shadow-lg"
		aria-label="Show prototype switcher"
		onclick={() => (hidden = false)}>{current}</button
	>
{:else}
	<div
		class="fixed top-2 left-1/2 z-50 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-0.5 rounded-full bg-fuchsia-950/95 p-1 text-xs text-white shadow-2xl ring-2 ring-fuchsia-400"
		role="toolbar"
		aria-label="Prototype switcher"
	>
		<button
			type="button"
			class="grid size-7 place-items-center rounded-full hover:bg-white/15"
			aria-label="Previous variant"
			onclick={() => step(-1)}><HugeiconsIcon icon={ArrowLeft01Icon} size={16} /></button
		>
		<span class="px-1 font-semibold whitespace-nowrap" title={variants[current]}
			>{current}<span class="hidden sm:inline"> · {variants[current]}</span></span
		>
		<button
			type="button"
			class="grid size-7 place-items-center rounded-full hover:bg-white/15"
			aria-label="Next variant"
			onclick={() => step(1)}><HugeiconsIcon icon={ArrowRight01Icon} size={16} /></button
		>
		{@render extra?.()}
		<button
			type="button"
			class="grid size-7 place-items-center rounded-full hover:bg-white/15"
			aria-label="Hide prototype switcher"
			onclick={() => (hidden = true)}><HugeiconsIcon icon={Cancel01Icon} size={14} /></button
		>
	</div>
{/if}
