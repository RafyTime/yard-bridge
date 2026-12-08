<script lang="ts">
	import type { Path } from '$app/types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { locales, localizeHref } from '#lib/paraglide/runtime.js';
	import './layout.css';
	import { ModeWatcher } from 'mode-watcher';
	import { setupConvex } from 'convex-svelte';
	import { setupConvexAuth } from '@mmailaender/convex-auth-svelte/svelte';
	import { PUBLIC_CONVEX_URL } from '$app/env/public';
	import { setupOffline } from '#lib/offline.svelte.js';

	let { children } = $props();

	const client = setupConvex(PUBLIC_CONVEX_URL);
	const auth = setupConvexAuth({ client, convexUrl: PUBLIC_CONVEX_URL });
	setupOffline(client, auth);
</script>

<ModeWatcher />
{@render children()}

<div style="display:none">
	{#each locales as locale (locale)}
		<a href={resolve(localizeHref(page.url.pathname, { locale }) as Path)}>{locale}</a>
	{/each}
</div>
