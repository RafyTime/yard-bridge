// Player Profile rules shared by the backend and the account sheet, so both agree on what a
// valid username and avatar are. See the Player Profile decision in GitHub issue #47.

import { v, type Infer } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';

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

// The default Player Profile, derived from the id so it never flickers. Accounts from before
// Player Profiles show it until sign-in or `players:initializeProfiles` saves this same profile.
function defaultProfile(userId: Id<'users'>) {
	const value = fnv1a(userId);
	const at = <T>(items: readonly T[], shift: number) => items[(value >>> shift) % items.length]!;
	return {
		username: `${at(adjectives, 0)} ${at(animals, 8)}`,
		avatar: { illustration: at(avatarIllustrations, 16), color: at(avatarColors, 24) }
	} satisfies { username: string; avatar: Avatar };
}

/** The public Player Profile of an account; never includes the sign-in email. */
export function profileOf(user: Doc<'users'>) {
	if (user.username !== undefined && user.avatar !== undefined)
		return { username: user.username, avatar: user.avatar };
	const fallback = defaultProfile(user._id);
	return { username: user.username ?? fallback.username, avatar: user.avatar ?? fallback.avatar };
}

/** Return-validator fields for views that show a Player Profile. */
export const profileFields = { username: v.string(), avatar: avatarValidator };

export const sameAvatar = (a: Avatar, b: Avatar) =>
	a.illustration === b.illustration && a.color === b.color;

export const usernameLimits = { min: 2, max: 24 } as const;

export type UsernameError = 'length' | 'characters' | 'letter';
export type UsernameCheck = { ok: true; username: string } | { ok: false; error: UsernameError };

// Letters, combining marks, digits, spaces, hyphens, and apostrophes. Trimming leaves spaces internal.
const allowed = /^[\p{L}\p{M}\p{N}' -]+$/u;
// Available in the Convex default runtime and in all major browsers since Firefox 125 (2024).
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function checkUsername(raw: string): UsernameCheck {
	const username = raw
		.normalize('NFC')
		.trim()
		.replace(/\s+/g, ' ')
		.replace(/[’ʼ]/g, "'");
	// Count characters as people see them (graphemes), so Hangul jamo and combining marks join.
	const length = [...graphemes.segment(username)].length;
	if (length < usernameLimits.min || length > usernameLimits.max)
		return { ok: false, error: 'length' };
	if (!allowed.test(username)) return { ok: false, error: 'characters' };
	if (!/[\p{L}\p{N}]/u.test(username)) return { ok: false, error: 'letter' };
	return { ok: true, username };
}

// No 0/O/1/I so the code survives being read aloud.
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** FNV-1a: a fast, stable 32-bit hash for deriving display values from ids. */
export function fnv1a(text: string) {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++)
		hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
	return hash >>> 0;
}

// A 4-character code from 20 bits of a hash.
function codeOf(text: string) {
	const hash = fnv1a(text);
	let code = '';
	for (let index = 0; index < 4; index++) code += codeAlphabet[(hash >>> (index * 5)) & 31];
	return code;
}

/**
 * Distinct 4-character codes for a group of lookalike Seat requests, oldest first. Each code
 * derives from its request id; a rare clash with an older request rehashes the newer id, so every
 * read of the same group gives the same codes.
 */
export function requestCodes(requestIds: readonly Id<'seatRequests'>[]) {
	const taken = new Set<string>();
	return requestIds.map((id) => {
		let code = codeOf(id);
		for (let attempt = 1; taken.has(code); attempt++) code = codeOf(`${id}:${attempt}`);
		taken.add(code);
		return code;
	});
}
