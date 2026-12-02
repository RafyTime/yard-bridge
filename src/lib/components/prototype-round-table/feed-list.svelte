<script lang="ts">
	// PROTOTYPE (#55): recent moves name players by username, newest first.
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { cn } from '#lib/utils.js';
	import type { Table } from './table.svelte';

	let {
		table,
		limit,
		class: className
	}: { table: Table; limit?: number; class?: string } = $props();
	const moves = $derived(table.feed.toReversed().slice(0, limit));
</script>

<ol class={cn('flex flex-col gap-2 text-sm', className)} aria-label="Recent moves">
	{#each moves as move, index (move.id)}
		{@const p = table.player(move.by)}
		<li class={cn('flex items-start gap-2', index > 0 && 'text-muted-foreground')}>
			<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" class="mt-px" />
			<p>
				<span class="font-semibold text-foreground">{p.id === 'you' ? 'You' : p.username}</span>
				{move.text(table.lang)}
			</p>
		</li>
	{/each}
</ol>
