<script lang="ts">
	// The full Round breakdown: the winner first, then the others by points, short enough not to
	// scroll on a phone.
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { CrownIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey } from '../../../convex/cards';
	import { cardPoints } from '../../../convex/roundScoring';
	import { cardLabel, type Game } from '../../round/copy';
	import { isRed, suitPath } from './playing-card.svelte';

	type Result = NonNullable<import('../../round/copy').Round['result']>;
	let { game, result }: { game: Game; result: Result } = $props();
	const winner = $derived(
		result.ending.kind === 'bridge' || result.ending.kind === 'emptyHand'
			? result.ending.seatId
			: null
	);
	const hands = $derived(
		result.hands.toSorted(
			(a, b) => Number(b.seatId === winner) - Number(a.seatId === winner) || a.points - b.points
		)
	);
	const seatOf = (id: Result['hands'][number]['seatId']) =>
		game.seats.find((seat) => seat.id === id);
	const signed = (points: number) => (points > 0 ? `+${points}` : String(points));
</script>

{#if result.multiplier > 1}<p class="mb-3 text-sm text-muted-foreground">
		{m.round_result_multiplier({ multiplier: result.multiplier })}
	</p>{/if}
<ol class="flex flex-col divide-y" aria-label={m.round_breakdown()}>
	{#each hands as hand (hand.seatId)}
		{@const seat = seatOf(hand.seatId)}
		<li class="flex flex-col gap-1.5 py-2.5">
			<div class="flex items-center gap-2">
				{#if seat}<PlayerAvatar username={seat.username} avatar={seat.avatar} size="sm" />{/if}
				<p class="flex-1 font-semibold">
					{seat?.username}{hand.seatId === game.viewerSeatId ? ` · ${m.invite_you()}` : ''}
					{#if hand.seatId === winner}<HugeiconsIcon
							icon={CrownIcon}
							size={14}
							class="inline text-amber-500"
							aria-label={m.round_winner()}
						/>{/if}
				</p>
				<p class="text-sm tabular-nums">
					<span class="sr-only"
						>{m.round_result_points({ points: hand.points, score: hand.score })}</span
					>
					<span aria-hidden="true"
						><span class="font-semibold">{signed(hand.points)}</span>
						<span class="text-muted-foreground">→ {hand.score}</span></span
					>
				</p>
			</div>
			{#if hand.cards.length}
				<ul class="flex flex-wrap gap-1 pl-8 text-xs tabular-nums">
					{#each hand.cards as card (cardKey(card))}<li
							class="rounded border bg-white px-1.5 py-0.5 font-semibold dark:bg-stone-100"
						>
							<span class="sr-only"
								>{m.round_result_card({
									card: cardLabel(card),
									points: cardPoints(card, game.rules)
								})}</span
							><span aria-hidden="true"
								><span
									class={cn(
										'inline-flex items-center gap-px',
										isRed(card.suit) ? 'text-[#e5534b]' : 'text-stone-900'
									)}
									>{card.rank}<svg viewBox="0 0 24 24" class="size-2.5"
										><path d={suitPath(card.suit)} fill="currentColor" /></svg
									></span
								>
								<span class="font-normal text-stone-500">{cardPoints(card, game.rules)}</span></span
							>
						</li>{/each}
				</ul>
			{:else}<p class="pl-8 text-xs text-muted-foreground">{m.round_result_out()}</p>{/if}
			{#if hand.finishBonus}<p class="pl-8 text-xs text-emerald-700 dark:text-emerald-400">
					{m.round_result_finish_bonus({ points: hand.finishBonus })}
				</p>{/if}
			{#if hand.outcome === 'reset'}<p class="pl-8 text-xs font-semibold">
					{m.round_result_reset()}
				</p>
			{:else if hand.outcome === 'crossed'}<p class="pl-8 text-xs font-semibold text-destructive">
					{m.round_result_crossed({ cutoff: game.rules.scoreCutoff })}
				</p>{/if}
		</li>
	{/each}
</ol>
