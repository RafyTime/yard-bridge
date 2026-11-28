// Player Profile rules shared by the backend and the account sheet, so both agree on what a
// valid username and avatar are. See the Player Profile decision in GitHub issue #47.

import { v, type Infer } from 'convex/values';

// English-only word lists: generated names stay the same in every language.
const adjectives = [
	'Lucky',
	'Mellow',
	'Sunny',
	'Clever',
	'Cozy',
	'Brave',
	'Jolly',
	'Swift',
	'Gentle',
	'Bold',
	'Quiet',
	'Merry',
	'Daring',
	'Nimble',
	'Witty',
	'Plucky',
	'Breezy',
	'Calm',
	'Cheery',
	'Snug',
	'Zesty',
	'Dapper',
	'Fuzzy',
	'Sly'
] as const;
const animals = [
	'Otter',
	'Finch',
	'Fox',
	'Panda',
	'Owl',
	'Lynx',
	'Heron',
	'Badger',
	'Koala',
	'Robin',
	'Seal',
	'Wren',
	'Hare',
	'Moose',
	'Gecko',
	'Puffin',
	'Bison',
	'Lemur',
	'Ferret',
	'Marten',
	'Ibis',
	'Tapir',
	'Newt',
	'Yak'
] as const;

function pick<T>(items: readonly T[]): T {
	// Lists are non-empty constants, so the index is always in range.
	return items[Math.floor(Math.random() * items.length)]!;
}

/** A random adjective-and-animal name, always a valid username. */
export function randomUsername() {
	return `${pick(adjectives)} ${pick(animals)}`;
}

// Avatars store two stable ids, never markup or indexes; `src/lib/avatar.ts` draws them.
// Ids are permanent: rename labels freely, but only ever append new ids.
export const avatarIllustrations = [
	'classic',
	'square',
	'glasses',
	'long',
	'cap',
	'bun',
	'ponytail',
	'beanie',
	'curls',
	'bob',
	'headphones',
	'braids',
	'sleepy',
	'crown',
	'headscarf',
	'beard',
	'bow',
	'visor'
] as const;
export const avatarColors = [
	'sky',
	'lilac',
	'mint',
	'peach',
	'rose',
	'butter',
	'teal',
	'sand'
] as const;

export const avatarValidator = v.object({
	illustration: v.union(...avatarIllustrations.map((id) => v.literal(id))),
	color: v.union(...avatarColors.map((id) => v.literal(id)))
});
export type Avatar = Infer<typeof avatarValidator>;

/** A random illustration and color, picked independently. */
export function randomAvatar(): Avatar {
	return { illustration: pick(avatarIllustrations), color: pick(avatarColors) };
}

export const sameAvatar = (a: Avatar, b: Avatar) =>
	a.illustration === b.illustration && a.color === b.color;

export const usernameLimits = { min: 2, max: 24 } as const;

export type UsernameError = 'length' | 'characters' | 'letter';
export type UsernameCheck = { ok: true; username: string } | { ok: false; error: UsernameError };

// Letters, combining marks, digits, spaces, hyphens, and apostrophes. Trimming leaves spaces internal.
const allowed = /^[\p{L}\p{M}\p{N}' -]+$/u;

export function checkUsername(raw: string): UsernameCheck {
	const username = raw
		.normalize('NFC')
		.trim()
		.replace(/\s+/g, ' ')
		.replace(/[’ʼ]/g, "'");
	// Count characters as people see them: a combining mark joins the character before it.
	// Within the allowed set this matches grapheme counting without relying on Intl.Segmenter.
	const length = [...username.replace(/\p{M}/gu, '')].length;
	if (length < usernameLimits.min || length > usernameLimits.max)
		return { ok: false, error: 'length' };
	if (!allowed.test(username)) return { ok: false, error: 'characters' };
	if (!/[\p{L}\p{N}]/u.test(username)) return { ok: false, error: 'letter' };
	return { ok: true, username };
}

// No 0/O/1/I so the code survives being read aloud.
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A stable 4-character code derived from a Seat request id (FNV-1a hash). */
export function requestCode(requestId: string) {
	let hash = 0x811c9dc5;
	for (let index = 0; index < requestId.length; index++)
		hash = Math.imul(hash ^ requestId.charCodeAt(index), 0x01000193);
	let code = '';
	for (let index = 0; index < 4; index++) code += codeAlphabet[(hash >>> (index * 5)) & 31];
	return code;
}
