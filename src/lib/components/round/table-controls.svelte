<script lang="ts">
	// Host interventions and abandonment votes. Each action asks for confirmation inline first.
	import { useConvexClient } from 'convex-svelte';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { updates } from '#lib/updates.svelte.js';
	import { useOffline } from '#lib/offline.svelte.js';
	import { api } from '../../../convex/_generated/api';
	import type { Game, Round, SeatId } from '../../round/copy';
	import { appear } from '../../round/motion';

	let {
		game,
		table,
		banner = false,
		readOnly = false
	}: {
		game: Game;
		table: Round;
		/** Just the open abandonment vote, as a banner on the table. */
		banner?: boolean;
		/** Shows a saved table: every action waits for a fresh authorized sync. */
		readOnly?: boolean;
	} = $props();
	const client = useConvexClient();
	const offline = useOffline();
	// Seats neither Eliminated nor removed; only they decide on abandoning the Game.
	const inPlay = $derived(
		game.seats.filter((seat) => seat.eliminatedInRound === null && seat.removedInRound === null)
	);
	const viewerInPlay = $derived(inPlay.some((seat) => seat.id === game.viewerSeatId));
	const votes = $derived(game.abandonVotes);

	type ConfirmKey = 'stop' | 'abandon' | `remove:${SeatId}`;
	// A prompt belongs to the Round it was opened on, so a newly dealt Round closes it.
	let confirming = $state<{ key: ConfirmKey; roundId: Round['id'] } | null>(null);
	const confirmed = $derived(confirming?.roundId === table.id ? confirming.key : null);
	let intervening = $state(false);
	const frozen = $derived(intervening || readOnly);
	let failed = $state(false);
	async function intervene(action: () => Promise<null>) {
		if (frozen) return;
		intervening = true;
		failed = false;
		const interrupted = offline.watchInterruption();
		try {
			// As with moves, an action the connection interrupted while waiting for the lock is dropped.
			await updates.holdDuring('unresolved-move', async () => {
				if (!interrupted() && offline.canSend()) await action();
			});
			confirming = null;
		} catch (failure) {
			// As with moves, the server's table settles an intervention the connection interrupted.
			if (interrupted()) {
				console.warn('Intervention was interrupted', failure);
				return;
			}
			console.error('Intervention failed', failure);
			failed = true;
		} finally {
			intervening = false;
		}
	}
</script>

{#snippet confirmable(
	key: ConfirmKey,
	label: string,
	prompt: string,
	action: () => Promise<null>,
	seat?: Game['seats'][number]
)}
	{#if confirmed === key}
		<div
			class="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3"
			in:appear
		>
			<p role="status" class="text-sm">{prompt}</p>
			<div class="flex gap-2">
				<Button
					variant="destructive"
					class="min-h-11 flex-1"
					disabled={frozen}
					onclick={() => intervene(action)}
					>{intervening ? m.auth_working() : m.intervene_confirm()}</Button
				>
				<Button
					variant="outline"
					class="min-h-11 flex-1"
					onclick={() => {
						confirming = null;
						failed = false;
					}}>{m.ui_cancel()}</Button
				>
			</div>
		</div>
	{:else}<Button
			variant="outline"
			class="min-h-11 w-full justify-start gap-3"
			disabled={readOnly}
			onclick={() => (confirming = { key, roundId: table.id })}
			>{#if seat}<PlayerAvatar
					username={seat.username}
					avatar={seat.avatar}
					size="sm"
				/>{/if}{label}</Button
		>{/if}
{/snippet}

{#if banner}
	{#if game.status === 'active' && viewerInPlay && votes.length}
		<div
			class="flex w-full max-w-sm flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
			transition:appear
		>
			{@render everyone()}
			{#if failed}<p role="alert" class="text-sm text-destructive">{m.intervene_error()}</p>{/if}
		</div>
	{/if}
{:else if game.status === 'active' && (game.isHost || viewerInPlay)}
	<section class="flex flex-col gap-4" aria-label={m.intervene_title()}>
		{#if game.isHost}
			<div class="flex flex-col gap-2">
				<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
					{m.intervene_host()}
				</p>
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
					{@const own = seat.id === game.viewerSeatId}
					{@const name = seat.username}
					{@render confirmable(
						`remove:${seat.id}`,
						own ? m.intervene_leave() : m.intervene_remove({ name }),
						[
							own ? m.intervene_leave_prompt() : m.intervene_remove_prompt({ name }),
							// Between Rounds, the last Round is already scored and stays as it is.
							table.result ? '' : m.intervene_stops_round(),
							inPlay.length === 2 ? m.intervene_forfeit_warning() : ''
						]
							.filter(Boolean)
							.join(' '),
						() =>
							client.mutation(api.interventions.removeSeat, { gameId: game.id, seatId: seat.id }),
						seat
					)}
				{/each}
			</div>
		{/if}
		{#if viewerInPlay}
			<div class="flex flex-col gap-2">
				<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
					{m.intervene_everyone()}
				</p>
				{@render everyone()}
			</div>
		{/if}
		{#if failed}<p role="alert" class="text-sm text-destructive">{m.intervene_error()}</p>{/if}
	</section>
{/if}

{#snippet everyone()}
	{#if votes.length}<p role="status" class="text-sm">
			{m.intervene_abandon_votes({ voted: votes.length, total: inPlay.length })}
		</p>{/if}
	{#if votes.includes(game.viewerSeatId)}<p class="text-sm text-muted-foreground">
			{m.intervene_abandon_voted()}
		</p>
	{:else}{@render confirmable(
			'abandon',
			votes.length ? m.intervene_abandon_agree() : m.intervene_abandon(),
			m.intervene_abandon_prompt(),
			() => client.mutation(api.interventions.abandon, { gameId: game.id, abandon: true })
		)}{/if}
	{#if votes.length}<Button
			variant="ghost"
			class="min-h-11"
			disabled={frozen}
			onclick={() =>
				intervene(() =>
					client.mutation(api.interventions.abandon, { gameId: game.id, abandon: false })
				)}>{m.intervene_abandon_refuse()}</Button
		>{/if}
{/snippet}
