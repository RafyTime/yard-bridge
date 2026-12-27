<script lang="ts">
	// PROTOTYPE (#94): the phone Round table from round-table.svelte with a mock Round, no backend
	// and no result, so only the bottom panel differs. Copied, not shared: throw it away with #94.
	import { tick, untrack, type Snippet } from 'svelte';
	import { flip } from 'svelte/animate';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { CrownIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey, sameCard, type Card, type Suit } from '../../../convex/cards';
	import { batchProblem } from '../../../convex/roundTurns';
	import {
		cardCount,
		cardLabel,
		describeEvent,
		seatOf,
		statusOf,
		suitName,
		type Round,
		type SeatId
	} from '#lib/round/copy.js';
	import { appear, deal, departed, fly, reflow, sink, still, swap } from '#lib/round/motion.js';
	import PlayingCard from '#lib/components/round/playing-card.svelte';
	import SuitIcon, { suitTint } from '#lib/components/round/suit-icon.svelte';
	import SuitPicker from '#lib/components/round/suit-picker.svelte';
	import HandSheet from './hand-sheet.svelte';
	import { game, type Command } from './mock-round.svelte';
	import type { Probe, Settings } from './settings.svelte';

	let {
		table,
		settings,
		probe,
		bar,
		onmove
	}: {
		table: Round;
		settings: Settings;
		probe: Probe;
		bar: Snippet;
		onmove: (command: Command) => void;
	} = $props();
	const data = $derived(table);
	const opponents = game.seats.filter((seat) => seat.id !== game.viewerSeatId);
	const frozen = false;

	let selection = $state<{ key: string; cards: Card[]; suit: Suit | null }>({
		key: '',
		cards: [],
		suit: null
	});
	const keyOf = (round: Round) => `${round.id}:${round.version}`;
	const current = $derived(selection.key === keyOf(table) ? selection : null);
	const chosen = $derived(current?.cards ?? []);
	const jackSuit = $derived(current?.suit ?? null);
	function select(round: Round, cards: Card[], suit: Suit | null) {
		selection = { key: keyOf(round), cards, suit };
	}
	function legalBatch(round: Round, batch: readonly Card[]) {
		const { topCard: top, activeSuit, mustCover, drawnCard } = round;
		return !batchProblem({ top, activeSuit, mustCover, drawnCard }, batch, game.rules);
	}
	function canSelect(round: Round, card: Card) {
		if (!chosen.length) return round.playable.some((item) => sameCard(item, card));
		return legalBatch(round, [...chosen, card]);
	}
	function toggle(round: Round, card: Card) {
		const cards = chosen.some((item) => sameCard(item, card))
			? chosen.filter((item) => !sameCard(item, card))
			: [...chosen, card];
		const keep = cards.at(-1)?.rank === 'J' && chosen.at(-1)?.rank === 'J';
		select(round, cards, keep ? jackSuit : null);
	}

	let drawPile: HTMLElement | undefined = $state();
	const seatElements: Partial<Record<SeatId, HTMLElement>> = $state({});
	let panelHeight = $state(0);
	let feedOpen = $state(false);
	let titleHeight = $state(0);
	let detailHeight = $state(0);
	const hint = $derived(Math.max(44, titleHeight + detailHeight) - Math.max(36, titleHeight));

	// How much of the stage lies below the last-move pill.
	let stageElement: HTMLElement | undefined = $state();
	let pill: HTMLElement | undefined = $state();
	let windowHeight = $state(0);
	const room = () =>
		stageElement && pill
			? stageElement.getBoundingClientRect().bottom - pill.getBoundingClientRect().bottom
			: Infinity;
	$effect(() => {
		void [table.version, windowHeight];
		probe.height = panelHeight;
		probe.spare = Math.round(room() - panelHeight);
	});

	// Played cards fly above the whole page onto the discard pile, one after another. The pile keeps
	// its previous top card until the last one lands, and a Round's result waits a moment after
	// that, so the table finishes the final move before the outcome covers it.
	let flightLayer: HTMLElement | undefined = $state();
	let discard: HTMLElement | undefined = $state();
	let pileTop = $state<Card | null>(null);

	let flights: (() => void)[] = [];
	let run = 0;
	let synced: { roundId: Round['id']; version: number } | null = null;
	function clearFlights() {
		for (const remove of flights) remove();
		flights = [];
	}
	function settle(table: Round) {
		clearFlights();
		pileTop = table.topCard;
	}
	$effect.pre(() => {
		const table = data;
		if (!table) return;
		untrack(() => {
			const previous = synced;
			synced = { roundId: table.id, version: table.version };
			if (previous?.roundId === table.id && previous.version === table.version) return;
			run++;
			const last = table.recentMoves[0];
			const fresh = previous?.roundId === table.id && last && last.version > previous.version;
			const played = !fresh
				? null
				: last.event.kind === 'play'
					? last.event.cards
					: last.event.kind === 'cancel'
						? [last.event.card]
						: null;
			if (!played || still()) return settle(table);
			clearFlights();

			void land(table, last.seatId, played, run);
		});
	});
	async function land(table: Round, seatId: SeatId, cards: readonly Card[], current: number) {
		// After the update, once your played cards have left the hand and recorded where they were.
		await tick();
		const own = seatId === game.viewerSeatId;
		const launched = cards.flatMap((card, index) => {
			const from = own
				? departed.get(cardKey(card))
				: seatElements[seatId]?.getBoundingClientRect();
			departed.delete(cardKey(card));
			if (!from || !discard || !flightLayer) return [];
			const tilt = index === cards.length - 1 ? 0 : index % 2 ? 5 : -5;
			return [fly(flightLayer, card, from, discard, { delay: index * 90, tilt })];
		});
		flights = launched.map((flight) => flight.remove);
		await Promise.all(launched.map((flight) => flight.landed));
		if (current !== run) return;
		// The real top card appears under the last copy before the copies go.
		pileTop = table.topCard;
		await tick();
		clearFlights();
	}
	// When an opponent takes cards, card backs fly from the draw pile to their Seat.
	let seen: { roundId: Round['id']; version: number; counts: Map<SeatId, number> } | null = null;
	$effect(() => {
		const table = data;
		if (!table) return;
		const counts = new Map(table.seats.map((seat) => [seat.seatId, seat.cardCount]));
		untrack(() => {
			if (seen?.roundId === table.id && table.version > seen.version)
				for (const [id, count] of counts) {
					const before = seen.counts.get(id) ?? count;
					if (id !== game.viewerSeatId && count > before)
						deal(drawPile, seatElements[id], Math.min(count - before, 5));
				}
			seen = { roundId: table.id, version: table.version, counts };
		});
	});

	const isTurn = $derived(table.currentSeatId === game.viewerSeatId);
	const line = $derived(statusOf(game, table, { chosen, jackSuit }));
	const statusSeat = $derived(seatOf(game, line.seatId));
	const top = $derived(pileTop ?? table.topCard);
	const needsSuit = $derived(chosen.at(-1)?.rank === 'J');
	const ready = $derived(!!chosen.length && legalBatch(table, chosen));
</script>

<svelte:window bind:innerHeight={windowHeight} />

{#snippet dots(className = '')}
	<span class={cn('flex gap-1', className)} aria-hidden="true" transition:appear
		>{#each [0, 1, 2] as i (i)}<span
				class="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce"
				style:animation-delay="{i * 120}ms"
			></span>{/each}</span
	>
{/snippet}

{#snippet feed(table: Round)}
	<ol class="flex flex-col gap-2 text-sm" aria-label={m.round_recent()}>
		{#each table.recentMoves as item, index (item.version)}
			{@const seat = seatOf(game, item.seatId)}
			<li
				class={cn('flex items-start gap-2', index > 0 && 'text-muted-foreground')}
				animate:flip={{ duration: reflow }}
				in:appear
			>
				<PlayerAvatar username={seat.username} avatar={seat.avatar} size="sm" class="mt-px" />
				<p>
					{describeEvent(game, item)}{#if 'recycles' in item.event && item.event.recycles}
						<span class="text-muted-foreground">{m.round_event_recycled()}</span>{/if}
				</p>
			</li>
		{/each}
	</ol>
{/snippet}

{#snippet statusLine(detail: number)}
	<div class="flex items-center gap-3" style:min-height="{36 + 8 * detail}px">
		<PlayerAvatar username={statusSeat.username} avatar={statusSeat.avatar} />
		<!-- Old and new lines share a grid cell, so a change swaps in place. -->
		<!-- The second row keeps room for a detail line, so one coming or going doesn't resize. -->
		<div class="min-w-0 flex-1" role="status">
			<div class="grid" bind:offsetHeight={titleHeight}>
				{#key line.title}
					<p
						class={cn(
							'col-start-1 row-start-1 flex items-center gap-2 font-semibold',
							line.tone === 'alert' && 'text-destructive'
						)}
						in:swap
						out:swap
					>
						<span class="min-w-0 wrap-anywhere">{line.title}</span
						>{#if line.tone === 'wait'}{@render dots('pt-1')}{/if}
					</p>
				{/key}
			</div>
			<div class="overflow-hidden" style:height="{detail * detailHeight}px" style:opacity={detail}>
				<div class="grid min-h-5" bind:offsetHeight={detailHeight}>
					{#if line.detail}
						{#key line.detail}<p
								class="col-start-1 row-start-1 text-sm text-muted-foreground"
								in:swap
								out:swap
							>
								{line.detail}
							</p>{/key}
					{/if}
				</div>
			</div>
		</div>
	</div>
{/snippet}

{#snippet actionRow()}
	<div class="grid">
		{#if isTurn}
			<div class="col-start-1 row-start-1 flex flex-col gap-2" transition:appear>
				{#if table.effect?.targetSeatId === game.viewerSeatId && !table.mustCover}
					{@const count = table.effect.drawCount}
					<div class="flex flex-wrap gap-2">
						<Button
							class="min-h-12 flex-1 text-base short:min-h-11"
							onclick={() => onmove({ kind: 'accept' })}
							disabled={frozen}
							>{count
								? m.round_effect_accept({ cards: m.round_cards_taken({ count }) })
								: m.round_effect_accept_miss()}</Button
						>
						{#each table.cancelWith as ace (cardKey(ace))}<Button
								variant="outline"
								class="min-h-12 flex-1 text-base short:min-h-11"
								onclick={() => onmove({ kind: 'cancel', card: ace })}
								disabled={frozen}>{m.round_cancel_with({ card: cardLabel(ace) })}</Button
							>{/each}
					</div>
				{:else}
					{#if needsSuit}<div transition:appear>
							<SuitPicker
								bind:value={() => jackSuit, (suit) => select(table, chosen, suit)}
								label={m.round_pick_suit()}
								disabled={frozen}
							/>
						</div>{/if}
					{#if !table.playable.length && !chosen.length && table.canDraw}
						<!-- Drawing is the only move, so it takes the main slot. -->
						<Button
							class="min-h-12 text-base short:min-h-11"
							onclick={() => onmove({ kind: 'draw' })}
							disabled={frozen}>{m.round_draw()}</Button
						>
					{:else}<div class="flex gap-2">
							<Button
								class="min-h-12 flex-[2] text-base short:min-h-11"
								disabled={frozen || !ready || (needsSuit && !jackSuit)}
								onclick={() =>
									onmove({
										kind: 'play',
										cards: chosen,
										suit: needsSuit ? (jackSuit ?? undefined) : undefined
									})}>{m.round_play()}</Button
							>
							<!-- Clear and Draw trade places in one cell; Draw is never legal mid-selection. -->
							{#if chosen.length || table.canDraw}<div class="grid flex-1">
									{#if chosen.length}<div class="col-start-1 row-start-1 grid" transition:appear>
											<Button
												variant="ghost"
												class="min-h-12 short:min-h-11"
												onclick={() => select(table, [], null)}>{m.round_clear_selection()}</Button
											>
										</div>
									{:else}<div class="col-start-1 row-start-1 grid" transition:appear>
											<Button
												variant="outline"
												class="min-h-12 text-base short:min-h-11"
												onclick={() => onmove({ kind: 'draw' })}
												disabled={frozen}>{m.round_draw()}</Button
											>
										</div>{/if}
								</div>{/if}
						</div>{/if}
				{/if}
			</div>
		{:else}
			<div class="col-start-1 row-start-1 grid" transition:appear>
				<Button class="min-h-12 text-base short:min-h-11" disabled
					>{table.hand.length ? m.round_wait_turn() : m.round_out_wait()}</Button
				>
			</div>
		{/if}
	</div>
{/snippet}

<div class="flex h-svh flex-col bg-background">
	{@render bar()}
	<!-- Opponents across the top, with the turn and the Host marked. -->
	<ul
		class="flex justify-center gap-4 px-3 pt-2 sm:gap-10 short:pt-1"
		aria-label={m.lobby_players()}
	>
		{#each opponents as seat (seat.id)}
			{@const held = table.seats.find((item) => item.seatId === seat.id)}
			{@const turn = table.currentSeatId === seat.id && !table.result}
			<li
				bind:this={seatElements[seat.id]}
				class={cn(
					'flex w-20 flex-col items-center gap-1 transition-opacity duration-200',
					!held && 'opacity-40'
				)}
				aria-current={turn ? 'true' : undefined}
				animate:flip={{ duration: reflow }}
			>
				<div class="relative">
					<div
						class={cn(
							'rounded-full p-0.5 ring-[3px] ring-transparent transition-shadow duration-200 motion-reduce:transition-none',
							turn && 'ring-amber-400'
						)}
					>
						<PlayerAvatar
							username={seat.username}
							avatar={seat.avatar}
							class="size-14 short:size-11"
						/>
					</div>
					{#if seat.isHost}<span
							class="absolute -top-1 -right-1 grid size-6 place-items-center rounded-full border bg-background text-amber-500"
							><HugeiconsIcon icon={CrownIcon} size={14} aria-label={m.invite_host()} /></span
						>{/if}
					{#if turn}<span
							class="absolute -right-3 -bottom-1 rounded-full border bg-background px-1.5 py-1 shadow-sm"
							transition:appear><span class="sr-only">{m.round_turn()}</span>{@render dots()}</span
						>{/if}
				</div>
				<p class="max-w-full truncate text-sm font-semibold">{seat.username}</p>
				<!-- One fixed-height line, whether it holds card backs or the Round's points. -->
				<div class="flex h-9 flex-col items-center">
					{#if seat.removedInRound !== null && !held}<p class="text-xs text-muted-foreground">
							{m.round_removed_seat()}
						</p>
					{:else if !held}<p class="text-xs text-muted-foreground">
							{m.round_eliminated_seat()}
						</p>
					{:else}
						<!-- A few backs suggest the hand; the count carries the number. -->
						<div class="flex items-center gap-1.5">
							<div class="flex" aria-hidden="true">
								{#each Array.from({ length: Math.min(held.cardCount, 4) }, (_, i) => i) as i (i)}<div
										transition:appear
									>
										<PlayingCard size="xs" class={i ? '-ml-4' : ''} />
									</div>{/each}
							</div>
							<span class="text-xs text-muted-foreground tabular-nums"
								><span class="sr-only">{cardCount(held.cardCount)}</span>{#key held.cardCount}<span
										aria-hidden="true"
										class="inline-block"
										in:appear>{held.cardCount}</span
									>{/key}</span
							>
						</div>
					{/if}
				</div>
			</li>
		{/each}
	</ul>

	<!-- The bottom panel overlays this stage, so its height never moves the table; the piles sit
			     at a set distance from the top and the room below them is the panel's to grow into. -->
	<div class="relative min-h-0 flex-1" bind:this={stageElement}>
		<!-- The table: the piles, the active suit and the last move. A Round's outcome rises over
			     the piles, which stay in view beneath it. -->
		<div
			class="flex h-full flex-col items-center gap-3 overflow-y-auto px-3 pt-[clamp(0.5rem,4svh,3rem)] short:gap-2 short:pt-1"
			style:padding-bottom="{panelHeight + 8}px"
		>
			<div class="relative flex flex-col items-center gap-3 short:gap-2">
				<div
					class={cn(
						'flex items-center gap-8 transition-opacity duration-200 motion-reduce:transition-none'
					)}
				>
					<div class="flex flex-col items-center gap-1">
						<div class="relative" bind:this={drawPile}>
							{#if table.drawCount}<PlayingCard
									size="md"
									class="absolute top-1 left-1"
								/><PlayingCard size="md" />{:else}<div
									class="aspect-[5/7] w-15 rounded-xl border-2 border-dashed border-muted-foreground/30"
								></div>{/if}
						</div>
						<p class="text-xs text-muted-foreground tabular-nums">
							<span class="sr-only">{m.round_draw_pile({ cards: cardCount(table.drawCount) })}</span
							>{#key table.drawCount}<span aria-hidden="true" class="inline-block" in:appear
									>{cardCount(table.drawCount)}</span
								>{/key}
						</p>
					</div>
					<div class="relative grid place-items-center" bind:this={discard}>
						<!-- Plain white cards beneath suggest the pile. -->
						{#each [-1, 1] as tilt (tilt)}<div
								class="absolute opacity-90"
								style:rotate="{tilt * 7}deg"
								aria-hidden="true"
							>
								<PlayingCard size="xl" class="bg-white bg-none ring-0 dark:bg-stone-200" />
							</div>{/each}
						{#key cardKey(top)}
							<div
								class="relative z-[1] col-start-1 row-start-1"
								role="img"
								aria-label={cardLabel(top)}
								out:sink
							>
								<PlayingCard card={top} size="xl" class="shadow-xl" />
							</div>
						{/key}
					</div>
				</div>
				<div class="grid min-h-7 place-items-center">
					{#if table.activeSuit}
						{@const suit = table.activeSuit}
						{#key suit}
							<p
								class="col-start-1 row-start-1 flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm"
								in:swap
								out:swap
							>
								<span class="sr-only">{m.round_active_suit({ suit: suitName(suit) })}</span><span
									aria-hidden="true"
									class="flex items-center gap-1.5"
									>{suitName(suit)}<SuitIcon {suit} class={cn('size-4', suitTint(suit))} /></span
								>
							</p>
						{/key}
					{/if}
				</div>
			</div>
			<!-- The last move stays after the Round ends, so phones keep their way to the feed. -->
			<div class="grid max-w-full place-items-center" bind:this={pill}>
				{#if table.recentMoves[0]}
					{@const last = table.recentMoves[0]}
					{@const seat = seatOf(game, last.seatId)}
					{@const description = describeEvent(game, last)}
					{#key last.version}
						<button
							type="button"
							class="col-start-1 row-start-1 flex min-h-11 max-w-full items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-left text-sm lg:pointer-events-none"
							onclick={() => (feedOpen = true)}
							aria-label={m.round_recent_show({ move: description })}
							aria-haspopup="dialog"
							in:swap
							out:swap
						>
							<PlayerAvatar username={seat.username} avatar={seat.avatar} size="sm" />
							<span class="line-clamp-2 min-w-0 wrap-anywhere short:line-clamp-1"
								>{description}</span
							>
						</button>
					{/key}
				{/if}
			</div>
		</div>
		<HandSheet
			{table}
			{isTurn}
			{chosen}
			{settings}
			{probe}
			{room}
			{hint}
			selectable={(card) => canSelect(table, card)}
			from={() => drawPile}
			ontoggle={(card) => toggle(table, card)}
			status={statusLine}
			actions={actionRow}
			bind:height={panelHeight}
		/>
	</div>
</div>

<div
	class="pointer-events-none fixed inset-0 z-50"
	aria-hidden="true"
	bind:this={flightLayer}
></div>

<Drawer.Root shouldScaleBackground={false} bind:open={feedOpen}>
	<Drawer.Content>
		<Drawer.Header><Drawer.Title>{m.round_recent()}</Drawer.Title></Drawer.Header>
		<div class="overflow-y-auto px-4 pb-6">{@render feed(table)}</div>
	</Drawer.Content>
</Drawer.Root>
