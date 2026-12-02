<script lang="ts">
	// PROTOTYPE (#16, #17, Host interventions): the Round result with its score breakdown,
	// or the Game's end after an abandonment or a forfeit.
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import PlayingCard from './playing-card.svelte';
	import { cardKey, cardPoints, points, t, type Table } from './table.svelte';

	let { table, class: className }: { table: Table; class?: string } = $props();
	const phase = $derived(table.phase);
	const cutoff = 200;
</script>

<section class={cn('flex flex-col gap-4', className)} aria-label="Round result">
	{#if phase.kind === 'over'}
		<ol class="flex flex-col gap-2">
			{#each table.players.toSorted((a, b) => Number(!!a.removed) - Number(!!b.removed) || a.score - b.score) as p, index (p.id)}
				<li class="flex items-center gap-3 rounded-lg border bg-card p-3">
					<PlayerAvatar username={p.username} avatar={p.avatar} />
					<div class="flex-1">
						<p class="font-semibold">{p.id === 'you' ? `${p.username} · you` : p.username}</p>
						<p class="text-sm text-muted-foreground">
							{phase.ending === 'abandoned'
								? `${p.score} points · unranked`
								: p.removed
									? 'Removed · unranked'
									: `Rank ${index + 1} · ${p.score} points`}
						</p>
					</div>
				</li>
			{/each}
		</ol>
	{:else if phase.kind === 'result'}
		{#if phase.ending === 'stopped'}
			<p class="text-sm text-muted-foreground">
				No hands are scored. The Host can deal the next Round when everyone is ready.
			</p>
		{/if}
		{#if phase.multiplier > 1}<p
				class="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
			>
				The draw pile was recycled, so held cards count ×{phase.multiplier}.
			</p>{/if}
		<ul class="flex flex-col gap-3">
			{#each phase.hands as hand (hand.id)}
				{@const p = table.player(hand.id)}
				{@const round = points(hand, phase.multiplier)}
				{@const total = p.score + round}
				<li class="flex flex-col gap-2 rounded-lg border bg-card p-3">
					<div class="flex items-center gap-2">
						<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" />
						<p class="flex-1 font-semibold">{p.id === 'you' ? 'You' : p.username}</p>
						<p class="text-right text-sm tabular-nums">
							<span class={cn('font-semibold', round < 0 && 'text-emerald-600')}
								>{round > 0 ? '+' : ''}{round}</span
							>
							<span class="text-muted-foreground">→ {total === cutoff ? 0 : total}</span>
						</p>
					</div>
					{#if hand.cards.length}
						<ul class="flex flex-wrap gap-1.5">
							{#each hand.cards as card (cardKey(card))}<li
									class="flex flex-col items-center gap-0.5"
								>
									<PlayingCard {card} size="sm" /><span
										class="text-[11px] text-muted-foreground tabular-nums">{cardPoints(card)}</span
									>
								</li>{/each}
						</ul>
						<p class="text-xs text-muted-foreground">
							{t.cards(table.lang, hand.cards.length)} held{phase.multiplier > 1
								? ` · ×${phase.multiplier}`
								: ''}{p.id === phase.by && phase.ending === 'bridge'
								? ' · Bridge declarer scores held cards'
								: ''}
						</p>
					{:else}<p class="text-sm text-muted-foreground">No cards left.</p>{/if}
					{#if hand.bonus}<p class="text-sm text-emerald-700 dark:text-emerald-400">
							Finish bonus {hand.bonus} ({-hand.bonus / 20} Jacks ended the Finish)
						</p>{/if}
					{#if total === cutoff}<p class="text-sm font-semibold">
							Exactly {cutoff}: score resets to 0
						</p>
					{:else if total > cutoff}<p class="text-sm font-semibold text-rose-600">
							Crossed {cutoff}
						</p>{/if}
				</li>
			{/each}
		</ul>
		{#if phase.ending !== 'stopped'}
			{@const voted = phase.votes.includes('you')}
			<div class="flex flex-col gap-2">
				<p class="text-sm" role="status">
					Continue to Round {table.round + 1}? {phase.votes.length} of {table.inPlay.length} ready.
				</p>
				<div class="flex gap-2">
					<Button class="min-h-11 flex-1" disabled={voted} onclick={() => table.voteContinue()}
						>{voted ? 'Waiting for the others…' : 'Continue'}</Button
					>
					{#if !voted}<Button variant="outline" class="min-h-11">End the game</Button>{/if}
				</div>
			</div>
		{:else if table.isHost}
			<Button class="min-h-11" onclick={() => table.voteContinue()}
				>Deal Round {table.round + 1}</Button
			>
		{/if}
	{/if}
</section>
