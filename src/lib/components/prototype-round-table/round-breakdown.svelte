<script lang="ts">
	// PROTOTYPE (#16, #17, variant D): the full Round breakdown, winner first, kept to one screen.
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { CrownIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { cn } from '#lib/utils.js';
	import { cardPoints, isRed, points, short, type Table } from './table.svelte';

	let { table }: { table: Table } = $props();
	const cutoff = 200;
	const rows = $derived.by(() => {
		const phase = table.phase;
		if (phase.kind !== 'result') return [];
		return phase.hands
			.map((hand) => {
				const round = points(hand, phase.multiplier);
				const total = table.player(hand.id).score + round;
				return { hand, round, total, winner: hand.id === phase.by };
			})
			.toSorted((a, b) => Number(b.winner) - Number(a.winner) || a.round - b.round);
	});
	const multiplier = $derived(table.phase.kind === 'result' ? table.phase.multiplier : 1);
</script>

{#if multiplier > 1}<p class="mb-3 text-sm text-muted-foreground">
		The draw pile was recycled, so held cards count ×{multiplier}.
	</p>{/if}
<ol class="flex flex-col divide-y" aria-label="Round breakdown">
	{#each rows as { hand, round, total, winner } (hand.id)}
		{@const p = table.player(hand.id)}
		<li class="flex flex-col gap-1.5 py-2.5">
			<div class="flex items-center gap-2">
				<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" />
				<p class="flex-1 font-semibold">
					{p.id === 'you' ? 'You' : p.username}
					{#if winner}<HugeiconsIcon
							icon={CrownIcon}
							size={14}
							class="inline text-amber-500"
							aria-label="Won the round"
						/>{/if}
				</p>
				<p class="text-sm tabular-nums">
					<span class="font-semibold">{round > 0 ? '+' : ''}{round}</span>
					<span class="text-muted-foreground"
						>→ {total === cutoff ? 0 : total}{total > cutoff ? ' · crossed' : ''}</span
					>
				</p>
			</div>
			{#if hand.cards.length}
				<ul class="flex flex-wrap gap-1 pl-8 text-xs tabular-nums">
					{#each hand.cards as card (short(card))}<li
							class="rounded border bg-[#fffdf8] px-1.5 py-0.5 font-semibold dark:bg-stone-100"
						>
							<span class={cn(isRed(card.suit) ? 'text-rose-600' : 'text-stone-900')}
								>{short(card)}</span
							>
							<span class="font-normal text-stone-500">{cardPoints(card)}</span>
						</li>{/each}
				</ul>
			{/if}
			{#if hand.bonus}<p class="pl-8 text-xs text-emerald-700 dark:text-emerald-400">
					Finish bonus {hand.bonus}
				</p>{/if}
			{#if total === cutoff}<p class="pl-8 text-xs font-semibold">
					Exactly {cutoff}: reset to 0
				</p>{/if}
		</li>
	{/each}
</ol>
