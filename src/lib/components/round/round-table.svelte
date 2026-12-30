<script lang="ts">
	// The Round table (#60, approved in #48): opponents across the top, the piles in the middle, and
	// a bottom panel with the status line, the hand and the moves, in thumb reach on phones (#58).
	// Desktop adds a players column on the left and a recent-moves column on the right. Every change
	// animates the same way (see `round/motion.ts`), and the Round end stays on the table.
	import { tick, untrack, type ComponentProps } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
	import { page } from '$app/state';
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import {
		ArrowLeft01Icon,
		BookOpen01Icon,
		CrownIcon,
		MoreHorizontalIcon,
		SmartPhone01Icon
	} from '@hugeicons/core-free-icons';
	import AccountMenu from '#lib/components/account-menu.svelte';
	import ConnectionStatus from '#lib/components/connection-status.svelte';
	import GameRules from '#lib/components/game-rules.svelte';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import { tableColumns } from '#lib/media.js';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { updates } from '#lib/updates.svelte.js';
	import { useOffline } from '#lib/offline.svelte.js';
	import { api } from '../../../convex/_generated/api';
	import { cardKey, sameCard, type Card, type Suit } from '../../../convex/cards';
	import { batchProblem } from '../../../convex/roundTurns';
	import {
		cardCount,
		cardLabel,
		describeEvent,
		seatOf,
		signedPoints,
		statusOf,
		suitName,
		winnerOf,
		type Game,
		type Round,
		type SeatId,
		type Status
	} from '../../round/copy';
	import { appear, deal, departed, fly, reflow, sink, still, swap } from '../../round/motion';
	import HandPanel from './hand-panel.svelte';
	import PlayingCard from './playing-card.svelte';
	import ResultSheetPrototype from './result-sheet-prototype.svelte';
	import RoundBreakdown from './round-breakdown.svelte';
	import RoundHand from './round-hand.svelte';
	import SuitIcon, { suitTint } from './suit-icon.svelte';
	import SuitPicker from './suit-picker.svelte';
	import TableControls from './table-controls.svelte';
	import VotePanelPrototype, { type VoteMock } from './vote-panel-prototype.svelte';

	let {
		game,
		account,
		mock
	}: {
		game: Game;
		account: ComponentProps<typeof AccountMenu>;
		/** PROTOTYPE (#110): a mock Round and the vote panel to show on it. */
		mock?: VoteMock;
	} = $props();
	const client = useConvexClient();
	// A derived id, so a Game update with the same id keeps the subscription.
	const gameId = $derived(game.id);
	const round = useQuery(api.rounds.view, () => (mock ? 'skip' : { gameId }));
	const offline = useOffline();
	const data = $derived(
		mock
			? mock.table
			: offline.readOnly
				? (offline.savedGame(gameId)?.round ?? undefined)
				: round.data
	);
	const opponents = $derived(game.seats.filter((seat) => seat.id !== game.viewerSeatId));

	// The ordered group being arranged and the Jack's suit; both belong to one Round version and
	// clear on any change. Each Round restarts at version 0, so the Round id is part of the key.
	let selection = $state<{
		roundId: Round['id'] | null;
		version: number;
		cards: Card[];
		suit: Suit | null;
	}>({ roundId: null, version: -1, cards: [], suit: null });
	const current = $derived(
		data && selection.roundId === data.id && selection.version === data.version ? selection : null
	);
	const chosen = $derived(current?.cards ?? []);
	const jackSuit = $derived(current?.suit ?? null);
	function select(table: Round, cards: Card[], suit: Suit | null) {
		selection = { roundId: table.id, version: table.version, cards, suit };
	}

	let moving = $state(false);
	let moveError = $state(false);
	const frozen = $derived(moving || (offline.readOnly && !mock));
	type Command =
		| { kind: 'play'; suit?: Suit }
		| { kind: 'chooseSuit'; suit: Suit }
		| { kind: 'draw' }
		| { kind: 'accept' }
		| { kind: 'cancel'; card: Card }
		| { kind: 'vote'; continue: boolean }
		| { kind: 'next' };
	// Turn commands carry the viewed version, so a move chosen from an outdated table is rejected.
	// Moves are never queued offline. One the connection interrupted is settled by the server's
	// table on reconnect, so its outcome there isn't reported as a failure.
	async function move(table: Round, command: Command) {
		if (frozen) return;
		if (mock) {
			if (command.kind === 'vote') mock.onvote(command.continue);
			if (command.kind === 'next' || command.kind === 'play') mock.onnext();
			return;
		}
		moving = true;
		moveError = false;
		const interrupted = offline.watchInterruption();
		const turn = { roundId: table.id, expectedVersion: table.version };
		try {
			await updates.holdDuring('unresolved-move', async () => {
				// A move the connection interrupted while it waited for the lock is dropped, even if the
				// connection is back: the table it was chosen on may be gone.
				if (interrupted() || !offline.canSend()) return;
				switch (command.kind) {
					case 'play':
						await client.mutation(api.rounds.play, { ...turn, cards: chosen, suit: command.suit });
						break;
					case 'chooseSuit':
						await client.mutation(api.rounds.chooseSuit, { ...turn, suit: command.suit });
						break;
					case 'accept':
						await client.mutation(api.rounds.accept, turn);
						break;
					case 'draw':
						await client.mutation(api.rounds.draw, turn);
						break;
					case 'cancel':
						await client.mutation(api.rounds.cancel, { ...turn, card: command.card });
						break;
					case 'vote':
						await client.mutation(api.rounds.vote, { ...turn, continue: command.continue });
						break;
					case 'next':
						await client.mutation(api.rounds.next, turn);
						break;
				}
			});
		} catch (failure) {
			// Server reasons are English-only, so players see a localized generic message.
			if (interrupted()) {
				console.warn(`Round ${command.kind} was interrupted`, failure);
				return;
			}
			console.error(`Round ${command.kind} failed`, failure);
			moveError = true;
		} finally {
			moving = false;
		}
	}

	// A Round in play here keeps every tab on this build; commands hold their own block until their
	// outcome, even if the table closes first. An active Game's Round counts as in play while it
	// loads, so opening the table leaves no gap.
	const live = $derived(game.status === 'active' && (data === undefined || data.result === null));
	$effect(() => {
		if (live) return updates.hold('live-round');
	});

	function legalBatch(table: Round, batch: readonly Card[]) {
		const { topCard: top, activeSuit, mustCover, drawnCard } = table;
		return !batchProblem({ top, activeSuit, mustCover, drawnCard }, batch, game.rules);
	}
	// A batch starts with a playable card and continues with cards that may follow it.
	// Under a Pending effect the only choice is an Ace that cancels it (#107).
	function canSelect(table: Round, card: Card) {
		if (table.cancelWith.length) return table.cancelWith.some((ace) => sameCard(ace, card));
		if (!chosen.length) return table.playable.some((item) => sameCard(item, card));
		return legalBatch(table, [...chosen, card]);
	}
	function toggle(table: Round, card: Card) {
		const picked = chosen.some((item) => sameCard(item, card));
		// One Ace cancels, so choosing another swaps them.
		if (table.cancelWith.length) return select(table, picked ? [] : [card], null);
		const cards = picked ? chosen.filter((item) => !sameCard(item, card)) : [...chosen, card];
		// A Jack's suit belongs to the Jack on top; another top card starts the choice over.
		const keep = cards.at(-1)?.rank === 'J' && chosen.at(-1)?.rank === 'J';
		select(table, cards, keep ? jackSuit : null);
	}

	let drawPile: HTMLElement | undefined = $state();
	const seatElements: Partial<Record<SeatId, HTMLElement>> = $state({});
	// The panel's height pads the table so it scrolls clear of it. A sheet keeps the room it needs
	// when expanded, so a scrolled table holds still as the sheet moves.
	let panelHeight = $state(0);
	let panelReserve = $state(0);
	// PROTOTYPE (#110): the sheet repeats the scores beside each Seat, so those show only below it.
	let resultPosition = $state(1);
	const adrift = [
		{ suit: 'hearts', left: 7, delay: 0 },
		{ suit: 'spades', left: 88, delay: -3 },
		{ suit: 'clubs', left: 20, delay: -7 },
		{ suit: 'diamonds', left: 76, delay: -9 },
		{ suit: 'spades', left: 12, delay: -12 },
		{ suit: 'hearts', left: 93, delay: -13 }
	] as const;
	// The action row on your turn and on others'. Each keeps its own binding, since a row that comes
	// back before it has faded out isn't bound again.
	let ownMoves: HTMLElement | undefined = $state();
	let otherMoves: HTMLElement | undefined = $state();
	// How tall the panel can get before it covers the last-move pill, wherever the table is scrolled.
	let tableArea: HTMLElement | undefined = $state();
	let lastMoveArea: HTMLElement | undefined = $state();
	let lastMove: HTMLElement | undefined = $state();
	function roomBelowLastMove() {
		if (!tableArea || !lastMoveArea || !lastMove) return Infinity;
		// The pill alone, since the area also holds a taller one that is still fading out.
		const top = lastMoveArea.getBoundingClientRect().top + tableArea.scrollTop;
		return tableArea.getBoundingClientRect().bottom - top - lastMove.offsetHeight;
	}
	// Played cards fly above the whole page onto the discard pile, one after another. The pile keeps
	// its previous top card until the last one lands, and a Round's result waits a moment after
	// that, so the table finishes the final move before the outcome covers it.
	let flightLayer: HTMLElement | undefined = $state();
	let discard: HTMLElement | undefined = $state();
	let pileTop = $state<Card | null>(null);
	let holdingResult = $state(false);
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
		holdingResult = false;
	}
	// Before render, so a fresh result is held back from its very first frame.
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
			holdingResult = table.result !== null;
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
		if (!table.result) return;
		await new Promise((resolve) => setTimeout(resolve, 600));
		if (current === run) holdingResult = false;
	}
	// While the result waits, the status line names the final move instead of the outcome.
	const status = $derived.by((): Status | undefined => {
		const table = data;
		if (!table) return undefined;
		const last = table.recentMoves[0];
		if (holdingResult && last)
			return { seatId: last.seatId, title: describeEvent(game, last), tone: 'done' };
		return statusOf(game, table, { chosen, jackSuit });
	});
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

	let panel = $state<'feed' | 'rules' | 'menu' | 'breakdown' | null>(null);
	$effect(() => {
		if (game.status !== 'active' && panel === 'menu') panel = null;
	});
	const ranking = $derived(
		game.seats
			.flatMap(({ rank, ...seat }) => (rank === null ? [] : [{ ...seat, rank }]))
			.toSorted((a, b) => a.rank - b.rank)
	);
</script>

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

{#snippet sheet(id: NonNullable<typeof panel>, title: string, body: import('svelte').Snippet)}
	<Drawer.Root
		shouldScaleBackground={false}
		bind:open={() => panel === id, (open) => (panel = open ? id : null)}
	>
		<Drawer.Content>
			<Drawer.Header><Drawer.Title>{title}</Drawer.Title></Drawer.Header>
			<div class="overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
				{@render body()}
			</div>
		</Drawer.Content>
	</Drawer.Root>
{/snippet}

<div class="flex h-svh bg-background lg:grid lg:grid-cols-[17rem_1fr_20rem]">
	<aside class="hidden flex-col gap-6 overflow-y-auto border-r p-4 lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">{m.lobby_players()}</h2>
			<ul class="flex flex-col gap-3">
				{#each game.seats as seat (seat.id)}
					{@const held = data?.seats.find((item) => item.seatId === seat.id)}
					<li class={cn('flex items-center gap-2', !held && 'opacity-50')}>
						<PlayerAvatar username={seat.username} avatar={seat.avatar} />
						<p class="min-w-0 flex-1 text-sm">
							<span class="font-semibold break-words">{seat.username}</span>{seat.isHost
								? ` · ${m.invite_host()}`
								: ''}{seat.id === game.viewerSeatId ? ` · ${m.invite_you()}` : ''}<br /><span
								class="text-muted-foreground"
								>{seat.removedInRound !== null
									? m.round_removed_seat()
									: seat.eliminatedInRound !== null
										? m.round_eliminated_seat()
										: [held && cardCount(held.cardCount), `${seat.score}`]
												.filter(Boolean)
												.join(' · ')}</span
							>
						</p>
					</li>
				{/each}
			</ul>
		</section>
		{#if data}<TableControls {game} table={data} readOnly={offline.readOnly} />{/if}
	</aside>

	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		<header class="relative flex items-center gap-1 px-2 pt-2">
			<!-- PROTOTYPE (#110): the bar lies over the header, which keeps its real height beneath. -->
			{#if mock}<div class="absolute inset-x-0 top-0 z-20 px-2 pt-2">{@render mock.bar()}</div>{/if}
			<Button
				variant="ghost"
				class="size-11 shrink-0"
				href={page.url.pathname}
				aria-label={m.games_back()}
				><HugeiconsIcon icon={ArrowLeft01Icon} aria-hidden="true" /></Button
			>
			<div class="min-w-0 flex-1 px-1">
				<h1 class="truncate leading-tight font-semibold">{game.name}</h1>
				{#if data}<p class="text-xs text-muted-foreground">
						{m.round_subtitle({ number: data.number, cutoff: game.rules.scoreCutoff })}
					</p>{/if}
			</div>
			<Button
				variant="ghost"
				class="size-11 shrink-0 lg:hidden"
				aria-label={m.rules_title()}
				onclick={() => (panel = 'rules')}
				><HugeiconsIcon icon={BookOpen01Icon} aria-hidden="true" /></Button
			>
			{#if game.status === 'active'}<Button
					variant="ghost"
					class="size-11 shrink-0 lg:hidden"
					aria-label={m.round_menu()}
					onclick={() => (panel = 'menu')}
					><HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" /></Button
				>{/if}
			<AccountMenu {...account} />
		</header>

		<div class="flex justify-center px-3"><ConnectionStatus /></div>
		{#if round.error && !offline.readOnly}<p role="alert" class="p-4">{m.round_load_error()}</p>
		{:else if !data}<p role="status" class="p-4">{m.round_loading()}</p>
		{:else}
			{@const table = data}
			<!-- The result shows once the final move has landed (see `land`). -->
			{@const result = holdingResult ? null : table.result}
			{@const winner = result && winnerOf(result)}
			{@const inSheet = mock?.panel === 'sheet' && !!result && game.status !== 'abandoned'}
			{@const isTurn = table.currentSeatId === game.viewerSeatId && !table.result}
			{@const plays = table.seats.some((seat) => seat.seatId === game.viewerSeatId)}
			{@const line = status ?? statusOf(game, table, { chosen, jackSuit })}
			{@const handShown = plays && !result && (game.status === 'active' || holdingResult)}
			{@const top = pileTop ?? table.topCard}
			{@const ready =
				!!chosen[0] &&
				table.playable.some((card) => sameCard(card, chosen[0])) &&
				legalBatch(table, chosen)}
			{@const needsSuit = chosen.at(-1)?.rank === 'J'}

			<ul
				class="flex justify-center gap-4 px-3 pt-2 sm:gap-10 short:pt-1"
				aria-label={m.lobby_players()}
			>
				{#each opponents as seat (seat.id)}
					{@const held = table.seats.find((item) => item.seatId === seat.id)}
					{@const turn = table.currentSeatId === seat.id && !table.result}
					{@const scored = result?.hands.find((hand) => hand.seatId === seat.id)}
					<li
						bind:this={seatElements[seat.id]}
						class={cn(
							'flex min-w-20 flex-col items-center gap-1 transition-opacity duration-200',
							!held && 'opacity-40'
						)}
						aria-current={turn ? 'true' : undefined}
						animate:flip={{ duration: reflow }}
					>
						<div class="relative">
							<div
								class={cn(
									'rounded-full p-0.5 ring-[3px] ring-transparent transition-shadow duration-200 motion-reduce:transition-none',
									turn && 'ring-amber-400',
									winner === seat.id && 'ring-emerald-500'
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
									transition:appear
									><span class="sr-only">{m.round_turn()}</span>{@render dots()}</span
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
							{:else if scored}
								<p
									class={cn(
										'text-xs tabular-nums transition-opacity duration-200',
										inSheet && resultPosition >= 0.5 && 'opacity-0'
									)}
									in:appear
								>
									<span class="sr-only"
										>{m.round_result_points({ points: scored.points, score: scored.score })}</span
									><span aria-hidden="true"
										><span class="font-semibold">{signedPoints(scored.points)}</span>
										<span class="text-muted-foreground">→ {scored.score}</span></span
									>
								</p>
							{:else}
								<div class="flex items-center gap-1.5">
									<div class="flex" aria-hidden="true">
										{#each Array.from({ length: Math.min(held.cardCount, 4) }, (_, i) => i) as i (i)}<div
												transition:appear
											>
												<PlayingCard size="xs" class={i ? '-ml-4' : ''} />
											</div>{/each}
									</div>
									<span class="text-xs text-muted-foreground tabular-nums"
										><span class="sr-only">{cardCount(held.cardCount)}</span
										>{#key held.cardCount}<span aria-hidden="true" class="inline-block" in:appear
												>{held.cardCount}</span
											>{/key}</span
									>
								</div>
							{/if}
						</div>
					</li>
				{/each}
			</ul>

			<!-- PROTOTYPE (#110): the lights go down on a finished table, more as the sheet comes up. The
			     table stays in reach beneath, and the top fades out so no edge shows at the status bar. -->
			{#if inSheet && mock && mock.look !== 'off'}
				<div
					class="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
					aria-hidden="true"
					in:fade={{ duration: still() ? 0 : 600 }}
					out:fade={{ duration: still() ? 0 : 200 }}
				>
					<div
						class="absolute inset-0 bg-linear-to-b from-transparent via-black/30 via-45% to-black/50 dark:via-black/60 dark:to-black/80"
						style:opacity={0.45 + 0.275 * Math.min(2, resultPosition)}
					></div>
					{#if mock.look === 'suits'}{#each adrift as { suit, left, delay } (left)}<span
								class={cn('adrift absolute bottom-1/3', suitTint(suit))}
								style:left="{left}%"
								style:animation-delay="{delay}s"><SuitIcon {suit} class="size-5" /></span
							>{/each}{/if}
				</div>
			{/if}

			<!-- The bottom panel overlays this stage, so its height never moves the table; the piles sit
			     at a set distance from the top and the room below them is the panel's to grow into. -->
			<div class="relative min-h-0 flex-1">
				<div
					class="flex h-full flex-col items-center gap-3 overflow-y-auto px-3 pt-[clamp(0.5rem,4svh,3rem)] short:gap-2 max-lg:short:pt-0 lg:short:pt-1"
					bind:this={tableArea}
					style:padding-bottom="{Math.max(panelHeight, panelReserve) + 8}px"
				>
					<div class="relative flex flex-col items-center gap-3 short:gap-2">
						<div
							class={cn(
								'flex items-center gap-8 transition-opacity duration-200 motion-reduce:transition-none',
								result && !inSheet && 'opacity-50',
								inSheet && mock?.look !== 'off' && 'saturate-50'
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
									<span class="sr-only"
										>{m.round_draw_pile({ cards: cardCount(table.drawCount) })}</span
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
										<span class="sr-only">{m.round_active_suit({ suit: suitName(suit) })}</span
										><span aria-hidden="true" class="flex items-center gap-1.5"
											>{suitName(suit)}<SuitIcon
												{suit}
												class={cn('size-4', suitTint(suit))}
											/></span
										>
									</p>
								{/key}
							{/if}
						</div>
						{#if result && !inSheet}
							{@const winnerSeat = winner && seatOf(game, winner)}
							<div class="absolute -inset-x-6 -bottom-2 z-10 flex justify-center" transition:appear>
								<div
									data-winner-card
									class="flex w-max max-w-[calc(100vw-2rem)] shrink-0 items-center gap-3 rounded-2xl border bg-background/90 p-3 shadow-xl backdrop-blur-sm"
								>
									{#if winnerSeat}
										<div class="shrink-0 rounded-full p-0.5 ring-[3px] ring-emerald-500">
											<PlayerAvatar
												username={winnerSeat.username}
												avatar={winnerSeat.avatar}
												class="size-11"
											/>
										</div>
									{/if}
									<div class="flex min-w-0 flex-col items-start gap-1">
										{#if winnerSeat}<p class="font-semibold text-balance wrap-anywhere">
												{winnerSeat.id === game.viewerSeatId
													? m.round_wins_you({ number: table.number })
													: m.round_wins({ name: winnerSeat.username, number: table.number })}
											</p>{/if}
										<Button variant="outline" class="min-h-11" onclick={() => (panel = 'breakdown')}
											>{m.round_breakdown()}</Button
										>
									</div>
								</div>
							</div>
						{/if}
					</div>
					<!-- The last move stays after the Round ends, so phones keep their way to the feed. -->
					<div class="grid max-w-full place-items-center" bind:this={lastMoveArea}>
						{#if table.recentMoves[0]}
							{@const last = table.recentMoves[0]}
							{@const seat = seatOf(game, last.seatId)}
							{@const description = describeEvent(game, last)}
							{#key last.version}
								<button
									bind:this={lastMove}
									type="button"
									class="col-start-1 row-start-1 flex min-h-11 max-w-full items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-left text-sm lg:pointer-events-none"
									onclick={() => (panel = 'feed')}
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
					<TableControls {game} {table} banner readOnly={offline.readOnly} />
				</div>

				{#if inSheet && result}
					<ResultSheetPrototype
						{game}
						{table}
						{result}
						{line}
						from={untrack(() => panelHeight)}
						onvote={(choice) => move(table, { kind: 'vote', continue: choice })}
						onnext={() => move(table, { kind: 'next' })}
						onreserve={(height) => {
							panelHeight = height;
							panelReserve = 0;
						}}
						onposition={(position) => (resultPosition = position)}
						look={mock?.look ?? 'off'}
						opens={mock?.opens ?? 'scores'}
					/>
				{:else}<HandPanel
						{table}
						sheet={handShown && !tableColumns.current}
						{isTurn}
						{line}
						seat={seatOf(game, line.seatId)}
						room={roomBelowLastMove}
						moves={() => (isTurn ? ownMoves : otherMoves)}
						bind:height={panelHeight}
						onreserve={(height) => (panelReserve = height)}
					>
						{#snippet waiting()}{@render dots('pt-1')}{/snippet}
						{#snippet children(open)}
							{#if game.status === 'finished' && !holdingResult}
								<div class="col-start-1 row-start-1 flex flex-col gap-2" transition:appear>
									<!-- A Game that a removal finished left one player in play, who wins by forfeit. -->
									{#if table.recentMoves[0]?.event.kind === 'remove' && ranking[0]}<p>
											{m.game_over_forfeit({ name: ranking[0].username })}
										</p>{/if}
									<ol class="flex flex-col gap-2" aria-label={m.game_over_title()}>
										{#each ranking as seat (seat.id)}
											<li class="flex items-center gap-3 rounded-xl border p-3">
												<PlayerAvatar username={seat.username} avatar={seat.avatar} />
												<p class="flex flex-1 flex-col">
													<span class="font-semibold"
														>{m.game_over_rank({
															rank: seat.rank,
															name: seat.username,
															score: seat.score
														})}{seat.id === game.viewerSeatId ? ` · ${m.invite_you()}` : ''}</span
													>
													{#if seat.eliminatedInRound !== null}<span
															class="text-sm text-muted-foreground"
															>{m.game_over_eliminated({ round: seat.eliminatedInRound })}</span
														>{/if}
												</p>
											</li>
										{/each}
									</ol>
									{#each game.seats as seat (seat.id)}{#if seat.removedInRound !== null}<p
												class="text-sm text-muted-foreground"
											>
												{m.game_over_removed({ name: seat.username, round: seat.removedInRound })}
											</p>{/if}{/each}
								</div>
							{:else if result && mock && mock.panel !== 'today' && mock.panel !== 'sheet' && table.decision}
								<div class="col-start-1 row-start-1" transition:appear>
									<VotePanelPrototype
										{game}
										{result}
										decision={table.decision}
										panel={mock.panel}
										onvote={(choice) => move(table, { kind: 'vote', continue: choice })}
										onbreakdown={() => (panel = 'breakdown')}
									/>
								</div>
							{:else if result}
								{@const own = result.hands.find((hand) => hand.seatId === game.viewerSeatId)}
								<div
									class="col-start-1 row-start-1 flex flex-col items-center gap-3 text-center"
									transition:appear
								>
									{#if own}<p class="flex flex-col items-center">
											<span class="sr-only"
												>{m.round_result_points({ points: own.points, score: own.score })}</span
											><span aria-hidden="true" class="text-4xl font-bold tabular-nums"
												>{signedPoints(own.points)}</span
											><span aria-hidden="true" class="text-sm text-muted-foreground tabular-nums"
												>{m.round_result_score({ score: own.score })}</span
											>
										</p>{/if}
									{#if game.status === 'active'}
										{@const decision = table.decision}
										{#if decision}
											<div class="flex w-full flex-col items-center gap-2">
												<p class="font-semibold">{m.round_decision_title()}</p>
												<p class="text-sm">{m.round_decision_prompt()}</p>
												<p role="status" class="text-sm">
													{m.round_decision_waiting({
														voted: decision.votes.length,
														total: decision.remaining.length
													})}
												</p>
												{#if decision.votes.includes(game.viewerSeatId)}<p class="text-sm">
														{m.round_decision_voted()}
													</p>
												{:else if decision.remaining.includes(game.viewerSeatId)}
													<div class="flex w-full gap-2">
														<Button
															class="min-h-12 flex-1 text-base short:min-h-11"
															onclick={() => move(table, { kind: 'vote', continue: true })}
															disabled={frozen}
															>{moving ? m.auth_working() : m.round_decision_continue()}</Button
														>
														<Button
															variant="outline"
															class="min-h-12 short:min-h-11"
															onclick={() => move(table, { kind: 'vote', continue: false })}
															disabled={frozen}>{m.round_decision_end()}</Button
														>
													</div>
												{:else}<p class="text-sm">{m.round_decision_others()}</p>{/if}
											</div>
										{:else if game.isHost}
											<Button
												class="min-h-12 w-full text-base short:min-h-11"
												onclick={() => move(table, { kind: 'next' })}
												disabled={frozen}>{moving ? m.auth_working() : m.round_next()}</Button
											>
										{:else}<p class="flex items-center gap-2 text-sm text-muted-foreground">
												{m.round_next_waiting()}{@render dots('pt-1')}
											</p>{/if}
									{/if}
								</div>
							{:else if handShown}
								<div
									class="col-start-1 row-start-1 flex flex-col gap-3 max-lg:short:gap-2"
									transition:appear
								>
									<RoundHand
										hand={table.hand}
										{chosen}
										drawn={table.drawnCard}
										{isTurn}
										disabled={frozen}
										selectable={(card) => canSelect(table, card)}
										from={() => drawPile}
										{open}
										reveal={table.drawnCard ? [table.drawnCard] : table.cancelWith}
										ontoggle={(card) => toggle(table, card)}
									/>
									<!-- The action row keeps its place between turns, so the panel holds its height. -->
									<div class="grid">
										{#if isTurn}
											<div
												bind:this={ownMoves}
												class="col-start-1 row-start-1 flex flex-col gap-2 self-start"
												transition:appear
											>
												{#if table.opening.kind === 'choose-suit'}
													<SuitPicker
														bind:value={() => jackSuit, (suit) => select(table, [], suit)}
														label={m.round_pick_suit()}
														disabled={frozen}
													/>
													<Button
														class="min-h-12 text-base short:min-h-11"
														disabled={frozen || !jackSuit}
														onclick={() =>
															jackSuit && move(table, { kind: 'chooseSuit', suit: jackSuit })}
														>{moving ? m.auth_working() : m.round_confirm_suit()}</Button
													>
												{:else if table.effect?.targetSeatId === game.viewerSeatId && !table.mustCover}
													{@const count = table.effect.drawCount}
													{@const ace = chosen[0]}
													<!-- Accepting until you choose an Ace in your hand, then cancelling with it (#107). -->
													<div class="flex gap-2">
														{#if ace}
															<Button
																class="min-h-12 min-w-0 flex-1 gap-1 px-2 text-base short:min-h-11"
																aria-label={m.round_cancel_with({ card: cardLabel(ace) })}
																onclick={() => move(table, { kind: 'cancel', card: ace })}
																disabled={frozen}
																>{#if moving}{m.auth_working()}{:else}{m.round_cancel_with({
																		card: ace.rank
																	})}<SuitIcon suit={ace.suit} class="size-4" />{/if}</Button
															>
															<Button
																variant="ghost"
																class="min-h-12 px-3 text-base short:min-h-11"
																onclick={() => select(table, [], null)}
																>{m.round_cancel_back()}</Button
															>
														{:else}<Button
																class="min-h-12 flex-1 text-base short:min-h-11"
																onclick={() => move(table, { kind: 'accept' })}
																disabled={frozen}
																>{moving
																	? m.auth_working()
																	: count
																		? m.round_effect_accept({
																				cards: m.round_cards_taken({ count })
																			})
																		: m.round_effect_accept_miss()}</Button
															>{/if}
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
															onclick={() => move(table, { kind: 'draw' })}
															disabled={frozen}>{moving ? m.auth_working() : m.round_draw()}</Button
														>
													{:else}<div class="flex gap-2">
															<Button
																class="min-h-12 flex-[2] text-base short:min-h-11"
																disabled={frozen || !ready || (needsSuit && !jackSuit)}
																onclick={() =>
																	move(table, {
																		kind: 'play',
																		suit: needsSuit ? (jackSuit ?? undefined) : undefined
																	})}>{moving ? m.auth_working() : m.round_play()}</Button
															>
															<!-- Clear and Draw trade places in one cell; Draw is never legal mid-selection. -->
															{#if chosen.length || table.canDraw}<div class="grid flex-1">
																	{#if chosen.length}<div
																			class="col-start-1 row-start-1 grid"
																			transition:appear
																		>
																			<Button
																				variant="ghost"
																				class="min-h-12 short:min-h-11"
																				onclick={() => select(table, [], null)}
																				>{m.round_clear_selection()}</Button
																			>
																		</div>
																	{:else}<div
																			class="col-start-1 row-start-1 grid"
																			transition:appear
																		>
																			<Button
																				variant="outline"
																				class="min-h-12 text-base short:min-h-11"
																				onclick={() => move(table, { kind: 'draw' })}
																				disabled={frozen}>{m.round_draw()}</Button
																			>
																		</div>{/if}
																</div>{/if}
														</div>{/if}
												{/if}
											</div>
										{:else}
											<div
												bind:this={otherMoves}
												class="col-start-1 row-start-1 grid"
												transition:appear
											>
												<Button class="min-h-12 text-base short:min-h-11" disabled
													>{holdingResult
														? m.round_play()
														: table.hand.length
															? m.round_wait_turn()
															: m.round_out_wait()}</Button
												>
											</div>
										{/if}
									</div>
								</div>
							{/if}
						{/snippet}
						{#snippet footer()}
							{#if moveError}<p role="alert" class="text-sm text-destructive" transition:appear>
									{m.round_move_error()}
								</p>{/if}
						{/snippet}
					</HandPanel>{/if}
			</div>
		{/if}
	</div>

	<aside class="hidden flex-col gap-6 overflow-y-auto border-l p-4 lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">{m.round_recent()}</h2>
			{#if data}{@render feed(data)}{/if}
		</section>
		<Collapsible.Root>
			<Collapsible.Trigger
				class="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 font-semibold hover:bg-muted"
				><HugeiconsIcon
					icon={BookOpen01Icon}
					size={18}
					aria-hidden="true"
				/>{m.rules_title()}</Collapsible.Trigger
			>
			<Collapsible.Content class="pt-3"><GameRules {game} /></Collapsible.Content>
		</Collapsible.Root>
	</aside>
</div>

<!-- Played cards fly in this layer, above every panel (see `land`). -->
<div
	class="pointer-events-none fixed inset-0 z-50"
	aria-hidden="true"
	bind:this={flightLayer}
></div>

<!-- Phones held sideways get a prompt instead of a cramped table; the web can't lock rotation. -->
<div
	class="fixed inset-0 z-[60] hidden flex-col items-center justify-center gap-3 bg-background p-6 text-center [@media(orientation:landscape)_and_(max-height:500px)]:flex"
>
	<HugeiconsIcon icon={SmartPhone01Icon} size={40} class="rotate-90 motion-safe:animate-pulse" />
	<p class="font-semibold">{m.round_rotate()}</p>
	<p class="text-sm text-muted-foreground">{m.round_rotate_hint()}</p>
</div>

{#if data}
	{@const table = data}
	{#snippet feedBody()}{@render feed(table)}{/snippet}
	{#snippet rulesBody()}<GameRules {game} />{/snippet}
	{#snippet menuBody()}<TableControls {game} {table} readOnly={offline.readOnly} />{/snippet}
	{#snippet breakdownBody()}{#if table.result}<RoundBreakdown
				{game}
				result={table.result}
			/>{/if}{/snippet}
	{@render sheet('feed', m.round_recent(), feedBody)}
	{@render sheet('rules', m.rules_title(), rulesBody)}
	{@render sheet('menu', m.round_menu(), menuBody)}
	{@render sheet('breakdown', m.round_breakdown_title({ number: table.number }), breakdownBody)}
{/if}

<style>
	/* PROTOTYPE (#110) */
	.adrift {
		opacity: 0;
		animation: adrift 16s linear infinite;
	}
	@keyframes adrift {
		20%,
		60% {
			opacity: 0.35;
		}
		100% {
			opacity: 0;
			transform: translateY(-60svh) rotate(50deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.adrift {
			animation: none;
		}
	}
</style>
