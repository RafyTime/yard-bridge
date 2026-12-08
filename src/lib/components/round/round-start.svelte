<script lang="ts">
	// The Host deals the first Round from the lobby once every Seat has reviewed the rules.
	import { useConvexClient } from 'convex-svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { updates } from '#lib/updates.svelte.js';
	import { api } from '../../../convex/_generated/api';
	import type { Game } from '../../round/copy';

	let { game }: { game: Game } = $props();
	const client = useConvexClient();
	let pending = $state(false);
	let error = $state(false);
	async function start() {
		if (pending) return;
		pending = true;
		error = false;
		try {
			await updates.holdDuring('unresolved-move', () =>
				client.mutation(api.rounds.start, { gameId: game.id, expectedGameVersion: game.version })
			);
		} catch (failure) {
			console.error('Starting the first Round failed', failure);
			error = true;
		} finally {
			pending = false;
		}
	}
</script>

{#if game.status === 'lobby' && game.isHost}
	<Button class="min-h-11" onclick={start} disabled={!game.canStart || pending}
		>{pending ? m.auth_working() : m.round_start()}</Button
	>
	{#if error}<p role="alert">{m.round_start_error()}</p>{/if}
{/if}
