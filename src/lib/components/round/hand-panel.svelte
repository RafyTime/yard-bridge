<script lang="ts">
	// The Round table's bottom panel: the status line above the hand and moves. On phones, while you
	// hold cards, it is a sheet (#94) that never closes. One position runs through its heights and
	// everything inside is drawn from it, so drags and automatic changes look the same.
	import { tick, untrack, type Snippet } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { Tween } from 'svelte/motion';
	import { innerWidth } from 'svelte/reactivity/window';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUp01Icon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey } from '../../../convex/cards';
	import type { Round, Seat, Status } from '../../round/copy';
	import { compactHand, fullHandHeight, layoutHand } from '../../round/hand-layout';
	import {
		automaticLevel,
		positionOf,
		startDrag,
		tapLevel,
		type Level
	} from '../../round/hand-sheet';
	import { appear, still, swap } from '../../round/motion';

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
		/** Whether the panel is a sheet: on a phone, showing your hand. */
		sheet: boolean;
		isTurn: boolean;
		line: Status;
		/** Whom the status line is about. */
		seat: Seat;
		/** How tall the panel can get before it covers the last move. */
		room: () => number;
		/** The action row, on any turn. */
		moves: () => HTMLElement | undefined;
		/** Marks a status line that waits on someone. */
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

	let level = $state<Level>('compact');
	const position = new Tween(
		untrack(() => (sheet ? 1 : 2)),
		{ duration: 220, easing: cubicOut }
	);
	const open = $derived(Math.max(0, position.current - 1));
	const shown = $derived(Math.min(1, position.current));
	let dragging = $state(false);
	const resting = $derived(!dragging && position.current === position.target);
	function settle(next: Level, instant = still()) {
		level = next;
		void position.set(positionOf(next), instant ? { duration: 0 } : undefined);
	}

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
			dragging = false;
			drag = press = null;
			untrack(() => {
				onreserve(0);
				settle('expanded');
			});
			return;
		}
		// After the update and before the next frame, so this turn's status and actions are measured.
		void tick().then(() => {
			if (!sheet) return;
			const expanded = expandedHeight();
			onreserve(expanded);
			const automatic = automaticLevel(level, { isTurn, fits: expanded <= room() });
			// A drag under way ends at a height you choose, but never hides a turn that began during it.
			if (dragging) return void (raised = isTurn ? automatic : null);
			settle(automatic, !started || still());
			started = true;
		});
	});

	let press: { id: number; y: number; at: number } | null = null;
	let drag: ReturnType<typeof startDrag> | null = null;
	let dragged = false;
	// Where your turn puts the sheet, when it began during this drag.
	let raised: Level | null = null;
	function down(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (drag || !event.isPrimary || event.button) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		press = { id: event.pointerId, y: event.clientY, at: event.timeStamp };
		dragged = false;
	}
	function move(event: PointerEvent) {
		if (press?.id !== event.pointerId || !section || !body) return;
		if (!drag) {
			// Smaller movements are still a tap.
			if (Math.abs(event.clientY - press.y) < 6) return;
			const rowGap = parseFloat(getComputedStyle(section).rowGap);
			const full = fullHeight();
			const compact =
				rowGap + body.offsetHeight - lerp(compactHand.height, full, open) + compactHand.height;
			const status = statusHeights();
			drag = startDrag({
				level,
				position: position.current,
				heights: {
					lowest: 0,
					compact,
					expanded: compact + full - compactHand.height + status.expanded - status.compact
				},
				...press
			});
			raised = null;
			dragging = dragged = true;
		}
		void position.set(drag.move(event.clientY, event.timeStamp), { duration: 0 });
	}
	function up(event: PointerEvent) {
		if (press?.id !== event.pointerId) return;
		press = null;
		if (!drag) return;
		const next = event.type === 'pointercancel' ? drag.cancel() : drag.release(event.timeStamp);
		drag = null;
		dragging = false;
		settle(next === 'lowest' && raised ? raised : next);
	}
	function tap(event: MouseEvent) {
		// A drag ends in a click too; a key press, which has no click count, never does.
		if (dragged && event.detail) return void (dragged = false);
		settle(tapLevel(level));
	}
	function expand() {
		settle('expanded');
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
			aria-expanded={level === 'expanded'}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			onclick={tap}><span class="h-1 w-10 rounded-full bg-muted-foreground/40"></span></button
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
				{#if level !== 'expanded'}<button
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
			(!sheet || resting) &&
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
