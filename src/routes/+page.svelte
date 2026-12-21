<script lang="ts">
	import { page } from '$app/state';
	import Games from '#lib/components/games.svelte';
	import RoundTable from '#lib/components/round/round-table.svelte';
	import AppBar from '#lib/components/app-bar.svelte';
	import SignIn from '#lib/components/sign-in.svelte';
	import StartupScreen from '#lib/components/startup-screen.svelte';
	import UpdateAction from '#lib/components/update-action.svelte';
	import ConnectionRequired from '#lib/components/connection-required.svelte';
	import ConnectionStatus from '#lib/components/connection-status.svelte';
	import { useOffline } from '#lib/offline.svelte.js';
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
	const offline = useOffline();
	// A held session without a fresh sync reads the views this browser saved for its account.
	const savedOnly = $derived(offline.readOnly && offline.account !== null && !offering);
	// A Game past its lobby fills the screen as the Round table. Games reads the same subscription.
	const gameId = $derived(
		page.url.searchParams.has('invite')
			? null
			: (page.url.searchParams.get('game') as Id<'games'> | null)
	);
	const game = useQuery(api.games.view, () =>
		auth.isAuthenticated && gameId ? { gameId } : 'skip'
	);
	// The last Game opened live stays saved to read offline.
	// The claim outlasts a dropped connection: reconnecting isn't opening the Game again.
	const openedId = $derived(game.data?.id ?? null);
	$effect(() => {
		if (openedId) return offline.open(openedId);
	});
	const saved = $derived(savedOnly ? offline.savedGame(gameId) : null);
	// Only the saved Game has a view to read without a connection.
	const needsConnection = $derived(page.url.searchParams.has('invite') || (!!gameId && !saved));
	const table = $derived(
		savedOnly
			? saved?.round
				? saved.view
				: undefined
			: auth.isAuthenticated && !offering && game.data?.status !== 'lobby'
				? game.data
				: undefined
	);
	// A held session shows as signed in while the server checks it; a rejected one signs out.
	const signedIn = $derived(auth.token !== null);
	const account = $derived({
		signedIn,
		// The saved Player Profile stands in until the live one arrives.
		viewer: savedOnly
			? (offline.saved?.profile ?? null)
			: signedIn
				? (viewer.data ?? offline.saved?.profile ?? null)
				: null,
		readOnly: offline.readOnly
	});
</script>

<svelte:head><title>Yard Bridge</title></svelte:head>

{#if table}
	<!-- Keyed, so another Game's table starts with fresh selections and animations. -->
	{#key table.id}<RoundTable game={table} {account} />{/key}
	<h2 class="sr-only">{m.auth_signed_in()}</h2>
{:else if auth.isLoading && auth.token === null}
	<!-- Only while the browser looks for a held session; prerendering paints this. -->
	<StartupScreen />
{:else}
	<main class="flex min-h-svh flex-col items-center gap-6 px-5 py-4">
		<div class="w-full max-w-lg">
			<!-- Sign-in state resets on its own: the form remounts after sign-out. -->
			<AppBar {...account} />
		</div>
		<!-- Mounted from the start, so a screen reader announces the first state it shows. -->
		<ConnectionStatus />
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
			{#if savedOnly}
				<h2 class="sr-only">{m.auth_signed_in()}</h2>
				{#if needsConnection}<ConnectionRequired />{:else}<Games />{/if}
			{:else if signedIn && !offering}
				{#if viewer.error}
					<p role="alert">{m.auth_identity_error()}</p>
				{:else}
					<h2 class="sr-only">{m.auth_signed_in()}</h2>
					<!-- Games' queries wait until the client has handed the held session to Convex. -->
					{#if auth.isAuthenticated}<Games />{:else}<p role="status">{m.games_loading()}</p>{/if}
				{/if}
			{:else}
				<SignIn bind:offering />
			{/if}
		</section>
	</main>
{/if}
