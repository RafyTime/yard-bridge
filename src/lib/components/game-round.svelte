<script lang="ts">
	import { useConvexClient, useQuery } from 'convex-svelte';
	import type { FunctionReturnType } from 'convex/server';
	import { api } from '../../convex/_generated/api';
	import { cardKey, sameCard, suits } from '../../convex/cards';
	import { cardPoints } from '../../convex/roundScoring';
	import { batchProblem } from '../../convex/roundTurns';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { updates } from '#lib/updates.svelte.js';
	let { game }: { game: FunctionReturnType<typeof api.games.view> } = $props();
	const client = useConvexClient();
	const gameId = $derived(game.id);
	// A finished or abandoned Game still shows its last Round beside the outcome.
	const hasRounds = $derived(game.status !== 'lobby');
	const round = useQuery(api.rounds.view, () => (hasRounds ? { gameId } : 'skip'));
	const viewer = $derived(game.seats.find((seat) => seat.id === game.viewerSeatId));
	// Seats neither Eliminated nor removed; only they decide on abandoning the Game.
	const inPlay = $derived(
		game.seats.filter((seat) => seat.eliminatedInRound === null && seat.removedInRound === null)
	);
	const viewerInPlay = $derived(inPlay.some((seat) => seat.id === game.viewerSeatId));
	const ranking = $derived(
		game.seats
			.flatMap(({ rank, ...seat }) => (rank === null ? [] : [{ ...seat, rank }]))
			.toSorted((a, b) => a.rank - b.rank)
	);
	const suitSymbols = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' };
	const suitNames = $derived({
		clubs: m.round_clubs(),
		diamonds: m.round_diamonds(),
		hearts: m.round_hearts(),
		spades: m.round_spades()
	});
	let pending = $state(false);
	let error = $state(false);
	async function start() {
		if (pending) return;
		pending = true;
		error = false;
		try {
			await updates.holdDuring('unresolved-move', () =>
				client.mutation(api.rounds.start, {
					gameId: game.id,
					expectedGameVersion: game.version
				})
			);
		} catch {
			error = true;
		} finally {
			pending = false;
		}
	}
	type Round = NonNullable<typeof round.data>;
	type Card = Round['hand'][number];
	type Suit = Card['suit'];
	let moving = $state(false);
	let moveError = $state(false);
	// The ordered group being arranged; it belongs to one Round version and clears on any change.
	// Each Round restarts at version 0, so the Round id is part of the key.
	let selection = $state<{ roundId: Round['id'] | null; version: number; cards: Card[] }>({
		roundId: null,
		version: -1,
		cards: []
	});
	const chosen = $derived(
		round.data && selection.roundId === round.data.id && selection.version === round.data.version
			? selection.cards
			: []
	);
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
	// Host interventions and abandonment votes ask for confirmation first, keyed by action.
	type ConfirmKey = 'stop' | 'abandon' | `remove:${string}`;
	// A prompt belongs to the Round it was opened on, so a newly dealt Round closes it.
	let confirming = $state<{ key: ConfirmKey; roundId: Round['id'] } | null>(null);
	const confirmed = $derived(
		confirming && confirming.roundId === round.data?.id ? confirming.key : null
	);
	let intervening = $state(false);
	let interventionError = $state(false);
	async function intervene(action: () => Promise<null>) {
		if (intervening) return;
		intervening = true;
		interventionError = false;
		try {
			await updates.holdDuring('unresolved-move', action);
			confirming = null;
		} catch (failure) {
			console.error('Intervention failed', failure);
			interventionError = true;
		} finally {
			intervening = false;
		}
	}
	function cardLabel(card: Card) {
		return m.round_card({ rank: card.rank, suit: suitNames[card.suit] });
	}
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
		selection = { roundId: table.id, version: table.version, cards };
	}
	function seatNumber(id: string) {
		return game.seats.findIndex((seat) => seat.id === id) + 1;
	}
	type Move = Round['recentMoves'][number];
	// One line per public event; a new event kind fails to compile here until it is described.
	function describeMove({ seatId, event }: Move) {
		const number = seatNumber(seatId);
		switch (event.kind) {
			case 'start':
				return m.round_event_start({ number, card: cardLabel(event.topCard) });
			case 'chooseSuit':
				return m.round_event_choose_suit({ number, suit: suitNames[event.suit] });
			case 'play': {
				const cards = new Intl.ListFormat(getLocale()).format(event.cards.map(cardLabel));
				return event.cards.at(-1)?.rank === 'J'
					? m.round_event_play_jack({ number, cards, suit: suitNames[event.activeSuit] })
					: m.round_event_play({ number, cards });
			}
			case 'draw': {
				const { count } = event;
				if (event.coverWaived) return m.round_event_waive({ number, count });
				return event.passed
					? m.round_event_pass({ number, count })
					: m.round_event_draw({ number, count });
			}
			case 'accept': {
				const { count } = event;
				if (!event.skipped) return m.round_event_accept({ number, count });
				return count ? m.round_event_skip({ number, count }) : m.round_event_miss({ number });
			}
			case 'cancel':
				return m.round_event_cancel({ number, card: cardLabel(event.card) });
			case 'vote':
				return event.continue
					? m.round_event_vote_continue({ number })
					: m.round_event_vote_end({ number });
			case 'stop':
				return m.round_event_stop({ number });
			case 'remove':
				return event.removedSeatId === seatId
					? m.round_event_leave({ number })
					: m.round_event_remove({ number, removed: seatNumber(event.removedSeatId) });
			case 'abandon':
				return m.round_event_abandon({ number });
			default:
				return event satisfies never;
		}
	}
</script>

{#snippet suitPicker(table: Round, command: 'play' | 'chooseSuit', ready: boolean)}
	<fieldset class="flex flex-col gap-2">
		<legend class="mb-2 font-semibold">{m.round_pick_suit()}</legend>
		<div class="grid grid-cols-2 gap-2">
			{#each suits as suit (suit)}
				<Button
					variant="outline"
					class="min-h-11"
					disabled={moving || !ready}
					onclick={() => move(table, { kind: command, suit })}
					><span aria-hidden="true">{suitSymbols[suit]}</span>{suitNames[suit]}</Button
				>
			{/each}
		</div>
	</fieldset>
{/snippet}

{#snippet confirmable(key: ConfirmKey, label: string, prompt: string, action: () => Promise<null>)}
	{#if confirmed === key}
		<div class="flex flex-col gap-2">
			<p role="status">{prompt}</p>
			<div class="flex gap-2">
				<Button
					variant="destructive"
					class="min-h-11 flex-1"
					disabled={intervening}
					onclick={() => intervene(action)}
					>{intervening ? m.auth_working() : m.intervene_confirm()}</Button
				>
				<Button
					variant="outline"
					class="min-h-11 flex-1"
					onclick={() => {
						confirming = null;
						interventionError = false;
					}}>{m.ui_cancel()}</Button
				>
			</div>
		</div>
	{:else}<Button
			variant="outline"
			class="min-h-11"
			onclick={() => (confirming = round.data ? { key, roundId: round.data.id } : null)}
			>{label}</Button
		>{/if}
{/snippet}

{#if game.status === 'lobby' && game.isHost}
	<Button class="min-h-11" onclick={start} disabled={!game.canStart || pending}
		>{pending ? m.auth_working() : m.round_start()}</Button
	>
	{#if error}<p role="alert">{m.round_start_error()}</p>{/if}
{:else if hasRounds}
	{#if game.status === 'finished'}
		<section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="ranking-heading">
			<h3 id="ranking-heading" class="text-xl font-semibold">{m.game_over_title()}</h3>
			<p role="status">{m.game_over_hint()}</p>
			<!-- A Game that a removal finished left one player in play, who wins by forfeit. -->
			{#if round.data?.recentMoves[0]?.event.kind === 'remove' && ranking[0]}<p>
					{m.game_over_forfeit({ number: seatNumber(ranking[0].id) })}
				</p>{/if}
			<ol class="flex flex-col gap-2">
				{#each ranking as seat (seat.id)}<li class="flex flex-col">
						<span class="font-semibold"
							>{m.game_over_rank({
								rank: seat.rank,
								number: seatNumber(seat.id),
								score: seat.score
							})}{seat.id === game.viewerSeatId ? ` · ${m.invite_you()}` : ''}</span
						>
						{#if seat.eliminatedInRound !== null}<span class="text-sm text-muted-foreground"
								>{m.game_over_eliminated({ round: seat.eliminatedInRound })}</span
							>{/if}
					</li>{/each}
			</ol>
			{#each game.seats as seat (seat.id)}{#if seat.removedInRound !== null}<p
						class="text-sm text-muted-foreground"
					>
						{m.game_over_removed({ number: seatNumber(seat.id), round: seat.removedInRound })}
					</p>{/if}{/each}
		</section>
	{:else if game.status === 'abandoned'}
		<section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="abandoned-heading">
			<h3 id="abandoned-heading" class="text-xl font-semibold">{m.game_abandoned_title()}</h3>
			<p role="status">{m.game_abandoned_hint()}</p>
		</section>
	{:else if viewer && viewer.removedInRound !== null}<p role="status">{m.round_removed()}</p>
	{:else if viewer && viewer.eliminatedInRound !== null}<p role="status">
			{m.round_eliminated()}
		</p>{/if}
	<section class="flex flex-col gap-5" aria-labelledby="round-heading">
		{#if round.error}<p role="alert">{m.round_load_error()}</p>
		{:else if round.data}
			{@const table = round.data}
			{@const isTurn = table.currentSeatId === game.viewerSeatId}
			{@const ready =
				!!chosen[0] &&
				table.playable.some((card) => sameCard(card, chosen[0])) &&
				legalBatch(table, chosen)}
			<h3 id="round-heading" class="text-xl font-semibold">
				{m.round_title({ number: table.number })}
			</h3>
			{@const plays = table.seats.some((seat) => seat.seatId === game.viewerSeatId)}
			<p>{m.round_starter({ number: seatNumber(table.starterSeatId) })}</p>
			<div class="flex items-center justify-center gap-6 rounded-xl border bg-muted p-6">
				<div class="flex flex-col items-center gap-2">
					<p>{m.round_draw_pile()}</p>
					<p class="text-2xl font-semibold">{table.drawCount}</p>
				</div>
				<div class="flex flex-col items-center gap-2">
					<p>{m.round_top_card()}</p>
					<div
						role="img"
						class="flex h-20 w-14 flex-col items-center justify-center rounded-lg border bg-card text-2xl font-semibold text-card-foreground"
						aria-label={cardLabel(table.topCard)}
					>
						{table.topCard.rank}<span aria-hidden="true">{suitSymbols[table.topCard.suit]}</span>
					</div>
				</div>
			</div>
			{#if table.result}
				<section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="result-heading">
					<h4 id="result-heading" class="font-semibold">{m.round_result()}</h4>
					<p role="status">{m.round_result_hint()}</p>
					{#if table.result.ending.kind === 'bridge'}<p>
							{m.round_result_bridge({ number: seatNumber(table.result.ending.seatId) })}
						</p>
					{:else if table.result.ending.kind === 'emptyHand'}<p>
							{m.round_result_empty({ number: seatNumber(table.result.ending.seatId) })}
						</p>
					{:else if table.result.ending.kind === 'stopped'}<p>{m.round_result_stopped()}</p>
					{:else}<p>
							{m.round_result_exhausted()}
						</p>{/if}
					{#if table.result.multiplier > 1}<p class="text-sm">
							{m.round_result_multiplier({ multiplier: table.result.multiplier })}
						</p>{/if}
					<ul class="flex flex-col gap-3">
						{#each table.result.hands as hand (hand.seatId)}<li class="flex flex-col gap-1">
								<p class="font-semibold">
									{m.round_result_seat({ number: seatNumber(hand.seatId) })}{hand.seatId ===
									game.viewerSeatId
										? ` · ${m.invite_you()}`
										: ''}
								</p>
								{#if hand.cards.length}<ul class="flex flex-wrap gap-2 text-sm">
										{#each hand.cards as card (cardKey(card))}<li
												class="rounded-md border bg-card px-2 py-1"
											>
												{m.round_result_card({
													card: cardLabel(card),
													points: cardPoints(card, game.rules)
												})}
											</li>{/each}
									</ul>
								{:else}<p class="text-sm">{m.round_result_out()}</p>{/if}
								{#if hand.finishBonus}<p class="text-sm">
										{m.round_result_finish_bonus({ points: hand.finishBonus })}
									</p>{/if}
								<p class="text-sm">
									{m.round_result_points({ points: hand.points, score: hand.score })}
								</p>
								{#if hand.outcome === 'reset'}<p class="text-sm font-semibold">
										{m.round_result_reset()}
									</p>
								{:else if hand.outcome === 'crossed'}<p class="text-sm font-semibold">
										{m.round_result_crossed({ cutoff: game.rules.scoreCutoff })}
									</p>{/if}
							</li>{/each}
					</ul>
					<!-- In a finished Game, the final ranking above replaces the next-Round controls. -->
					{#if game.status === 'active'}
						{@const decision = table.decision}
						{#if decision}
							<section class="flex flex-col gap-3" aria-labelledby="decision-heading">
								<h4 id="decision-heading" class="font-semibold">{m.round_decision_title()}</h4>
								<p>{m.round_decision_prompt()}</p>
								<p role="status">
									{m.round_decision_waiting({
										voted: decision.votes.length,
										total: decision.remaining.length
									})}
								</p>
								{#if decision.votes.includes(game.viewerSeatId)}<p>{m.round_decision_voted()}</p>
								{:else if decision.remaining.includes(game.viewerSeatId)}
									<Button
										class="min-h-11"
										onclick={() => move(table, { kind: 'vote', continue: true })}
										disabled={moving}
										>{moving ? m.auth_working() : m.round_decision_continue()}</Button
									>
									<Button
										variant="outline"
										class="min-h-11"
										onclick={() => move(table, { kind: 'vote', continue: false })}
										disabled={moving}>{m.round_decision_end()}</Button
									>
								{:else}<p>{m.round_decision_others()}</p>{/if}
							</section>
						{:else if game.isHost}
							<Button
								class="min-h-11"
								onclick={() => move(table, { kind: 'next' })}
								disabled={moving}>{moving ? m.auth_working() : m.round_next()}</Button
							>
						{:else}<p>{m.round_next_waiting()}</p>{/if}
					{/if}
					{#if moveError}<p role="alert">{m.round_move_error()}</p>{/if}
				</section>
			{:else}
				<p>{m.round_current({ number: seatNumber(table.currentSeatId) })}</p>
				{#if table.activeSuit}<p>
						{m.round_active_suit({ suit: suitNames[table.activeSuit] })}
					</p>{/if}
				{#if table.opening.kind === 'choose-suit'}
					{#if isTurn}{@render suitPicker(table, 'chooseSuit', true)}
					{:else}<p>{m.round_choose_suit()}</p>{/if}
				{:else if table.mustPlayDrawn && !isTurn}<p>
						{m.round_drawn_waiting({ number: seatNumber(table.currentSeatId) })}
					</p>
				{:else if table.mustCover && !isTurn}<p>
						{m.round_cover_waiting({ number: seatNumber(table.currentSeatId) })}
					</p>
				{:else if table.effect && !isTurn}
					{@const effect = {
						number: seatNumber(table.effect.targetSeatId),
						count: table.effect.drawCount
					}}
					{#if !effect.count}<p>{m.round_skip_effect(effect)}</p>
					{:else if table.effect.skip}<p>{m.round_effect_skip(effect)}</p>
					{:else}<p>{m.round_effect_play(effect)}</p>{/if}
				{:else if !table.openingEffects}<p class="text-muted-foreground">
						{m.round_effects_off()}
					</p>{/if}
				{#if table.drawnCard}<p role="status">
						{m.round_play_drawn({ card: cardLabel(table.drawnCard) })}
					</p>
				{:else if isTurn && table.mustCover && table.activeSuit}<p role="status">
						{m.round_cover_prompt({ suit: suitNames[table.activeSuit] })}
					</p>
				{:else if isTurn && table.effect}
					{@const count = table.effect.drawCount}
					<p role="status">
						{!count
							? m.round_effect_incoming_miss()
							: table.effect.skip
								? m.round_effect_incoming_skip({ count })
								: m.round_effect_incoming_play({ count })}
					</p>
					<Button class="min-h-11" onclick={() => move(table, { kind: 'accept' })} disabled={moving}
						>{moving
							? m.auth_working()
							: count
								? m.round_effect_accept({ count })
								: m.round_effect_accept_miss()}</Button
					>
					{#each table.cancelWith as ace (cardKey(ace))}<Button
							variant="outline"
							class="min-h-11"
							onclick={() => move(table, { kind: 'cancel', card: ace })}
							disabled={moving}>{m.round_cancel_with({ card: cardLabel(ace) })}</Button
						>{/each}
				{:else if table.playable.length || table.canDraw}<p role="status">{m.round_your_turn()}</p>
				{:else if isTurn && table.opening.kind !== 'choose-suit'}<p role="status">
						{m.round_waiting_opening()}
					</p>{/if}
				{#if table.canDraw}<Button
						class="min-h-11"
						onclick={() => move(table, { kind: 'draw' })}
						disabled={moving}>{moving ? m.auth_working() : m.round_draw()}</Button
					>{/if}
				{#if moveError}<p role="alert">{m.round_move_error()}</p>{/if}
			{/if}
			<ul class="flex flex-col gap-2" aria-label={m.round_counts()}>
				{#each table.seats as seat (seat.seatId)}<li>
						{m.round_count({
							number: seatNumber(seat.seatId),
							count: seat.cardCount
						})}{seat.seatId === game.viewerSeatId ? ` · ${m.invite_you()}` : ''}
					</li>{/each}
			</ul>
			<section class="flex flex-col gap-2" aria-labelledby="recent-heading">
				<h4 id="recent-heading" class="font-semibold">{m.round_recent()}</h4>
				<ol class="flex flex-col gap-1 text-sm" aria-labelledby="recent-heading">
					{#each table.recentMoves as move (move.version)}<li>
							{describeMove(move)}
							{#if 'recycles' in move.event && move.event.recycles}
								<span class="text-muted-foreground">{m.round_event_recycled()}</span>
							{/if}
						</li>{/each}
				</ol>
			</section>
			{#if game.status === 'active' && (game.isHost || viewerInPlay)}
				{@const votes = game.abandonVotes}
				<section
					class="flex flex-col gap-3 rounded-xl border p-4"
					aria-labelledby="interventions-heading"
				>
					<h4 id="interventions-heading" class="font-semibold">{m.intervene_title()}</h4>
					{#if game.isHost}
						{#if !table.result}{@render confirmable(
								'stop',
								m.intervene_stop(),
								m.intervene_stop_prompt(),
								() =>
									client.mutation(api.interventions.stopRound, {
										roundId: table.id,
										expectedVersion: table.version
									})
							)}{/if}
						<!-- Who is still in play waits on an open continue vote, so removal waits too. -->
						{#each table.decision ? [] : inPlay as seat (seat.id)}
							{@const number = seatNumber(seat.id)}
							{@const own = seat.id === game.viewerSeatId}
							{@render confirmable(
								`remove:${seat.id}`,
								own ? m.intervene_leave() : m.intervene_remove({ number }),
								[
									own ? m.intervene_leave_prompt() : m.intervene_remove_prompt({ number }),
									// Between Rounds, the last Round is already scored and stays as it is.
									table.result ? '' : m.intervene_stops_round(),
									inPlay.length === 2 ? m.intervene_forfeit_warning() : ''
								]
									.filter(Boolean)
									.join(' '),
								() => client.mutation(api.interventions.removeSeat, { gameId, seatId: seat.id })
							)}
						{/each}
					{/if}
					{#if viewerInPlay}
						{#if votes.length}<p role="status">
								{m.intervene_abandon_votes({ voted: votes.length, total: inPlay.length })}
							</p>{/if}
						{#if votes.includes(game.viewerSeatId)}<p>{m.intervene_abandon_voted()}</p>
						{:else}{@render confirmable(
								'abandon',
								votes.length ? m.intervene_abandon_agree() : m.intervene_abandon(),
								m.intervene_abandon_prompt(),
								() => client.mutation(api.interventions.abandon, { gameId, abandon: true })
							)}{/if}
						{#if votes.length}<Button
								variant="ghost"
								class="min-h-11"
								disabled={intervening}
								onclick={() =>
									intervene(() =>
										client.mutation(api.interventions.abandon, { gameId, abandon: false })
									)}>{m.intervene_abandon_refuse()}</Button
							>{/if}
					{/if}
					{#if interventionError}<p role="alert">{m.intervene_error()}</p>{/if}
				</section>
			{/if}
			{#if !table.result && plays}
				<h4 class="font-semibold">{m.round_hand()}</h4>
				<ul class="flex flex-wrap gap-2" aria-label={m.round_hand()}>
					{#each table.hand as card (cardKey(card))}
						{@const selected = chosen.some((item) => sameCard(item, card))}
						{@const selectable = selected || canSelect(table, card)}
						<li>
							<button
								type="button"
								class="flex h-20 w-14 flex-col items-center justify-center rounded-lg border bg-card text-xl font-semibold text-card-foreground transition-transform enabled:-translate-y-1 enabled:border-primary enabled:shadow-md disabled:opacity-100 aria-pressed:-translate-y-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground motion-reduce:transition-none"
								aria-label={selectable
									? m.round_select_card({ card: cardLabel(card) })
									: cardLabel(card)}
								aria-pressed={selectable ? selected : undefined}
								disabled={!selectable || moving}
								onclick={() => toggle(table, card)}
							>
								{card.rank}<span aria-hidden="true">{suitSymbols[card.suit]}</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if chosen.length}
					<section
						class="flex flex-col gap-3 rounded-xl border p-4"
						aria-labelledby="selection-heading"
					>
						<h4 id="selection-heading" class="font-semibold">{m.round_selection()}</h4>
						<ol class="flex flex-wrap gap-2" aria-labelledby="selection-heading">
							{#each chosen as card (cardKey(card))}<li class="rounded-md border bg-card px-2 py-1">
									{cardLabel(card)}
								</li>{/each}
						</ol>
						<p class="text-sm text-muted-foreground">{m.round_selection_hint()}</p>
						{#if chosen.at(-1)?.rank === 'J'}{@render suitPicker(table, 'play', ready)}
						{:else}<Button
								class="min-h-11"
								onclick={() => move(table, { kind: 'play' })}
								disabled={moving || !ready}
								>{moving ? m.auth_working() : m.round_play_selected()}</Button
							>{/if}
						<Button
							variant="ghost"
							class="min-h-11"
							onclick={() => (selection = { roundId: null, version: -1, cards: [] })}
							>{m.round_clear_selection()}</Button
						>
					</section>
				{/if}
				<p class="text-sm text-muted-foreground">{m.round_private_hint()}</p>
			{/if}
		{:else}<p role="status">{m.round_loading()}</p>{/if}
	</section>
{/if}
