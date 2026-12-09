<script lang="ts">
	import {
		CheckmarkCircle02Icon,
		Loading03Icon,
		RefreshIcon,
		WifiDisconnected02Icon
	} from '@hugeicons/core-free-icons';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { useOffline } from '#lib/offline.svelte.js';

	const offline = useOffline();
	const units = [
		['day', 86_400],
		['hour', 3_600],
		['minute', 60]
	] as const;

	// What the banner shows; only a held session has saved views to be read-only about.
	const shown = $derived.by(() => {
		if (offline.account === null) return null;
		if (offline.status === 'offline' || offline.status === 'reconnecting') return offline.status;
		return offline.backOnline ? 'back' : null;
	});
	const readOnly = $derived(shown === 'offline' || shown === 'reconnecting');

	let now = $state(Date.now());
	$effect(() => {
		if (!readOnly) return;
		now = Date.now();
		const tick = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(tick);
	});

	/** "2 minutes ago" in the page's language; under a minute reads as "now". */
	function age(syncedAt: number) {
		const seconds = Math.max(0, (now - syncedAt) / 1000);
		const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
		for (const [unit, size] of units)
			if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
		return format.format(0, 'second');
	}
</script>

<!-- The status region stays mounted so each change is announced; it names the state only, so
the ticking age and the Retry button aren't read out again. -->
<div
	class={[
		'flex w-full max-w-lg flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-3 text-sm',
		readOnly && 'border-warning-border bg-warning text-warning-foreground',
		shown === 'back' && 'border-success-border bg-success text-success-foreground',
		shown === null && 'sr-only'
	]}
>
	<!-- One branch per icon: HugeiconsIcon draws its icon once and ignores later changes. -->
	{#if shown === 'offline'}<HugeiconsIcon
			icon={WifiDisconnected02Icon}
			size={20}
			class="shrink-0"
			aria-hidden="true"
		/>{:else if shown === 'reconnecting'}<HugeiconsIcon
			icon={Loading03Icon}
			size={20}
			class="shrink-0 motion-safe:animate-spin"
			aria-hidden="true"
		/>{:else if shown === 'back'}<HugeiconsIcon
			icon={CheckmarkCircle02Icon}
			size={20}
			class="shrink-0"
			aria-hidden="true"
		/>{/if}
	<div class="min-w-40 flex-1">
		<p role="status" class="font-medium">
			{#if shown === 'offline'}{m.connection_offline()}{:else if shown === 'reconnecting'}{m.connection_reconnecting()}{:else if shown === 'back'}{m.connection_back()}{/if}
		</p>
		{#if readOnly && offline.saved?.syncedAt}<p class="opacity-80">
				{m.connection_synced({ age: age(offline.saved.syncedAt) })}
			</p>{/if}
	</div>
	<!-- A reload is a cold launch: the app worker serves it offline, and online it reconnects. -->
	{#if readOnly}<Button
			variant="outline"
			size="sm"
			class="border-warning-border text-warning-foreground"
			onclick={() => location.reload()}
			><HugeiconsIcon
				icon={RefreshIcon}
				size={16}
				aria-hidden="true"
			/>{m.connection_retry()}</Button
		>{/if}
</div>
