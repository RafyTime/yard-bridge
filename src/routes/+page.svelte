<script lang="ts">
	import { page } from '$app/state';
	import MobileLobbyPrototype from '#lib/components/mobile-lobby-prototype.svelte';
	import Games from '#lib/components/games.svelte';
	import RoundTable from '#lib/components/round/round-table.svelte';
	import AppBar from '#lib/components/app-bar.svelte';
	import SignIn from '#lib/components/sign-in.svelte';
	import UpdateAction from '#lib/components/update-action.svelte';
	import { updates } from '#lib/updates.svelte.js';
	import { useAuth } from '@mmailaender/convex-auth-svelte/svelte';
	import { useQuery } from 'convex-svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { api } from '../convex/_generated/api';
	import type { Id } from '../convex/_generated/dataModel';

	const auth = useAuth();
	// The sign-in card stays up after verification while it offers installation.
	let offering = $state(false);
	const viewer = useQuery(api.players.viewer, () => (auth.isAuthenticated ? {} : 'skip'));
	// A Game past its lobby fills the screen as the Round table. Games reads the same subscription.
	const gameId = $derived(
		page.url.searchParams.has('invite')
			? null
			: (page.url.searchParams.get('game') as Id<'games'> | null)
	);
	const game = useQuery(api.games.view, () =>
		auth.isAuthenticated && gameId ? { gameId } : 'skip'
	);
	const table = $derived(
		auth.isAuthenticated && !offering && game.data?.status !== 'lobby' ? game.data : undefined
	);
	const account = $derived({
		signedIn: auth.isAuthenticated,
		viewer: auth.isAuthenticated ? (viewer.data ?? null) : null
	});
</script>

<svelte:head><title>Yard Bridge</title></svelte:head>

{#if import.meta.env.DEV && page.url.searchParams.has('prototype')}
	<MobileLobbyPrototype />
{:else if table}
	<!-- Keyed, so another Game's table starts with fresh selections and animations. -->
	<h2 class="sr-only">{m.auth_signed_in()}</h2>
	{#key table.id}<RoundTable game={table} {account} />{/key}
{:else}
	<main class="flex min-h-svh flex-col items-center gap-6 px-5 py-4">
		<div class="w-full max-w-lg">
			<!-- Sign-in state resets on its own: the form remounts after sign-out. -->
			<AppBar {...account} />
		</div>
		<!-- A quiet notice away from live play; the app menu always offers the update. -->
		{#if updates.ready && !updates.playing}
			<aside class="w-full max-w-lg rounded-xl border p-4" aria-label={m.update_title()}>
				<UpdateAction />
			</aside>
		{/if}
		<section
			class="flex w-full max-w-lg flex-col gap-6"
			class:pb-52={auth.isAuthenticated && page.url.searchParams.has('game')}
			aria-labelledby="welcome-heading"
		>
			<!-- The app bar shows the wordmark; this names the page for assistive technology. -->
			<h1 id="welcome-heading" class="sr-only">
				{m.auth_welcome()}
			</h1>
			<!-- One branch keeps the same sign-in card mounted from email to install offer. -->
			{#if auth.isLoading && !offering}
				<p role="status">{m.auth_loading()}</p>
			{:else if auth.isAuthenticated && !offering}
				{#if viewer.error}
					<p role="alert">{m.auth_identity_error()}</p>
				{:else if viewer.data}
					<h2 class="sr-only">{m.auth_signed_in()}</h2>
					<Games />
				{:else}
					<p role="status">{m.auth_loading()}</p>
				{/if}
			{:else}
				<SignIn bind:offering />
			{/if}
		</section>
	</main>
{/if}
