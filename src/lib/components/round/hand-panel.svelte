<script lang="ts">
	// The Round table's bottom panel: the status line above the hand and moves. On phones, while you
	// hold cards, it is a sheet (#94) that never closes, drawn from the one position in `Sheet`.
	import { tick, untrack, type Snippet } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUp01Icon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey } from '../../../convex/cards';
	import type { Round, Seat, Status } from '../../round/copy';
	import { compactHand, fullHandHeight, layoutHand } from '../../round/hand-layout';
	import { appear, still, swap } from '../../round/motion';
	import { Sheet } from '#lib/round/sheet.svelte.js';
	import { automaticLevel, type Level } from '../../round/sheet-levels';

	let {
		table,
		sheet,
		isTurn,
		line,
		seat,
		room,
		moves,
		waiting,
		children,
		footer,
		onreserve,
		height = $bindable(0)
	}: {
		table: Round;
		sheet: boolean;
		isTurn: boolean;
		line: Status;
		seat: Seat;
		/** How tall the panel can get before it covers the last move. */
		room: () => number;
		/** The action row, on any turn. */
		moves: () => HTMLElement | undefined;
		waiting: Snippet;
		/** The panel's body, given how open the hand is: 0 when compact, 1 when expanded. */
		children: Snippet<[number]>;
		footer: Snippet;
		/** Told the height the sheet can expand to, so the table keeps room for it at every height. */
		onreserve: (height: number) => void;
		height?: number;
	} = $props();

	const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
	const statusRow = { compact: 36, expanded: 44 };
	// Compact cuts a longer title at two lines, so the last move stays clear on the smallest phones.
	const compactTitle = 40;

	const drawer = new Sheet(
		untrack(() => (sheet ? 'compact' : 'expanded')),
		dragHeights
	);
	const open = $derived(drawer.open);
	const shown = $derived(drawer.shown);

	let section: HTMLElement | undefined = $state();
	let handle: HTMLElement | undefined = $state();
	let body: HTMLElement | undefined = $state();
	let bodyHeight = $state(0);
	let titleHeight = $state(0);
	let detailHeight = $state(0);
	// The latest lines. The old detail stays bound while it fades out with nothing to replace it.
	let title: HTMLElement | undefined = $state();
	let detail: HTMLElement | undefined = $state();

	const fullHeight = () => fullHandHeight(layoutHand(table.hand, body?.clientWidth || 328).rows);
	function statusHeights() {
		// The scroll height counts lines that compact cuts off. A title that comes back while it is
		// still fading out isn't bound again, so its row stands in.
		const full = title?.scrollHeight ?? titleHeight;
		const below = Math.max(20, line.detail && detail ? detail.offsetHeight : 0);
		return {
			compact: Math.max(statusRow.compact, Math.min(full, compactTitle)),
			expanded: Math.max(statusRow.expanded, full + below)
		};
	}
	// The whole sheet when expanded for this turn, before any selection adds to the action row.
	function expandedHeight() {
		if (!section) return 0;
		const { borderTopWidth, paddingBottom, rowGap } = getComputedStyle(section);
		// The same gap sits above the hand and between it and the action row.
		const chrome = [borderTopWidth, paddingBottom, rowGap, rowGap].map(parseFloat);
		return [
			...chrome,
			handle?.offsetHeight ?? 0,
			statusHeights().expanded,
			fullHeight(),
			moves()?.offsetHeight ?? 0
		].reduce((sum, part) => sum + part, 0);
	}

	// A new turn, hand or screen width decides the height once. Nothing else does, so a selected
	// Jack's suits can't shrink the sheet under your finger, and a height chosen by hand stays.
	const moment = $derived(
		sheet &&
			[table.id, table.currentSeatId, isTurn, table.hand.map(cardKey), innerWidth.current].join()
	);
	let started = false;
	$effect(() => {
		if (!moment) {
			untrack(() => {
				drawer.drop();
				onreserve(0);
				drawer.settle('expanded');
			});
			return;
		}
		// After the update and before the next frame, so this turn's status and actions are measured.
		void tick().then(() => {
			if (!sheet) return;
			const expanded = expandedHeight();
			onreserve(expanded);
			const automatic = automaticLevel(drawer.level, { isTurn, fits: expanded <= room() });
			// A drag under way ends at a height you choose, but never hides a turn that began during it.
			if (drawer.dragging) return drawer.raise(isTurn ? automatic : null);
			drawer.settle(automatic, !started || still());
			started = true;
		});
	});

	function dragHeights(): Record<Level, number> {
		if (!section || !body) throw new Error('The hand sheet was dragged before it was measured');
		const rowGap = parseFloat(getComputedStyle(section).rowGap);
		const full = fullHeight();
		const compact =
			rowGap + body.offsetHeight - lerp(compactHand.height, full, open) + compactHand.height;
		const status = statusHeights();
		return {
			lowest: 0,
			compact,
			expanded: compact + full - compactHand.height + status.expanded - status.compact
		};
	}
	function expand() {
		drawer.settle('expanded');
		// The arrow goes away, so its focus moves to the control that takes over.
		handle?.focus({ preventScroll: true });
	}
</script>

<section
	bind:this={section}
	class={cn(
		'absolute inset-x-0 bottom-0 z-10 mx-auto flex max-h-full w-full max-w-xl flex-col gap-(--gap) overflow-y-auto overscroll-contain rounded-t-3xl border-t bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] [--gap:0.75rem] lg:bottom-4 lg:rounded-3xl lg:border short:[--gap:0.5rem] max-lg:short:pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:short:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
		!sheet && 'pt-4 short:pt-3'
	)}
	aria-label={m.round_hand()}
	bind:offsetHeight={height}
>
	{#if sheet}
		<!-- A 20px strip whose 44px touch area reaches down over the status line. It stays at the top
		     when the sheet has to scroll. -->
		<button
			bind:this={handle}
			type="button"
			class="sticky top-0 z-10 -mx-4 mb-[calc(var(--gap)*-1)] grid h-5 shrink-0 cursor-grab touch-none place-items-center bg-background outline-none after:absolute after:inset-x-0 after:top-0 after:h-11 focus-visible:[&>span]:ring-3 focus-visible:[&>span]:ring-ring"
			aria-label={m.round_sheet_handle()}
			aria-expanded={drawer.level === 'expanded'}
			onpointerdown={drawer.down}
			onpointermove={drawer.move}
			onpointerup={drawer.up}
			onpointercancel={drawer.up}
			onclick={drawer.tap}
			><span class="h-1 w-10 rounded-full bg-muted-foreground/40"></span></button
		>
	{/if}
	<div
		class="flex shrink-0 items-center gap-3"
		style:min-height="{lerp(statusRow.compact, statusRow.expanded, open)}px"
	>
		<PlayerAvatar username={seat.username} avatar={seat.avatar} />
		<!-- Old and new lines share a grid cell, so a change swaps in place. -->
		<div class="min-w-0 flex-1" role="status">
			<div
				class="overflow-hidden"
				style:height={open > 0 && open < 1
					? `${lerp(Math.min(titleHeight, compactTitle), titleHeight, open)}px`
					: undefined}
			>
				<div class="grid" bind:offsetHeight={titleHeight}>
					{#key line.title}
						<p
							class={cn(
								'col-start-1 row-start-1 flex items-center gap-2 self-start font-semibold',
								sheet && 'leading-5',
								line.tone === 'alert' && 'text-destructive'
							)}
							in:swap
							out:swap
						>
							<span bind:this={title} class={cn('min-w-0 wrap-anywhere', !open && 'line-clamp-2')}
								>{line.title}</span
							>{#if line.tone === 'wait'}{@render waiting()}{/if}
						</p>
					{/key}
				</div>
			</div>
			<!-- Below expanded only sight loses this row; screen readers still hear it. -->
			<div class="overflow-hidden" style:height="{open * detailHeight}px" style:opacity={open}>
				<!-- Keeps room for a detail line, so one coming or going doesn't resize the panel. -->
				<div class="grid min-h-5" bind:offsetHeight={detailHeight}>
					{#if line.detail}
						{#key line.detail}<p
								bind:this={detail}
								class="col-start-1 row-start-1 self-start text-sm text-muted-foreground"
								in:swap
								out:swap
							>
								{line.detail}
							</p>{/key}
					{/if}
				</div>
			</div>
		</div>
		{#if sheet && isTurn}
			<!-- Its place stays when it goes, so the status line wraps the same at every height. -->
			<div class="-mr-2 size-9 shrink-0">
				{#if drawer.level !== 'expanded'}<button
						type="button"
						class="relative z-20 grid size-9 place-items-center rounded-full outline-none after:absolute after:-inset-1 focus-visible:ring-3 focus-visible:ring-ring"
						aria-label={m.round_sheet_expand()}
						in:appear
						onclick={expand}
						><HugeiconsIcon
							icon={ArrowUp01Icon}
							size={20}
							strokeWidth={2}
							aria-hidden="true"
							class="motion-safe:animate-[sheet-nudge_0.9s_ease-in-out_0.3s_3]"
						/></button
					>{/if}
			</div>
		{/if}
	</div>

	<!-- The gutters keep focus rings and scrolled cards clear of the clip. Between moves of the sheet
	     the height eases, such as when the result replaces the hand. -->
	<div
		class={cn(
			'-mx-4 -mb-1 shrink-0 overflow-hidden px-4 py-1',
			(!sheet || drawer.resting) &&
				'transition-[height] duration-200 ease-out motion-reduce:transition-none'
		)}
		style:height={bodyHeight ? `${shown * bodyHeight + 8}px` : undefined}
		style:margin-top="calc(-0.25rem - var(--gap) * {1 - shown})"
		style:opacity={shown}
		inert={shown < 0.5}
	>
		<!-- One column no wider than the panel, or the compact row of cards would stretch it. -->
		<div class="grid grid-cols-1" bind:this={body} bind:offsetHeight={bodyHeight}>
			{@render children(open)}
		</div>
	</div>
	{@render footer()}
</section>

<style>
	@keyframes -global-sheet-nudge {
		50% {
			translate: 0 -4px;
		}
	}
</style>
