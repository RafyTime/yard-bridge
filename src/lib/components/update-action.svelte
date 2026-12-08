<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { updates, type ApplyIssue } from '#lib/updates.svelte.js';

	const issueMessages = {
		'unresolved-move': m.update_blocked_move,
		'live-round': m.update_blocked_round,
		failed: m.update_apply_failed
	} satisfies Record<ApplyIssue, () => string>;
</script>

<!-- Shown once a new build waits; a blocked tap explains why, and only a fresh tap retries. -->
<div class="flex flex-col gap-2 text-sm">
	<p role="status">{m.update_ready()}</p>
	<Button class="min-h-11" onclick={() => updates.apply()} disabled={updates.applying}
		>{updates.applying ? m.auth_working() : m.update_reload()}</Button
	>
	{#if updates.applyIssue}<p role="alert" class="text-destructive">
			{issueMessages[updates.applyIssue]()}
		</p>{/if}
</div>
