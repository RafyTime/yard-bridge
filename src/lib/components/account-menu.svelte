<script lang="ts">
	import { useAuth } from '@mmailaender/convex-auth-svelte/svelte';
	import { setMode, userPrefersMode } from 'mode-watcher';
	import { untrack } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import type { FunctionReturnType } from 'convex/server';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { Cancel01Icon, RefreshIcon, UserIcon } from '@hugeicons/core-free-icons';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { desktop } from '#lib/media.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale, type Locale } from '#lib/paraglide/runtime.js';
	import { api } from '../../convex/_generated/api';
	import {
		checkUsername,
		randomUsername,
		usernameLimits,
		type UsernameError
	} from '../../convex/profiles';
	import { cn } from '#lib/utils.js';
	import { install } from '#lib/install.svelte.js';
	import { updates } from '#lib/updates.svelte.js';
	import AvatarComposer from './avatar-composer.svelte';
	import InstallGuide from '#lib/components/install-guide.svelte';
	import PlayerAvatar from './player-avatar.svelte';
	import UpdateAction from '#lib/components/update-action.svelte';

	let {
		signedIn,
		viewer,
		readOnly
	}: {
		signedIn: boolean;
		/** Null while signed out or while the session's identity is still loading. */
		viewer: FunctionReturnType<typeof api.players.viewer> | null;
		/** The profile is a saved view: changes and sign-out wait for a fresh sync. */
		readOnly: boolean;
	} = $props();

	const auth = useAuth();
	const client = useConvexClient();
	const languageNames = {
		en: m.settings_language_en,
		es: m.settings_language_es,
		uk: m.settings_language_uk
	} satisfies Record<Locale, () => string>;
	const modes = [
		['light', m.settings_light],
		['dark', m.settings_dark],
		['system', m.settings_system]
	] as const;
	const isMode = (value: string): value is (typeof modes)[number][0] =>
		modes.some(([mode]) => mode === value);
	const isLocale = (value: string): value is Locale => locales.some((locale) => locale === value);
	const usernameErrors = {
		length: () => m.profile_username_length(usernameLimits),
		characters: m.profile_username_characters,
		letter: m.profile_username_letter
	} satisfies Record<UsernameError, () => string>;

	let open = $state(false);
	let signingOut = $state(false);
	let signOutFailed = $state(false);
	// The field follows the saved username, including edits from another device, except while
	// the player has edits of their own that aren't saved yet. Read-only, it shows the confirmed one.
	let draft = $state('');
	let editing = $state(false);
	$effect.pre(() => {
		const saved = viewer?.username ?? '';
		if (readOnly) editing = false;
		if (!untrack(() => editing)) draft = saved;
	});
	let touched = $state(false);
	let saveFailed = $state(false);
	const check = $derived(checkUsername(draft));
	const invalid = $derived(touched && !check.ok);

	// The browser-local profile preview is gone; drop what it left behind.
	$effect(() => {
		try {
			for (const key of Object.keys(localStorage))
				if (key.startsWith('yard-bridge:mock-profile:')) localStorage.removeItem(key);
		} catch {
			// Blocked storage holds nothing to discard.
		}
	});

	// The latest username sent but not yet confirmed; `viewer` still shows the previous one.
	let pendingUsername: string | undefined;

	async function saveUsername() {
		touched = true;
		if (!check.ok || !viewer || readOnly) return;
		const username = check.username;
		draft = username;
		if (username === (pendingUsername ?? viewer.username)) {
			if (pendingUsername === undefined) editing = false;
			return;
		}
		pendingUsername = username;
		saveFailed = false;
		try {
			await client.mutation(api.players.setUsername, { username });
			touched = false;
			// Text typed while this save was pending stays until it's saved too.
			if (draft === username) editing = false;
		} catch {
			saveFailed = true;
		} finally {
			if (pendingUsername === username) pendingUsername = undefined;
		}
	}

	function shuffleUsername() {
		draft = randomUsername();
		editing = true;
		void saveUsername();
	}

	async function signOut() {
		if (signingOut) return;
		signingOut = true;
		signOutFailed = false;
		try {
			await auth.signOut();
			open = false;
		} catch {
			signOutFailed = true;
		} finally {
			signingOut = false;
		}
	}
</script>

{#snippet trigger()}
	{#if viewer}
		<PlayerAvatar username={viewer.username} avatar={viewer.avatar} class="size-9" />
	{:else}<HugeiconsIcon icon={UserIcon} size={22} aria-hidden="true" />{/if}
{/snippet}

{#snippet usernameField()}
	<div class="flex w-full max-w-xs flex-col gap-1">
		<label for="profile-username" class="sr-only">{m.profile_username()}</label>
		<div class="flex items-center gap-1">
			<!-- Spacer balances the refresh button so the name stays centred. -->
			<span class="size-11 shrink-0" aria-hidden="true"></span>
			<Input
				id="profile-username"
				class="min-h-11 border-transparent text-center text-lg font-semibold shadow-none hover:border-input focus-visible:border-ring"
				bind:value={draft}
				disabled={readOnly}
				autocomplete="nickname"
				aria-invalid={invalid}
				aria-describedby="profile-username-help"
				oninput={() => {
					touched = false;
					editing = true;
				}}
				onblur={saveUsername}
				onkeydown={(event) => event.key === 'Enter' && saveUsername()}
			/>
			<Button
				variant="ghost"
				size="icon"
				class="size-11 shrink-0"
				onclick={shuffleUsername}
				disabled={readOnly}
				aria-label={m.profile_username_random()}
				title={m.profile_username_random()}
				><HugeiconsIcon icon={RefreshIcon} size={20} aria-hidden="true" /></Button
			>
		</div>
		<p
			id="profile-username-help"
			class={cn('text-center text-xs', invalid ? 'text-destructive' : 'text-muted-foreground')}
			role={invalid ? 'alert' : undefined}
		>
			{#if invalid && !check.ok}{usernameErrors[check.error]()}{:else}{m.profile_username_hint(
					usernameLimits
				)}{/if}
		</p>
		{#if saveFailed}<p role="alert" class="text-center text-xs text-destructive">
				{m.profile_save_error()}
			</p>{/if}
	</div>
{/snippet}

{#snippet settings()}
	<div class="flex flex-col gap-6 text-sm">
		{#if viewer}
			<section class="flex flex-col items-center gap-5">
				<AvatarComposer username={viewer.username} avatar={viewer.avatar} {readOnly}>
					{@render usernameField()}
				</AvatarComposer>
				<p class="text-xs text-muted-foreground">
					<span class="sr-only">{m.account_email()}: </span><span class="break-all"
						>{viewer.email}</span
					>
				</p>
			</section>
			<Separator />
		{/if}
		<Field.FieldSet>
			<Field.FieldLegend class="text-sm">{m.settings_language()}</Field.FieldLegend>
			<ToggleGroup.Root
				type="single"
				variant="outline"
				value={getLocale()}
				onValueChange={(value) => {
					// Paraglide's URL strategy navigates to the localized page, which keeps the choice.
					if (isLocale(value) && value !== getLocale()) void setLocale(value);
				}}
				aria-label={m.settings_language()}
				class="w-full"
			>
				{#each locales as locale (locale)}
					<ToggleGroup.Item
						value={locale}
						lang={locale}
						class="min-h-11 min-w-0 flex-1 px-1 whitespace-normal"
						>{languageNames[locale]()}</ToggleGroup.Item
					>
				{/each}
			</ToggleGroup.Root>
		</Field.FieldSet>
		<Field.FieldSet>
			<Field.FieldLegend class="text-sm">{m.settings_appearance()}</Field.FieldLegend>
			<ToggleGroup.Root
				type="single"
				variant="outline"
				value={userPrefersMode.current}
				onValueChange={(value) => {
					// mode-watcher applies the class and persists the choice in localStorage.
					if (isMode(value)) setMode(value);
				}}
				aria-label={m.settings_appearance()}
				class="w-full"
			>
				{#each modes as [mode, label] (mode)}
					<ToggleGroup.Item value={mode} class="min-h-11 min-w-0 flex-1 px-1 whitespace-normal"
						>{label()}</ToggleGroup.Item
					>
				{/each}
			</ToggleGroup.Root>
		</Field.FieldSet>
		<Field.FieldSet>
			<Field.FieldLegend class="text-sm">{m.update_title()}</Field.FieldLegend>
			{#if updates.ready}<UpdateAction />
			{:else}
				<Button
					variant="outline"
					class="min-h-11"
					onclick={() => updates.checkNow()}
					disabled={updates.checkResult === 'checking'}
					>{updates.checkResult === 'checking' ? m.update_checking() : m.update_check()}</Button
				>
				{#if updates.checkResult === 'current'}<p role="status">{m.update_current()}</p>
				{:else if updates.checkResult === 'downloading'}<p role="status">
						{m.update_downloading()}
					</p>
				{:else if updates.checkResult === 'failed'}<p role="alert" class="text-destructive">
						{m.update_failed()}
					</p>{/if}
			{/if}
		</Field.FieldSet>
		{#if !install.installed}
			<Field.FieldSet>
				<Field.FieldLegend class="text-sm">{m.install_title()}</Field.FieldLegend>
				<InstallGuide />
			</Field.FieldSet>
		{/if}
		{#if signedIn}
			<Separator />
			<div class="flex flex-col gap-2">
				<!-- Signing out ends the session on the server, so it waits for a connection. -->
				<Button
					variant="outline"
					class="min-h-11"
					onclick={signOut}
					disabled={signingOut || readOnly}
					aria-describedby={readOnly ? 'account-read-only' : undefined}
					>{signingOut ? m.auth_working() : m.auth_sign_out()}</Button
				>
				{#if readOnly}<p id="account-read-only" class="text-muted-foreground">
						{m.connection_reconnect_to_change()}
					</p>{/if}
				{#if signOutFailed}<p role="alert" class="text-destructive">
						{m.auth_sign_out_error()}
					</p>{/if}
			</div>
		{/if}
	</div>
{/snippet}

{#if desktop.current}
	<Dialog.Root bind:open>
		<Dialog.Trigger
			class={buttonVariants({ variant: 'ghost', class: 'size-11 rounded-full p-0' })}
			aria-label={m.account_title()}>{@render trigger()}</Dialog.Trigger
		>
		<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-md">
			<Dialog.Header>
				<Dialog.Title class="text-base">{m.account_title()}</Dialog.Title>
				<Dialog.Description
					>{signedIn ? m.account_description() : m.settings_description()}</Dialog.Description
				>
			</Dialog.Header>
			{@render settings()}
		</Dialog.Content>
	</Dialog.Root>
{:else}
	<Drawer.Root bind:open>
		<Drawer.Trigger
			class={buttonVariants({ variant: 'ghost', class: 'size-11 rounded-full p-0' })}
			aria-label={m.account_title()}>{@render trigger()}</Drawer.Trigger
		>
		<!-- Full height on phones: the settings are a panel of their own, not a quick action. -->
		<Drawer.Content
			class="h-dvh data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-dvh"
		>
			<Drawer.Header
				class="flex-row items-start justify-between gap-2 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left"
			>
				<div class="flex min-w-0 flex-col gap-1">
					<Drawer.Title class="text-base">{m.account_title()}</Drawer.Title>
					<Drawer.Description
						>{signedIn ? m.account_description() : m.settings_description()}</Drawer.Description
					>
				</div>
				<Drawer.Close
					class={buttonVariants({ variant: 'ghost', size: 'icon', class: 'size-11 shrink-0' })}
					><HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" /><span class="sr-only"
						>{m.ui_close()}</span
					></Drawer.Close
				>
			</Drawer.Header>
			<div class="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
				{@render settings()}
			</div>
		</Drawer.Content>
	</Drawer.Root>
{/if}
