<script lang="ts">
	// PROTOTYPE (Host interventions): stop the Round, remove a Seat, leave, or vote to abandon.
	// Every action asks once inline; nothing here talks to a server.
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Table } from './table.svelte';

	let { table }: { table: Table } = $props();
	const votes = $derived(table.abandonVotes);
	const twoLeft = $derived(table.inPlay.length === 2);
</script>

{#snippet confirm(prompt: string, action: () => void)}
	<div
		class="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
		role="group"
		aria-label="Confirm"
	>
		<p class="text-sm">{prompt}</p>
		<div class="flex gap-2">
			<Button variant="destructive" class="min-h-11 flex-1" onclick={action}>Confirm</Button>
			<Button variant="outline" class="min-h-11 flex-1" onclick={() => (table.confirming = null)}
				>Cancel</Button
			>
		</div>
	</div>
{/snippet}

<div class="flex flex-col gap-4">
	{#if table.isHost}
		<section class="flex flex-col gap-2" aria-label="Host controls">
			<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Host</p>
			{#if !table.roundOver}
				{#if table.confirming === 'stop'}
					{@render confirm(
						'Stop the round for everyone? It scores no points, and earlier scores stay.',
						() => table.stopRound()
					)}
				{:else}<Button
						variant="outline"
						class="min-h-11 justify-start"
						onclick={() => (table.confirming = 'stop')}>Stop this round</Button
					>{/if}
			{/if}
			<ul class="flex flex-col gap-2">
				{#each table.inPlay as p (p.id)}
					{@const own = p.id === 'you'}
					<li>
						{#if table.confirming === `remove:${p.id}`}
							{@render confirm(
								[
									own
										? 'Leave the game? Host control passes to Mila.'
										: `Remove ${p.username} from the game? They stay unranked.`,
									table.roundOver ? '' : 'The current round stops and scores no points.',
									twoLeft && !own ? 'With only two players, the other player wins by forfeit.' : ''
								]
									.filter(Boolean)
									.join(' '),
								() => table.remove(p.id)
							)}
						{:else}
							<button
								type="button"
								class="flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left hover:bg-muted"
								onclick={() => (table.confirming = `remove:${p.id}`)}
							>
								<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" />
								<span class="flex-1">{own ? 'Leave the game' : `Remove ${p.username}`}</span>
								<span class="text-xs text-destructive">{own ? 'Leave' : 'Remove'}</span>
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if !table.viewerRemoved}
		<section class="flex flex-col gap-2" aria-label="Abandon the game">
			<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Everyone</p>
			{#if votes.length}<p class="text-sm" role="status">
					Votes to abandon: {votes.length} of {table.inPlay.length}.
				</p>{/if}
			{#if votes.includes('you')}<p class="text-sm text-muted-foreground">
					You voted to abandon. Waiting for the other players.
				</p>
			{:else if table.confirming === 'abandon'}
				{@render confirm(
					'Vote to abandon the game? It ends with no winner once everyone still playing agrees.',
					() => table.proposeAbandon()
				)}
			{:else}<Button
					variant="outline"
					class="min-h-11 justify-start"
					onclick={() => (table.confirming = 'abandon')}
					>{votes.length ? 'Agree to abandon' : 'Propose abandoning the game'}</Button
				>{/if}
		</section>
	{/if}
</div>
