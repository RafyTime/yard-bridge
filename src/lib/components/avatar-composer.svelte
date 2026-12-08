<script lang="ts">
	// Stage-and-grid avatar composer (prototype verdict on #54): a large preview with a dice
	// button, then every color and illustration inline. Each choice saves immediately.
	import type { Snippet } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { DiceIcon } from '@hugeicons/core-free-icons';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { avatarPalette, avatarUri } from '#lib/avatar.js';
	import * as m from '#lib/paraglide/messages.js';
	import { api } from '../../convex/_generated/api';
	import {
		avatarColors,
		avatarIllustrations,
		randomAvatar,
		sameAvatar,
		type Avatar
	} from '../../convex/profiles';
	import PlayerAvatar from './player-avatar.svelte';

	type Illustration = Avatar['illustration'];
	type Color = Avatar['color'];

	let {
		username,
		avatar,
		readOnly,
		children
	}: {
		username: string;
		/** The saved avatar. */
		avatar: Avatar;
		/** Shows the saved avatar without letting it change. */
		readOnly: boolean;
		/** Rendered between the stage and the pickers. */
		children: Snippet;
	} = $props();

	const client = useConvexClient();
	const illustrationNames = {
		classic: m.avatar_illustration_classic,
		square: m.avatar_illustration_square,
		glasses: m.avatar_illustration_glasses,
		long: m.avatar_illustration_long,
		cap: m.avatar_illustration_cap,
		bun: m.avatar_illustration_bun,
		ponytail: m.avatar_illustration_ponytail,
		beanie: m.avatar_illustration_beanie,
		curls: m.avatar_illustration_curls,
		bob: m.avatar_illustration_bob,
		headphones: m.avatar_illustration_headphones,
		braids: m.avatar_illustration_braids,
		sleepy: m.avatar_illustration_sleepy,
		crown: m.avatar_illustration_crown,
		headscarf: m.avatar_illustration_headscarf,
		beard: m.avatar_illustration_beard,
		bow: m.avatar_illustration_bow,
		visor: m.avatar_illustration_visor
	} satisfies Record<Illustration, () => string>;
	const colorNames = {
		sky: m.avatar_color_sky,
		lilac: m.avatar_color_lilac,
		mint: m.avatar_color_mint,
		peach: m.avatar_color_peach,
		rose: m.avatar_color_rose,
		butter: m.avatar_color_butter,
		teal: m.avatar_color_teal,
		sand: m.avatar_color_sand
	} satisfies Record<Color, () => string>;
	const isIllustration = (value: string): value is Illustration =>
		avatarIllustrations.some((id) => id === value);
	const isColor = (value: string): value is Color => avatarColors.some((id) => id === value);
	// Pickers are controlled: pressing the chosen tile again would clear a single toggle group,
	// but an avatar always has both parts, so non-ids are ignored and the getter keeps the choice.

	// Shows a choice before the server confirms it, then follows the saved avatar again,
	// including edits from another device.
	let shown = $derived(avatar);
	let saveFailed = $state(false);

	async function choose(next: Avatar) {
		if (readOnly || sameAvatar(next, shown)) return;
		shown = next;
		saveFailed = false;
		try {
			await client.mutation(api.players.setAvatar, { avatar: next });
		} catch {
			shown = avatar;
			saveFailed = true;
		}
	}

	function surprise() {
		// Always change something, so the dice never looks broken.
		let next = randomAvatar();
		while (sameAvatar(next, shown)) next = randomAvatar();
		void choose(next);
	}
</script>

<div class="relative">
	<PlayerAvatar {username} avatar={shown} class="size-32 text-3xl" />
	<Button
		variant="secondary"
		size="icon"
		class="absolute -right-1 -bottom-1 size-11 rounded-full shadow"
		onclick={surprise}
		disabled={readOnly}
		aria-label={m.profile_avatar_random()}
		title={m.profile_avatar_random()}
		><HugeiconsIcon icon={DiceIcon} size={20} aria-hidden="true" /></Button
	>
</div>
{@render children()}
<!-- One row of 8 from 320px up: swatches share the row's width, up to 44px, with no gaps, so the
selection ring sits inside each swatch. Spacing 0 would style them as joined segments. -->
<ToggleGroup.Root
	type="single"
	spacing={1}
	disabled={readOnly}
	bind:value={() => shown.color, (value) => isColor(value) && choose({ ...shown, color: value })}
	aria-label={m.profile_avatar_color()}
	class="grid w-full grid-cols-8 justify-items-center gap-0"
>
	{#each avatarColors as color (color)}
		<ToggleGroup.Item
			value={color}
			aria-label={colorNames[color]()}
			class="aspect-square size-auto w-full max-w-11 min-w-0 rounded-full p-[14%] data-[state=on]:ring-2 data-[state=on]:ring-primary data-[state=on]:ring-inset"
			><span
				class="relative block size-full rounded-full ring-1 ring-black/10"
				style:background={avatarPalette[color].background}
				aria-hidden="true"
				><span class="absolute inset-[30%] rounded-full" style:background={avatarPalette[color].ink}
				></span></span
			></ToggleGroup.Item
		>
	{/each}
</ToggleGroup.Root>
<ToggleGroup.Root
	type="single"
	spacing={2}
	disabled={readOnly}
	bind:value={
		() => shown.illustration,
		(value) => isIllustration(value) && choose({ ...shown, illustration: value })
	}
	aria-label={m.profile_avatar_illustration()}
	class="grid w-full grid-cols-6 justify-items-center gap-1.5"
>
	{#each avatarIllustrations as illustration (illustration)}
		<ToggleGroup.Item
			value={illustration}
			aria-label={illustrationNames[illustration]()}
			class="aspect-square size-auto w-full max-w-16 rounded-full p-0.5 data-[state=on]:ring-2 data-[state=on]:ring-primary"
			><img
				src={avatarUri({ illustration, color: shown.color })}
				alt=""
				class="size-full rounded-full"
			/></ToggleGroup.Item
		>
	{/each}
</ToggleGroup.Root>
{#if saveFailed}<p role="alert" class="text-center text-xs text-destructive">
		{m.profile_avatar_save_error()}
	</p>{/if}
