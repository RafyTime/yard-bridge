<script lang="ts">
	import { tick } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import { useAuth } from '@mmailaender/convex-auth-svelte/svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { Loading03Icon } from '@hugeicons/core-free-icons';
	import { Button } from '#lib/components/ui/button/index.js';
	import { REGEXP_ONLY_DIGITS } from 'bits-ui';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { install } from '#lib/install.svelte.js';
	import InstallGuide from '#lib/components/install-guide.svelte';

	let {
		offering = $bindable(false)
	}: {
		/** True from verification until the player leaves the install offer; keeps this card shown. */
		offering?: boolean;
	} = $props();

	const auth = useAuth();
	let email = $state('');
	let sentTo = $state<string | null>(null);
	let code = $state('');
	let pending = $state(false);
	let error = $state<string | null>(null);
	let codeInput = $state<HTMLInputElement | null>(null);
	let emailInput = $state<HTMLInputElement | null>(null);
	let notice = $state('');
	let signedIn = $state(false);
	let offerHeading = $state<HTMLHeadingElement | null>(null);
	const codeLength = 6;
	const step = $derived(signedIn ? 3 : sentTo === null ? 1 : 2);
	const totalSteps = $derived(install.offered || offering ? 3 : 2);

	// Each step slides in; reduced motion swaps steps instantly.
	const stepIn = () => ({ y: 8, duration: prefersReducedMotion.current ? 0 : 200 });

	$effect(() => {
		if (step === 2) codeInput?.focus();
	});

	// Signing out from the app menu during the offer starts the card over.
	let sessionSeen = false;
	$effect(() => {
		if (!signedIn) return;
		if (auth.isAuthenticated) sessionSeen = true;
		else if (sessionSeen) {
			sessionSeen = false;
			signedIn = false;
			offering = false;
			sentTo = null;
		}
	});

	// The confirmation replaces the form that held focus.
	$effect(() => {
		offerHeading?.focus();
	});

	async function sendCode() {
		if (pending) return;
		pending = true;
		error = null;
		notice = '';
		const address = sentTo ?? email.trim().toLowerCase();
		try {
			await auth.signIn('resend-otp', { email: address });
			sentTo = address;
			code = '';
			notice = m.auth_code_sent();
			codeInput?.focus();
		} catch {
			error = m.auth_send_error();
		} finally {
			pending = false;
		}
	}

	async function verifyCode() {
		// A partial code can only fail, and each failure counts toward the sign-in limit.
		if (pending || sentTo === null || code.length < codeLength) return;
		pending = true;
		error = null;
		notice = '';
		// Claim the card before the session lands, or the page swaps to Games underneath it.
		offering = install.offered;
		let outcome: 'signedIn' | 'rejected' | 'unreachable';
		try {
			outcome = (await auth.signIn('resend-otp', { email: sentTo, code })).signingIn
				? 'signedIn'
				: 'rejected';
		} catch (cause) {
			// Convex rejects an in-flight action with this message when the socket drops; the
			// server may never have seen the code. Every other failure is the server refusing it.
			outcome =
				cause instanceof Error &&
				cause.message.includes('Connection lost while action was in flight')
					? 'unreachable'
					: 'rejected';
		} finally {
			pending = false;
		}
		if (outcome === 'signedIn') {
			code = '';
			// Without an offer, the page swaps to Games once the session lands.
			signedIn = offering;
			return;
		}
		offering = false;
		if (outcome === 'unreachable') {
			// Keep the code so the player can retry once the connection is back.
			error = m.auth_verify_error();
		} else {
			// Empty the boxes so a rejected code is never resent and the next full code submits itself.
			code = '';
			error = m.auth_code_error();
		}
		await tick();
		codeInput?.focus();
	}

	// bits-ui splices a paste in at the caret; a pasted full code replaces the boxes instead.
	function replaceWithPastedCode(event: ClipboardEvent) {
		const digits = event.clipboardData?.getData('text/plain').replace(/\D/g, '') ?? '';
		if (digits.length === codeLength) codeInput?.select();
	}

	function continueToGames() {
		install.dismiss();
		offering = false;
	}

	async function changeEmail() {
		sentTo = null;
		code = '';
		error = null;
		notice = '';
		await tick();
		emailInput?.focus();
	}
</script>

{#snippet busy(label: string)}
	<HugeiconsIcon icon={Loading03Icon} class="animate-spin motion-reduce:animate-none" />
	{label}
{/snippet}

<div class="flex flex-col gap-8 pt-6 sm:pt-12">
	<div class="flex flex-col gap-2 text-center">
		<h2 class="text-2xl font-semibold tracking-tight text-balance">{m.auth_welcome_title()}</h2>
		<p class="text-balance text-muted-foreground">{m.auth_intro()}</p>
	</div>

	<div class="overflow-hidden rounded-2xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
		{#key step}
			<div class="flex flex-col gap-5" in:fly={stepIn()}>
				<div class="flex flex-col gap-1">
					<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
						{m.auth_step({ step, total: totalSteps })}
					</p>
					{#if step === 3}
						<h3 bind:this={offerHeading} tabindex="-1" class="text-lg font-semibold outline-none">
							{m.auth_signed_in()}
						</h3>
						<p class="text-sm text-muted-foreground">{m.install_offer_description()}</p>
					{:else if sentTo === null}
						<h3 class="text-lg font-semibold">{m.auth_email_title()}</h3>
						<p class="text-sm text-muted-foreground">{m.auth_email_description()}</p>
					{:else}
						<h3 class="text-lg font-semibold">{m.auth_code_title()}</h3>
						<p class="text-sm text-muted-foreground">{m.auth_code_sent_to()}</p>
						<p class="font-medium break-all">{sentTo}</p>
					{/if}
				</div>

				{#if step === 3}
					<InstallGuide onanswer={continueToGames} />
					<Button variant="outline" class="min-h-11" onclick={continueToGames}
						>{m.install_skip()}</Button
					>
				{:else if sentTo === null}
					<form
						aria-busy={pending}
						onsubmit={(event) => {
							event.preventDefault();
							void sendCode();
						}}
					>
						<Field.FieldGroup>
							<Field.Field data-invalid={!!error}>
								<Field.FieldLabel for="email">{m.auth_email_label()}</Field.FieldLabel>
								<Input
									id="email"
									name="email"
									bind:ref={emailInput}
									bind:value={email}
									type="email"
									autocomplete="email"
									autocapitalize="none"
									spellcheck={false}
									required
									disabled={pending}
									aria-invalid={!!error}
									aria-describedby="auth-error"
								/>
							</Field.Field>
							<Button type="submit" class="min-h-11" disabled={pending}>
								{#if pending}{@render busy(m.auth_sending())}{:else}{m.auth_send()}{/if}
							</Button>
						</Field.FieldGroup>
					</form>
				{:else}
					<form
						aria-busy={pending}
						onsubmit={(event) => {
							event.preventDefault();
							void verifyCode();
						}}
					>
						<Field.FieldGroup>
							<Field.Field data-invalid={!!error}>
								<Field.FieldLabel for="code">{m.auth_code_label()}</Field.FieldLabel>
								<!-- The boxes only mirror one real input, which keeps one-time-code autofill and
								     the label. A complete code submits itself; codes pasted from an email keep
								     only their digits. -->
								<InputOTP.Root
									inputId="code"
									name="code"
									bind:inputRef={codeInput}
									bind:value={code}
									maxlength={codeLength}
									pattern={REGEXP_ONLY_DIGITS}
									pasteTransformer={(text) => text.replace(/\D/g, '')}
									onpastecapture={replaceWithPastedCode}
									onComplete={() => void verifyCode()}
									required
									class="w-full"
									aria-invalid={!!error}
									aria-describedby="code-hint auth-error"
									disabled={pending}
								>
									{#snippet children({ cells })}
										<!-- Boxes share the row so six fit a 320px phone. -->
										<InputOTP.Group class="w-full max-w-80">
											{#each cells as cell, index (index)}
												<InputOTP.Slot {cell} class="h-12 w-auto flex-1 font-mono text-lg" />
											{/each}
										</InputOTP.Group>
									{/snippet}
								</InputOTP.Root>
								<Field.FieldDescription id="code-hint">{m.auth_code_hint()}</Field.FieldDescription>
							</Field.Field>
							<Button type="submit" class="min-h-11" disabled={pending || code.length < codeLength}>
								{#if pending}{@render busy(m.auth_verifying())}{:else}{m.auth_continue()}{/if}
							</Button>
						</Field.FieldGroup>
					</form>
					<div class="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:justify-between">
						<Button variant="ghost" class="min-h-11" onclick={sendCode} disabled={pending}
							>{m.auth_resend()}</Button
						>
						<Button variant="ghost" class="min-h-11" disabled={pending} onclick={changeEmail}
							>{m.auth_change_email()}</Button
						>
					</div>
				{/if}
			</div>
		{/key}

		<!-- Live regions sit outside the step so announcements survive the swap. -->
		<p id="auth-error" role="alert" class="mt-3 text-sm text-destructive empty:mt-0">
			{error ?? ''}
		</p>
		<p role="status" class="mt-3 text-sm text-muted-foreground empty:mt-0">{notice}</p>
	</div>
</div>
