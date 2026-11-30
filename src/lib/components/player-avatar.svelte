<script lang="ts">
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { avatarUri } from '#lib/avatar.js';
	import { initials } from '#lib/initials.js';
	import type { Avatar as AvatarChoice } from '../../convex/profiles';

	// Decorative: callers show the username beside it, so screen readers skip the picture.
	let {
		username,
		avatar,
		size,
		class: className
	}: {
		username: string;
		avatar: AvatarChoice;
		size?: 'default' | 'sm' | 'lg';
		class?: string;
	} = $props();
</script>

<Avatar.Root {size} class={className} aria-hidden="true"
	><Avatar.Image src={avatarUri(avatar)} alt="" /><Avatar.Fallback
		>{initials(username)}</Avatar.Fallback
	></Avatar.Root
>
