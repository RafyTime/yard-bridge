<script lang="ts">
	// PROTOTYPE (Host interventions): another player proposed abandoning; answer in place.
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import type { Table } from './table.svelte';

	let { table, class: className }: { table: Table; class?: string } = $props();
	const votes = $derived(table.abandonVotes);
	const proposer = $derived(table.player(votes[0] ?? 'mila'));
</script>

{#if votes.length && !table.roundOver && !table.viewerRemoved}
	<div
		role="status"
		class={cn(
			'flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100',
			className
		)}
	>
		<p>
			{votes.includes('you') ? 'You' : proposer.username} proposed abandoning the game · {votes.length}
			of {table.inPlay.length} agree.
		</p>
		{#if !votes.includes('you')}
			<div class="flex gap-2">
				<Button variant="destructive" class="min-h-10 flex-1" onclick={() => table.proposeAbandon()}
					>Agree</Button
				>
				<Button variant="outline" class="min-h-10 flex-1" onclick={() => table.keepPlaying()}
					>Keep playing</Button
				>
			</div>
		{/if}
	</div>
{/if}
