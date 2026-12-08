<script lang="ts">
	// The Round table (#60, approved in #48): opponents across the top, the piles in the middle, and
	// a bottom panel with the status line, the hand and the moves, in thumb reach on phones (#58).
	// Desktop adds a players column on the left and a recent-moves column on the right. Every change
	// animates the same way (see `round/motion.ts`), and the Round end stays on the table.
	import { untrack, type ComponentProps } from 'svelte';
	import { flip } from 'svelte/animate';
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
	import GameRules from '#lib/components/game-rules.svelte';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { updates } from '#lib/updates.svelte.js';
	import { api } from '../../../convex/_generated/api';
	import { cardKey, sameCard, type Card, type Suit } from '../../../convex/cards';
	import { batchProblem } from '../../../convex/roundTurns';
	import {
		cardCount,
		cardLabel,
		describeMove,
		statusOf,
		suitName,
		type Game,
		type Round,
		type Status
	} from '../../round/copy';
	import { appear, arrive, deal, reflow, receive } from '../../round/motion';
	import PlayingCard, { isRed, suitPath } from './playing-card.svelte';
	import RoundBreakdown from './round-breakdown.svelte';
	import RoundHand from './round-hand.svelte';
	import SuitPicker from './suit-picker.svelte';
	import TableControls from './table-controls.svelte';

	let { game, account }: { game: Game; account: ComponentProps<typeof AccountMenu> } = $props();
	const client = useConvexClient();
	// A derived id, so a Game update with the same id keeps the subscription.
	const gameId = $derived(game.id);
	const round = useQuery(api.rounds.view, () => ({ gameId }));
	type SeatId = Game['seats'][number]['id'];
	const seatOf = (id: SeatId) => game.seats.find((seat) => seat.id === id);
	const nameOf = (id: SeatId) => seatOf(id)?.username ?? '';
	const viewer = $derived(seatOf(game.viewerSeatId));
	const opponents = $derived(game.seats.filter((seat) => seat.id !== game.viewerSeatId));
	const suitNames = $derived({
		clubs: suitName('clubs'),
		diamonds: suitName('diamonds'),
		hearts: suitName('hearts'),
		spades: suitName('spades')
	});
	const signed = (points: number) => (points > 0 ? `+${points}` : String(points));

	// The ordered group being arranged and the Jack's suit; both belong to one Round version and
	// clear on any change. Each Round restarts at version 0, so the Round id is part of the key.
	let selection = $state<{
		roundId: Round['id'] | null;
		version: number;
		cards: Card[];
		suit: Suit | null;
	}>({ roundId: null, version: -1, cards: [], suit: null });
	const current = $derived(
		round.data && selection.roundId === round.data.id && selection.version === round.data.version
			? selection
			: null
	);
	const chosen = $derived(current?.cards ?? []);
	const jackSuit = $derived(current?.suit ?? null);
	function select(table: Round, cards: Card[], suit: Suit | null) {
		selection = { roundId: table.id, version: table.version, cards, suit };
	}

	let moving = $state(false);
	let moveError = $state(false);
	type Command =
		| { kind: 'play'; suit?: Suit }
		| { kind: 'chooseSuit'; suit: Suit }
		| { kind: 'draw' }
		| { kind: 'accept' }
		| { kind: 'cancel'; card: Card }
		| { kind: 'vote'; continue: boolean }
		| { kind: 'next' };
	// Turn commands carry the viewed version, so a move chosen from an outdated table is rejected.
	async function move(table: Round, command: Command) {
		if (moving) return;
		moving = true;
		moveError = false;
		const turn = { roundId: table.id, expectedVersion: table.version };
		try {
			await updates.holdDuring('unresolved-move', async () => {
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
			console.error(`Round ${command.kind} failed`, failure);
			moveError = true;
		} finally {
			moving = false;
		}
	}

	// A Round in play here keeps every tab on this build; commands hold their own block until their
	// outcome, even if the table closes first. An active Game's Round counts as in play while it
	// loads, so opening the table leaves no gap.
	const live = $derived(
		game.status === 'active' && (round.data === undefined || round.data.result === null)
	);
	$effect(() => {
		if (live) return updates.hold('live-round');
	});

	// The server's batch check, so the hand offers only cards the Rules configuration lets follow.
	function legalBatch(table: Round, batch: readonly Card[]) {
		const { topCard: top, activeSuit, mustCover, drawnCard } = table;
		return !batchProblem({ top, activeSuit, mustCover, drawnCard }, batch, game.rules);
	}
	// A batch starts with a playable card and continues with cards that may follow it.
	function canSelect(table: Round, card: Card) {
		if (!chosen.length) return table.playable.some((item) => sameCard(item, card));
		return legalBatch(table, [...chosen, card]);
	}
	function toggle(table: Round, card: Card) {
		const cards = chosen.some((item) => sameCard(item, card))
			? chosen.filter((item) => !sameCard(item, card))
			: [...chosen, card];
		// A Jack's suit belongs to the Jack on top; another top card starts the choice over.
		const keep = cards.at(-1)?.rank === 'J' && chosen.at(-1)?.rank === 'J';
		select(table, cards, keep ? jackSuit : null);
	}

	// Where cards fly from and to.
	let drawPile: HTMLElement | undefined = $state();
	const seatElements: Record<string, HTMLElement | undefined> = $state({});
	// The top card arrives from whoever played it: your own crossfades from the hand, an
	// opponent's flies in from their Seat.
	function toPile(node: Element, key: string) {
		const last = round.data?.recentMoves[0];
		if (!last || (last.event.kind !== 'play' && last.event.kind !== 'cancel')) return appear(node);
		if (last.seatId === game.viewerSeatId) return receive(node, { key });
		return arrive(node, { from: () => seatElements[last.seatId] });
	}
	// When an opponent takes cards, card backs fly from the draw pile to their Seat.
	let seen: { roundId: string; version: number; counts: Map<string, number> } | null = null;
	$effect(() => {
		const table = round.data;
		if (!table) return;
		const counts = new Map(table.seats.map((seat) => [seat.seatId as string, seat.cardCount]));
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
	// A Game that ends has no controls left, so its menu closes.
	$effect(() => {
		if (game.status !== 'active' && panel === 'menu') panel = null;
	});
	const winnerOf = (table: Round) => {
		const ending = table.result?.ending;
		return ending && (ending.kind === 'bridge' || ending.kind === 'emptyHand')
			? ending.seatId
			: null;
	};
	const ranking = $derived(
		game.seats
			.flatMap(({ rank, ...seat }) => (rank === null ? [] : [{ ...seat, rank }]))
			.toSorted((a, b) => a.rank - b.rank)
	);

	function statusFor(table: Round): Status {
		const own = (title: string, detail?: string): Status => ({
			seatId: game.viewerSeatId,
			title,
			detail,
			tone: 'done'
		});
		if (game.status === 'finished') return own(m.game_over_title(), m.game_over_hint());
		if (game.status === 'abandoned') return own(m.game_abandoned_title(), m.game_abandoned_hint());
		const { result } = table;
		if (result) {
			const over = m.round_over({ number: table.number });
			switch (result.ending.kind) {
				case 'bridge':
				case 'emptyHand': {
					const name = nameOf(result.ending.seatId);
					return {
						...own(
							result.ending.kind === 'bridge'
								? m.round_result_bridge({ name })
								: m.round_result_empty({ name }),
							over
						),
						seatId: result.ending.seatId
					};
				}
				case 'stopped':
					return own(m.round_result_stopped_title(), m.round_result_stopped());
				case 'exhausted':
					return own(m.round_result_exhausted_title(), m.round_result_exhausted());
			}
		}
		const status = statusOf(table, { viewerSeatId: game.viewerSeatId, nameOf, chosen, jackSuit });
		// A player out of the Game still follows the table.
		if (viewer?.removedInRound != null) return { ...status, detail: m.round_removed() };
		if (viewer?.eliminatedInRound != null) return { ...status, detail: m.round_eliminated() };
		return status;
	}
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
			{@const seat = seatOf(item.seatId)}
			<li
				class={cn('flex items-start gap-2', index > 0 && 'text-muted-foreground')}
				animate:flip={{ duration: reflow }}
				in:appear
			>
				{#if seat}<PlayerAvatar
						username={seat.username}
						avatar={seat.avatar}
						size="sm"
						class="mt-px"
					/>{/if}
				<p>
					{describeMove(item, nameOf)}{#if 'recycles' in item.event && item.event.recycles}
						<span class="text-muted-foreground">{m.round_event_recycled()}</span>{/if}
				</p>
			</li>
		{/each}
	</ol>
{/snippet}

{#snippet suitIcon(suit: Suit, className: string)}
	<svg viewBox="0 0 24 24" class={className} aria-hidden="true"
		><path
			d={suitPath(suit)}
			fill="currentColor"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linejoin="round"
		/></svg
	>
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
	<!-- Desktop: the players and the Host controls. -->
	<aside class="hidden flex-col gap-6 overflow-y-auto border-r p-4 lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">{m.lobby_players()}</h2>
			<ul class="flex flex-col gap-3">
				{#each game.seats as seat (seat.id)}
					{@const held = round.data?.seats.find((item) => item.seatId === seat.id)}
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
		{#if round.data}<TableControls {game} table={round.data} />{/if}
	</aside>

	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
		<header class="flex items-center gap-1 px-2 pt-2">
			<Button
				variant="ghost"
				class="size-11 shrink-0"
				href={page.url.pathname}
				aria-label={m.games_back()}
				><HugeiconsIcon icon={ArrowLeft01Icon} aria-hidden="true" /></Button
			>
			<div class="min-w-0 flex-1 px-1">
				<h1 class="truncate leading-tight font-semibold">{game.name}</h1>
				{#if round.data}<p class="text-xs text-muted-foreground">
						{m.round_subtitle({ number: round.data.number, cutoff: game.rules.scoreCutoff })}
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

		{#if round.error}<p role="alert" class="p-4">{m.round_load_error()}</p>
		{:else if !round.data}<p role="status" class="p-4">{m.round_loading()}</p>
		{:else}
			{@const table = round.data}
			{@const result = table.result}
			{@const winner = winnerOf(table)}
			{@const isTurn = table.currentSeatId === game.viewerSeatId && !result}
			{@const plays = table.seats.some((seat) => seat.seatId === game.viewerSeatId)}
			{@const status = statusFor(table)}
			{@const statusSeat = seatOf(status.seatId)}
			{@const ready =
				!!chosen[0] &&
				table.playable.some((card) => sameCard(card, chosen[0])) &&
				legalBatch(table, chosen)}
			{@const needsSuit = chosen.at(-1)?.rank === 'J'}

			<!-- Opponents across the top, with the turn and the Host marked. -->
			<ul class="flex justify-center gap-4 px-3 pt-2 sm:gap-10" aria-label={m.lobby_players()}>
				{#each opponents as seat (seat.id)}
					{@const held = table.seats.find((item) => item.seatId === seat.id)}
					{@const turn = table.currentSeatId === seat.id && !result}
					{@const scored = result?.hands.find((hand) => hand.seatId === seat.id)}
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
									turn && 'ring-amber-400',
									winner === seat.id && 'ring-emerald-500'
								)}
							>
								<PlayerAvatar username={seat.username} avatar={seat.avatar} class="size-14" />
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
						{#if seat.removedInRound !== null && !held}<p class="text-xs text-muted-foreground">
								{m.round_removed_seat()}
							</p>
						{:else if !held}<p class="text-xs text-muted-foreground">
								{m.round_eliminated_seat()}
							</p>
						{:else if scored}
							<p class="text-xs tabular-nums" in:appear>
								<span class="sr-only"
									>{m.round_result_points({ points: scored.points, score: scored.score })}</span
								><span aria-hidden="true"
									><span class="font-semibold">{signed(scored.points)}</span>
									<span class="text-muted-foreground">→ {scored.score}</span></span
								>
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
									><span class="sr-only">{cardCount(held.cardCount)}</span
									>{#key held.cardCount}<span aria-hidden="true" class="inline-block" in:appear
											>{held.cardCount}</span
										>{/key}</span
								>
							</div>
						{/if}
					</li>
				{/each}
			</ul>

			<!-- The table: the piles, the active suit and the last move, or the Round's outcome. -->
			<div
				class="flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-3 overflow-y-auto px-3 py-2"
			>
				{#if result}
					{@const winnerSeat = winner && seatOf(winner)}
					<div class="flex flex-col items-center gap-2 text-center" in:appear>
						{#if winnerSeat}
							<div class="rounded-full p-1 ring-[3px] ring-emerald-500">
								<PlayerAvatar
									username={winnerSeat.username}
									avatar={winnerSeat.avatar}
									class="size-16"
								/>
							</div>
							<p class="text-lg font-semibold">
								{m.round_wins({ name: winnerSeat.username, number: table.number })}
							</p>
						{/if}
						<Button variant="outline" class="min-h-11" onclick={() => (panel = 'breakdown')}
							>{m.round_breakdown()}</Button
						>
					</div>
				{:else}
					<div class="flex items-center gap-8">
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
						<div class="relative grid place-items-center">
							{#each [-1, 1] as tilt (tilt)}<div
									class="absolute opacity-90"
									style:rotate="{tilt * 7}deg"
									aria-hidden="true"
								>
									<PlayingCard size="xl" class="bg-white ring-0 dark:bg-stone-200" />
								</div>{/each}
							{#key cardKey(table.topCard)}
								<div
									class="relative"
									role="img"
									aria-label={cardLabel(table.topCard)}
									in:toPile={cardKey(table.topCard)}
								>
									<PlayingCard card={table.topCard} size="xl" class="shadow-xl" />
								</div>
							{/key}
						</div>
					</div>
					{#if table.activeSuit}
						{#key table.activeSuit}
							<p
								class="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm"
								in:appear
							>
								<span class="sr-only"
									>{m.round_active_suit({ suit: suitNames[table.activeSuit] })}</span
								><span aria-hidden="true" class="flex items-center gap-1.5"
									>{suitNames[table.activeSuit]}{@render suitIcon(
										table.activeSuit,
										cn('size-4', isRed(table.activeSuit) ? 'text-[#e5534b]' : 'text-foreground')
									)}</span
								>
							</p>
						{/key}
					{/if}
					{#if table.recentMoves[0]}
						{@const last = table.recentMoves[0]}
						{@const seat = seatOf(last.seatId)}
						{#key last.version}
							<button
								type="button"
								class="flex min-h-11 max-w-full items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-left text-sm lg:pointer-events-none"
								onclick={() => (panel = 'feed')}
								aria-label={m.round_recent_show({ move: describeMove(last, nameOf) })}
								aria-haspopup="dialog"
								in:appear
							>
								{#if seat}<PlayerAvatar
										username={seat.username}
										avatar={seat.avatar}
										size="sm"
									/>{/if}
								<span class="line-clamp-2">{describeMove(last, nameOf)}</span>
							</button>
						{/key}
					{/if}
				{/if}
				<TableControls {game} {table} banner />
			</div>

			<!-- The bottom panel: status, hand and moves within thumb reach (#58). -->
			<section
				class="relative z-10 mx-auto flex max-h-[75svh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-3xl border-t bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] lg:mb-4 lg:rounded-3xl lg:border"
				aria-label={m.round_hand()}
			>
				<div class="flex min-h-11 items-center gap-3">
					{#if statusSeat}<PlayerAvatar
							username={statusSeat.username}
							avatar={statusSeat.avatar}
						/>{/if}
					<div class="min-w-0 flex-1" role="status">
						{#key status.title}
							<p
								class={cn(
									'flex items-center gap-2 font-semibold',
									status.tone === 'alert' && 'text-destructive'
								)}
								in:appear
							>
								{status.title}{#if status.tone === 'wait'}{@render dots('pt-1')}{/if}
							</p>
						{/key}
						{#if status.detail}
							{#key status.detail}<p class="text-sm text-muted-foreground" in:appear>
									{status.detail}
								</p>{/key}
						{/if}
					</div>
				</div>

				{#if game.status === 'finished'}
					<div class="flex flex-col gap-2" in:appear>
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
										{#if seat.eliminatedInRound !== null}<span class="text-sm text-muted-foreground"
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
				{:else if result}
					{@const own = result.hands.find((hand) => hand.seatId === game.viewerSeatId)}
					<div class="flex flex-col gap-3" in:appear>
						{#if own}<p class="text-sm">
								{m.round_result_points({ points: own.points, score: own.score })}
							</p>{/if}
						{#if game.status === 'active'}
							{@const decision = table.decision}
							{#if decision}
								<div class="flex flex-col gap-2">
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
										<div class="flex gap-2">
											<Button
												class="min-h-12 flex-1 text-base"
												onclick={() => move(table, { kind: 'vote', continue: true })}
												disabled={moving}
												>{moving ? m.auth_working() : m.round_decision_continue()}</Button
											>
											<Button
												variant="outline"
												class="min-h-12"
												onclick={() => move(table, { kind: 'vote', continue: false })}
												disabled={moving}>{m.round_decision_end()}</Button
											>
										</div>
									{:else}<p class="text-sm">{m.round_decision_others()}</p>{/if}
								</div>
							{:else if game.isHost}
								<Button
									class="min-h-12 text-base"
									onclick={() => move(table, { kind: 'next' })}
									disabled={moving}>{moving ? m.auth_working() : m.round_next()}</Button
								>
							{:else}<p class="text-sm">{m.round_next_waiting()}</p>{/if}
						{/if}
					</div>
				{:else if plays && game.status === 'active'}
					<RoundHand
						hand={table.hand}
						{chosen}
						drawn={table.drawnCard}
						{isTurn}
						disabled={moving}
						selectable={(card) => canSelect(table, card)}
						label={cardLabel}
						from={() => drawPile}
						ontoggle={(card) => toggle(table, card)}
					/>
					{#if isTurn}
						<div class="flex flex-col gap-2" in:appear>
							{#if table.opening.kind === 'choose-suit'}
								<SuitPicker
									bind:value={() => jackSuit, (suit) => select(table, [], suit)}
									label={m.round_pick_suit()}
									names={suitNames}
									disabled={moving}
								/>
								<Button
									class="min-h-12 text-base"
									disabled={moving || !jackSuit}
									onclick={() => jackSuit && move(table, { kind: 'chooseSuit', suit: jackSuit })}
									>{moving ? m.auth_working() : m.round_confirm_suit()}</Button
								>
							{:else if table.effect?.targetSeatId === game.viewerSeatId && !table.mustCover}
								{@const count = table.effect.drawCount}
								<div class="flex flex-wrap gap-2">
									<Button
										class="min-h-12 flex-1 text-base"
										onclick={() => move(table, { kind: 'accept' })}
										disabled={moving}
										>{moving
											? m.auth_working()
											: count
												? m.round_effect_accept({ cards: m.round_cards_taken({ count }) })
												: m.round_effect_accept_miss()}</Button
									>
									{#each table.cancelWith as ace (cardKey(ace))}<Button
											variant="outline"
											class="min-h-12 flex-1 text-base"
											onclick={() => move(table, { kind: 'cancel', card: ace })}
											disabled={moving}>{m.round_cancel_with({ card: cardLabel(ace) })}</Button
										>{/each}
								</div>
							{:else}
								{#if needsSuit}<div transition:appear>
										<SuitPicker
											bind:value={() => jackSuit, (suit) => select(table, chosen, suit)}
											label={m.round_pick_suit()}
											names={suitNames}
											disabled={moving}
										/>
									</div>{/if}
								<div class="flex gap-2">
									<Button
										class="min-h-12 flex-[2] text-base"
										disabled={moving || !ready || (needsSuit && !jackSuit)}
										onclick={() =>
											move(table, {
												kind: 'play',
												suit: needsSuit ? (jackSuit ?? undefined) : undefined
											})}>{moving ? m.auth_working() : m.round_play()}</Button
									>
									{#if chosen.length}<Button
											variant="ghost"
											class="min-h-12 flex-1"
											onclick={() => select(table, [], null)}>{m.round_clear_selection()}</Button
										>
									{:else if table.canDraw}<Button
											variant="outline"
											class="min-h-12 flex-1 text-base"
											onclick={() => move(table, { kind: 'draw' })}
											disabled={moving}>{m.round_draw()}</Button
										>{/if}
								</div>
							{/if}
						</div>
					{/if}
				{/if}
				{#if moveError}<p role="alert" class="text-sm text-destructive" transition:appear>
						{m.round_move_error()}
					</p>{/if}
			</section>
		{/if}
	</div>

	<!-- Desktop: recent moves and the folded rules. -->
	<aside class="hidden flex-col gap-6 overflow-y-auto border-l p-4 lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">{m.round_recent()}</h2>
			{#if round.data}{@render feed(round.data)}{/if}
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

<!-- Phones held sideways get a prompt instead of a cramped table; the web can't lock rotation. -->
<div
	class="fixed inset-0 z-[60] hidden flex-col items-center justify-center gap-3 bg-background p-6 text-center [@media(orientation:landscape)_and_(max-height:500px)]:flex"
>
	<HugeiconsIcon icon={SmartPhone01Icon} size={40} class="rotate-90 motion-safe:animate-pulse" />
	<p class="font-semibold">{m.round_rotate()}</p>
	<p class="text-sm text-muted-foreground">{m.round_rotate_hint()}</p>
</div>

{#if round.data}
	{@const table = round.data}
	{#snippet feedBody()}{@render feed(table)}{/snippet}
	{#snippet rulesBody()}<GameRules {game} />{/snippet}
	{#snippet menuBody()}<TableControls {game} {table} />{/snippet}
	{#snippet breakdownBody()}{#if table.result}<RoundBreakdown
				{game}
				result={table.result}
			/>{/if}{/snippet}
	{@render sheet('feed', m.round_recent(), feedBody)}
	{@render sheet('rules', m.rules_title(), rulesBody)}
	{@render sheet('menu', m.round_menu(), menuBody)}
	{@render sheet('breakdown', m.round_breakdown_title({ number: table.number }), breakdownBody)}
{/if}
