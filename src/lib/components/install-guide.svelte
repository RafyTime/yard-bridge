<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { install } from '#lib/install.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	let {
		onanswer
	}: {
		/** Called once the player answers the native dialog. */
		onanswer?: () => void;
	} = $props();

	let failed = $state(false);

	async function promptInstall() {
		failed = false;
		try {
			await install.prompt();
			onanswer?.();
		} catch {
			// Without the dialog, the manual route for this platform is shown instead.
			failed = true;
		}
	}
</script>

<div class="flex flex-col gap-2 text-sm">
	{#if install.route === 'native'}
		<Button class="min-h-11" onclick={promptInstall}>{m.install_action()}</Button>
	{:else if install.route === 'ios'}
		<p>{m.install_ios_intro()}</p>
		<ol class="ml-5 list-decimal space-y-1">
			<li>{m.install_ios_share()}</li>
			<li>{m.install_ios_add()}</li>
			<li>{m.install_ios_web_app()}</li>
			<li>{m.install_ios_confirm()}</li>
		</ol>
	{:else if install.route === 'android'}
		<p>{m.install_android()}</p>
	{:else if install.route === 'desktop'}
		<p>{m.install_desktop()}</p>
	{:else if install.route === 'mac'}
		<p>{m.install_mac()}</p>
	{:else}
		<p class="text-muted-foreground">{m.install_unavailable()}</p>
	{/if}
	{#if failed}<p role="alert" class="text-destructive">{m.install_error()}</p>{/if}
</div>
