<script lang="ts">
	import { page } from '$app/state';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowLeft01Icon } from '@hugeicons/core-free-icons';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
</script>

<!-- Shown in place of an app page that needs data this browser hasn't saved. -->
<section class="flex flex-col items-start gap-3" aria-labelledby="connection-required-heading">
	<Button class="min-h-11" variant="outline" href={page.url.pathname}
		><HugeiconsIcon icon={ArrowLeft01Icon} size={18} aria-hidden="true" />{m.games_back()}</Button
	>
	<h2 id="connection-required-heading" class="text-2xl font-semibold">
		{m.connection_required_title()}
	</h2>
	<p class="text-muted-foreground">{m.connection_required()}</p>
</section>
