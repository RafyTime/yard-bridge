<script lang="ts">
	// PROTOTYPE (#94): the hand panel as a sheet that never closes. A single position `p` runs
	// through the variant's snap heights, and everything inside is drawn from it, so a drag and an
	// automatic change look the same. The rows of cards slide between the full and compact layouts.
	import { untrack, type Snippet } from 'svelte';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { fade } from 'svelte/transition';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUp01Icon } from '@hugeicons/core-free-icons';
	import { Tween } from 'svelte/motion';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { ranks, sameCard, cardKey, type Card } from '../../../convex/cards';
	import { handCard, layoutHand, rowOffset } from '#lib/round/hand-layout.js';
	import { cardLabel, type Round } from '#lib/round/copy.js';
	import { appear, arrive, leave, reflow, still } from '#lib/round/motion.js';
	import PlayingCard from '#lib/components/round/playing-card.svelte';
	import SuitIcon, { suitColor } from '#lib/components/round/suit-icon.svelte';
	import type { Probe, Settings } from './settings.svelte';

	let {
		table,
		isTurn,
		chosen,
		selectable,
		settings,
		probe,
		room,
		from,
		ontoggle,
		hint,
		seekEnd,
		status,
		actions,
		height = $bindable(0)
	}: {
		table: Round;
		isTurn: boolean;
		chosen: readonly Card[];
		selectable: (card: Card) => boolean;
		settings: Settings;
		probe: Probe;
		/** Height the panel may take before it covers the last-move pill. */
		room: () => number;
		from: () => Element | null | undefined;
		ontoggle: (card: Card) => void;
		/** Keep the end of the compact hand, where the Aces are, in view. */
		seekEnd: boolean;
		/** What the status line gives back when its second row is hidden. */
		hint: number;
		/** Drawn with how much of its second row shows, 0 to 1. */
		status: Snippet<[number]>;
		actions: Snippet;
		height?: number;
	} = $props();

	const variant = $derived(settings.variant);
	const levels = $derived(
		variant === 'today'
			? ['full']
			: variant === 'b' || variant === 'd'
				? ['slim', 'compact', 'full']
				: ['compact', 'full']
	);
	const full = $derived(levels.length - 1);
	const compact = $derived(Math.max(0, full - 1));
	const hidesHint = $derived(variant === 'a' || variant === 'd');

	// Hand geometry. `lift` leaves room above the cards for a lifted card and its badges.
	const lift = 20;
	const peekLift = 12;
	const peekShows = 54;
	const peekStrip = 22;
	const gap = 12;
	let width = $state(0);
	let actionsHeight = $state(0);
	const layout = $derived(layoutHand(table.hand, width || 328));
	const cards = $derived(layout.cards.map((spot) => spot.card));
	const fullHeight = $derived(lift + handCard.height + (layout.rows - 1) * rowOffset);
	const peekHeight = $derived(variant === 'c' ? 62 : peekLift + peekShows);
	const peekStep = $derived(
		Math.min(
			handCard.width + 6,
			Math.max(peekStrip, ((width || 328) - handCard.width) / Math.max(cards.length - 1, 1))
		)
	);
	const peekWidth = $derived(handCard.width + peekStep * Math.max(cards.length - 1, 0));
	const peekOffset = $derived(Math.max(0, (width - peekWidth) / 2));

	const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
	const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
	// The hand and action row together at each snap height; Slim hides both.
	const heights = $derived(
		levels.map((level) =>
			level === 'slim'
				? 0
				: (level === 'full' ? fullHeight + gap + (hidesHint ? hint : 0) : peekHeight) +
					gap +
					actionsHeight
		)
	);
	function positionAt(target: number) {
		for (let i = 1; i < heights.length; i++)
			if (target <= heights[i] || i === full)
				return (
					i - 1 + clamp((target - heights[i - 1]) / Math.max(heights[i] - heights[i - 1], 1), 0, 1)
				);
		return 0;
	}
	const heightAt = (p: number) =>
		lerp(heights[Math.floor(p)], heights[Math.ceil(p)], p - Math.floor(p));

	const position = new Tween(1, { duration: 220, easing: cubicOut });
	const p = $derived(clamp(position.current, 0, full));
	// 0 at the compact height, 1 when fully open.
	const open = $derived(variant === 'today' ? 1 : clamp(p - compact, 0, 1));
	const shown = $derived(variant === 'b' || variant === 'd' ? clamp(p, 0, 1) : 1);
	const handHeight = $derived(lerp(peekHeight, fullHeight, open));

	let level = $state(0);
	const calls = $derived(variant === 'd' && isTurn && level < full);
	/** The height you last left the sheet at while it was not fully open. */
	let rest = $state(0);
	function settle(next: number, why: string) {
		level = clamp(next, 0, full);
		probe.level = levels[level];
		probe.why = why;
		const instant = still() || settings.motion === 'none';
		void position.set(level, { duration: instant ? 0 : 220 });
	}
	function choose(next: number) {
		if (next < full) rest = next;
		settle(next, 'you');
	}

	// Automatic heights are decided when the turn, the hand or a setting changes, and then left
	// alone: re-checking on every resize would shrink the sheet under your finger as soon as a
	// selected Jack adds its suit row. A choice made by hand lasts until the next such change.
	let sheet: HTMLElement | undefined = $state();
	let drag: {
		y: number;
		low: number;
		from: number;
		at: number;
		lastY: number;
		speed: number;
	} | null = null;
	let moved = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let first = true;
	$effect(() => {
		const { auto, cover } = settings;
		const mine = isTurn;
		void [table.id, table.hand.length, variant, width, settings.actions, !!table.effect];
		clearTimeout(timer);
		const wait = first ? 60 : mine || auto !== 'settled' ? 0 : 900;
		untrack(() => {
			if (first) {
				rest = compact;
				settle(compact, 'start');
			}
			// In D the lowest height is a look at the table, never where the sheet returns to.
			rest = variant === 'd' ? compact : Math.min(rest, compact);
			if (variant === 'today') return settle(0, 'fixed');
			if (auto === 'off' && !first) {
				if (variant === 'd' && mine && level < compact) settle(compact, 'your turn');
				return;
			}
			// After the update, so the action row for this turn is the one measured.
			timer = setTimeout(() => {
				first = false;
				if (drag) return;
				if (!mine) return settle(rest, 'their turn');
				const chrome = (sheet?.offsetHeight ?? 0) - heightAt(p);
				const covers = chrome + heights[full] > room();
				if (covers && cover === 'shrink') return settle(compact, 'your turn, no room');
				settle(full, 'your turn');
			}, wait);
		});
		return () => clearTimeout(timer);
	});

	function down(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!event.isPrimary || event.button) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		moved = false;
		drag = {
			y: event.clientY,
			// In D one long swipe down from fully open stops at compact, so nobody lands lower by accident.
			low: variant === 'd' && level === full ? compact : 0,
			from: heightAt(p),
			at: event.timeStamp,
			lastY: event.clientY,
			speed: 0
		};
	}
	function move(event: PointerEvent) {
		if (!drag) return;
		const travelled = drag.y - event.clientY;
		if (!moved && Math.abs(travelled) < 6) return;
		moved = true;
		const elapsed = Math.max(event.timeStamp - drag.at, 1);
		drag.speed = lerp(drag.speed, (drag.lastY - event.clientY) / elapsed, 0.5);
		drag.at = event.timeStamp;
		drag.lastY = event.clientY;
		void position.set(Math.max(drag.low, positionAt(drag.from + travelled)), { duration: 0 });
	}
	function up(event: PointerEvent) {
		if (!drag) return;
		const { speed, y } = drag;
		drag = null;
		if (event.type === 'pointercancel') {
			probe.counts.cancelled++;
			probe.gesture = 'handle: the system took the gesture';
			if (moved) choose(Math.round(p));
			return;
		}
		if (!moved) return;
		probe.counts.drags++;
		// A flick goes to the next height in its direction; a slow drag goes to the nearest one.
		choose(speed > 0.35 ? Math.ceil(p) : speed < -0.35 ? Math.floor(p) : Math.round(p));
		probe.gesture = `handle drag ${Math.round(y - event.clientY)}px`;
	}
	function tap() {
		// A drag ends in a click too.
		if (moved) return void (moved = false);
		probe.counts.taps++;
		probe.gesture = 'handle tap';
		choose(level === full ? compact : level + 1);
	}

	let scroller: HTMLElement | undefined = $state();
	$effect(() => {
		void [table.version, peekWidth, width, level];
		if (seekEnd && scroller) scroller.scrollLeft = open < 1 ? scroller.scrollWidth : 0;
	});

	// Watches the hand only to report what a touch there turned into.
	let touch: { x: number; y: number } | null = null;
	function handUp(event: PointerEvent) {
		if (!touch) return;
		const distance = Math.hypot(event.clientX - touch.x, event.clientY - touch.y);
		touch = null;
		if (event.type !== 'pointercancel' && distance < 10) return;
		probe.counts.handSwipes++;
		probe.gesture = event.type === 'pointercancel' ? 'hand scroll' : 'hand swipe';
	}

	const groups = $derived(
		ranks
			.map((rank) => ({ rank, cards: cards.filter((card) => card.rank === rank) }))
			.filter((group) => group.cards.length)
	);
</script>

<section
	bind:this={sheet}
	bind:offsetHeight={height}
	class={cn(
		'absolute inset-x-0 bottom-0 z-10 mx-auto flex max-h-full w-full max-w-xl flex-col overflow-y-auto overscroll-contain rounded-t-3xl border-t bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] short:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
		variant === 'today' && 'pt-4 short:pt-3'
	)}
	aria-label={m.round_hand()}
>
	{#if variant !== 'today'}
		<!-- 28px of layout (20px in D), with a 44px touch target reaching down over the status line's margin. -->
		<button
			type="button"
			class="relative z-10 grid {variant === 'd'
				? 'h-5'
				: 'h-7'} w-full shrink-0 cursor-grab touch-none place-items-center outline-none after:absolute after:-inset-x-4 after:top-0 after:h-11 focus-visible:[&>span]:ring-3 focus-visible:[&>span]:ring-ring"
			aria-label="Hand panel height"
			aria-expanded={level === full}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			onclick={tap}
			><span
				class={cn(
					'rounded-full bg-muted-foreground/40',
					variant === 'd' ? 'h-1 w-10' : 'h-1.5 w-11'
				)}
			></span></button
		>
	{/if}
	<div class="flex shrink-0 items-center">
		<div class="min-w-0 flex-1">{@render status(hidesHint ? open : 1)}</div>
		{#if calls}
			<!-- Your turn while the sheet is not open: a few bounces, then still. Above the handle's touch area. -->
			<button
				type="button"
				class="relative z-20 -mr-2 grid size-9 shrink-0 place-items-center rounded-full outline-none after:absolute after:-inset-1 focus-visible:ring-3 focus-visible:ring-ring"
				aria-label="Open your hand"
				in:fade={{ duration: still() ? 0 : 150, delay: 100 }}
				onclick={() => {
					probe.gesture = 'arrow tap';
					choose(full);
				}}
				><HugeiconsIcon
					icon={ArrowUp01Icon}
					size={20}
					strokeWidth={2}
					class={settings.motion === 'none' ? undefined : 'calls'}
				/></button
			>
		{/if}
	</div>

	<div
		class="-mx-4 shrink-0 overflow-hidden px-4"
		style:height="{shown * (gap + handHeight + open * gap)}px"
		style:opacity={shown}
		style:padding-top="{gap}px"
		inert={shown < 0.5}
	>
		<div class="relative" bind:clientWidth={width}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				bind:this={scroller}
				class={cn(
					'-mx-4 px-4',
					open < 1 && peekWidth > width
						? 'touch-pan-x [scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-x-contain'
						: 'touch-manipulation'
				)}
				style:height="{handHeight}px"
				style:opacity={variant === 'c' ? open : 1}
				inert={variant === 'c' && open < 0.5}
				onpointerdown={(event) => (touch = { x: event.clientX, y: event.clientY })}
				onpointerup={handUp}
				onpointercancel={handUp}
			>
				<ul
					class="relative"
					style:width="{lerp(Math.max(peekWidth, width), width, open)}px"
					style:height="{handHeight}px"
					aria-label={m.round_hand()}
				>
					{#each cards as card, i (cardKey(card))}
						{@const spot = layout.cards[i]}
						{@const picked = chosen.findIndex((item) => sameCard(item, card)) + 1}
						{@const canPick = picked > 0 || selectable(card)}
						{@const drawn = !!table.drawnCard && sameCard(table.drawnCard, card)}
						<li
							class="absolute"
							style:left="{lerp(peekOffset + i * peekStep, spot.x, open)}px"
							style:top="{lerp(peekLift, lift + spot.y, open)}px"
							animate:flip={{ duration: reflow }}
							in:arrive={{ from }}
							out:leave={{ card }}
						>
							<button
								type="button"
								class={cn(
									'relative block rounded-xl transition-transform duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/60 motion-reduce:transition-none',
									picked && !spot.y && open > 0.5
										? '-translate-y-4'
										: picked
											? '-translate-y-2'
											: canPick && isTurn && '-translate-y-1'
								)}
								aria-label={canPick
									? m.round_select_card({ card: cardLabel(card) })
									: cardLabel(card)}
								aria-pressed={canPick ? picked > 0 : undefined}
								disabled={!canPick}
								onclick={() => {
									probe.counts.cards++;
									probe.gesture = `card tap ${card.rank}`;
									ontoggle(card);
								}}
							>
								<PlayingCard
									{card}
									size="hand"
									corner={layout.rows > 1 || open < 0.5}
									dim={isTurn && !canPick}
									class={cn(
										drawn && 'ring-2 ring-amber-400 ring-offset-1',
										picked > 0 && 'ring-2 ring-sky-500'
									)}
								/>
								{#if picked}<span
										aria-hidden="true"
										transition:appear
										class="absolute -top-2 -left-1.5 grid size-5 place-items-center rounded-full bg-sky-500 text-[11px] font-bold text-white"
										>{picked}</span
									>{/if}
							</button>
						</li>
					{/each}
				</ul>
			</div>

			{#if variant === 'c'}
				<!-- One tile per rank, with its suits: nothing overlaps, and no hand needs to scroll. -->
				<div
					class="absolute inset-x-0 top-1 flex justify-center gap-1"
					style:opacity={1 - open}
					inert={open >= 0.5}
				>
					{#each groups as group (group.rank)}
						{@const playable = group.cards.some(selectable)}
						<button
							type="button"
							class={cn(
								'flex h-14 max-w-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border shadow-sm transition-colors duration-200',
								isTurn && !playable ? 'bg-stone-300 dark:bg-stone-600' : 'bg-white',
								playable && 'ring-2 ring-sky-500'
							)}
							aria-label={group.cards.map(cardLabel).join(', ')}
							onclick={() => {
								probe.gesture = `summary tap ${group.rank}`;
								choose(full);
							}}
						>
							<span class="text-lg leading-none font-medium text-stone-900">{group.rank}</span>
							<span
								class={cn('grid gap-px', group.cards.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}
							>
								{#each group.cards as card (card.suit)}<span class={suitColor(card.suit)}
										><SuitIcon suit={card.suit} class="size-3" /></span
									>{/each}
							</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<div
		class="shrink-0"
		class:overflow-hidden={shown < 1}
		style:height={shown < 1 ? `${shown * actionsHeight}px` : undefined}
		style:opacity={shown}
		inert={shown < 0.5}
	>
		<div bind:offsetHeight={actionsHeight}>{@render actions()}</div>
	</div>
</section>

<style>
	@media (prefers-reduced-motion: no-preference) {
		/* The icon is another component's element. */
		:global(.calls) {
			animation: calls 0.9s ease-in-out 0.3s 3;
		}
	}
	@keyframes -global-calls {
		50% {
			translate: 0 -4px;
		}
	}
</style>
