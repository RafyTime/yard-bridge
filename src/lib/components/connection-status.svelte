<script lang="ts">
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { useOffline } from '#lib/offline.svelte.js';

	const offline = useOffline();
	const units = [
		['day', 86_400],
		['hour', 3_600],
		['minute', 60]
	] as const;

	let now = $state(Date.now());
	$effect(() => {
		if (!offline.readOnly) return;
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
the ticking age isn't read out again. -->
<div
	class={[
		'w-full max-w-lg rounded-xl border px-4 py-3 text-sm',
		offline.readOnly && 'bg-muted',
		!offline.readOnly && !offline.backOnline && 'sr-only'
	]}
>
	<p role="status" class="font-medium">
		{#if offline.readOnly}{offline.status === 'offline'
				? m.connection_offline()
				: m.connection_reconnecting()}{:else if offline.backOnline}{m.connection_back()}{/if}
	</p>
	{#if offline.readOnly && offline.saved?.syncedAt}<p class="text-muted-foreground">
			{m.connection_synced({ age: age(offline.saved.syncedAt) })}
		</p>{/if}
</div>
