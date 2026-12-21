<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
</script>

<!-- Prerendered in each language, so it is the first paint before the app's scripts run. -->
<main class="flex min-h-svh flex-col items-center justify-center gap-3 px-5">
	<!-- The status names the app; the wordmark is its visual. -->
	<p class="text-4xl font-bold tracking-tight motion-safe:animate-pulse" aria-hidden="true">
		Yard Bridge
	</p>
	<p role="status" class="text-sm text-muted-foreground">{m.app_starting()}</p>
</main>
