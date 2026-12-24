<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { api } from '../../convex/_generated/api';
	import type { Id } from '../../convex/_generated/dataModel';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowLeft01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import Invitations from './invitations.svelte';
	import GameLobby from './game-lobby.svelte';
	import { useOffline } from '#lib/offline.svelte.js';
	const seatLimit = 4;
	const invitationToken = $derived(page.url.searchParams.get('invite'));
	const client = useConvexClient();
	const offline = useOffline();
	const games = useQuery(api.games.list, {});
	// Without a fresh sync the list is the saved one, and nothing can be created.
	const list = $derived(offline.readOnly ? (offline.saved?.games ?? []) : games.data);
	const gameId = $derived(page.url.searchParams.get('game') as Id<'games'> | null);
	const game = useQuery(api.games.view, () => (gameId ? { gameId } : 'skip'));
	// Without a fresh sync the Game is the saved one; the page shows it only when it is saved.
	const shown = $derived(offline.readOnly ? offline.savedGame(gameId)?.view : game.data);
	let name = $state('');
	let creating = $state(false);
	// A form opened before the connection dropped waits, hidden, until it returns.
	const showForm = $derived(creating && !offline.readOnly);
	let pending = $state(false);
	let error = $state(false);
	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (pending || offline.readOnly) return;
		pending = true;
		error = false;
		try {
			const id = await client.mutation(api.games.create, { name });
			name = '';
			creating = false;
			await goto(`?game=${id}`);
		} catch {
			error = true;
		} finally {
			pending = false;
		}
	}
</script>

<section
	class="flex flex-col gap-6"
	aria-labelledby={invitationToken ? 'invitation-heading' : 'games-heading'}
>
	{#if invitationToken}
		<Invitations token={invitationToken} />
	{:else if gameId}
		<!-- The way back sits directly above the Game title so it is always in reach. -->
		<div class="flex flex-col items-start gap-3">
			<Button class="min-h-11" variant="outline" href={page.url.pathname}
				><HugeiconsIcon
					icon={ArrowLeft01Icon}
					size={18}
					aria-hidden="true"
				/>{m.games_back()}</Button
			>
			{#if shown}
				<h2 id="games-heading" class="text-2xl font-semibold break-words">{shown.name}</h2>
			{/if}
		</div>
		{#if game.error && !offline.readOnly}<p role="alert">{m.games_unavailable()}</p>
		{:else if shown}
			<p class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
				<!-- A saved view names the Game's status, which the live lobby's controls show. -->
				{#if offline.readOnly && shown.status === 'lobby'}<Badge variant="secondary"
						>{m.games_lobby()}</Badge
					>{/if}{shown.isHost ? m.games_host() : m.games_seated()}
			</p>
			<!-- A Game past its lobby opens as the Round table, which the page shows in place of this. -->
			{#if shown.status === 'lobby'}
				{#key shown.id}<GameLobby game={shown} readOnly={offline.readOnly} />{/key}
			{/if}
		{:else}<p role="status">{m.games_loading()}</p>{/if}
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 id="games-heading" class="text-2xl font-semibold">
				{showForm ? m.games_create() : m.games_title()}
			</h2>
			{#if showForm}<Button class="min-h-11" variant="ghost" onclick={() => (creating = false)}
					>{m.ui_cancel()}</Button
				>{/if}
		</div>
		{#if offline.readOnly}
			<Button class="min-h-14 w-full text-base" disabled aria-describedby="games-read-only"
				><HugeiconsIcon icon={PlusSignIcon} size={20} aria-hidden="true" />{m.games_new()}</Button
			>
			<p id="games-read-only" class="-mt-4 text-sm text-muted-foreground">
				{m.connection_reconnect_to_change()}
			</p>
		{:else if !creating}
			<Button class="min-h-14 w-full text-base" onclick={() => (creating = true)}
				><HugeiconsIcon icon={PlusSignIcon} size={20} aria-hidden="true" />{m.games_new()}</Button
			>
		{/if}
		{#if showForm}
			<form onsubmit={create} aria-busy={pending}>
				<Field.FieldGroup>
					<Field.Field data-invalid={error}>
						<Field.FieldLabel for="game-name">{m.games_name()}</Field.FieldLabel>
						<Input
							id="game-name"
							class="min-h-11"
							bind:value={name}
							maxlength={80}
							required
							disabled={pending}
							aria-invalid={error}
							aria-describedby="game-error"
						/>
					</Field.Field>
					<Button class="min-h-11" type="submit" disabled={pending || !name.trim()}
						>{pending ? m.auth_working() : m.games_create()}</Button
					>
				</Field.FieldGroup>
			</form>
			{#if error}<p id="game-error" role="alert">{m.games_create_error()}</p>{/if}
		{:else}
			{#if games.error && !offline.readOnly}<p role="alert">{m.games_list_error()}</p>
			{:else if list}
				{#if list.length === 0}<p class="text-muted-foreground">
						{offline.readOnly ? m.games_saved_empty() : m.games_empty()}
					</p>{/if}
				<ul class="flex flex-col gap-3">
					{#each list as item (item.id)}
						<li>
							<a
								href={`?game=${item.id}`}
								class="flex min-h-20 min-w-0 flex-col gap-2 rounded-xl border bg-card px-5 py-4 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								<span class="text-lg font-medium break-words">{item.name}</span>
								<span class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
									<Badge variant={item.status === 'lobby' ? 'secondary' : 'default'}
										>{item.status === 'lobby' ? m.games_lobby() : m.games_active()}</Badge
									>
									<span>{m.games_seats({ count: item.seatCount, limit: seatLimit })}</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			{:else}
				<!-- A skeleton of the list, so the page keeps its shape while the Games arrive. -->
				<div role="status" class="flex flex-col gap-3">
					<span class="sr-only">{m.games_loading()}</span>
					{#each [0, 1] as row (row)}
						<div class="min-h-20 rounded-xl border bg-muted motion-safe:animate-pulse"></div>
					{/each}
				</div>
			{/if}
		{/if}
	{/if}
</section>
