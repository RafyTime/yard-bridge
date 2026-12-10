/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vite-plus/test';
import { api, internal } from './_generated/api';
import schema from './schema';
import { createPlayer } from '../../tests/fixtures/convex-player';

const modules = import.meta.glob(['./**/*.{ts,js}', '!./**/*.test.ts', '!./**/*.d.ts']);

test('a player saves a normalized username and invalid names change nothing', async () => {
	const t = convexTest(schema, modules);
	const player = await createPlayer(t, 'leo@example.com');
	const other = await createPlayer(t, 'guest@example.com');
	await player.mutation(api.players.setUsername, { username: '  Мар’яна   Fox ' });
	expect((await player.query(api.players.viewer, {})).username).toBe("Мар'яна Fox");
	// Duplicates are allowed.
	await other.mutation(api.players.setUsername, { username: "Мар'яна Fox" });
	expect((await other.query(api.players.viewer, {})).username).toBe("Мар'яна Fox");
	for (const username of ['a', '<script>', '---'])
		await expect(player.mutation(api.players.setUsername, { username })).rejects.toThrow(
			'Invalid username'
		);
	expect((await player.query(api.players.viewer, {})).username).toBe("Мар'яна Fox");
	await expect(t.mutation(api.players.setUsername, { username: 'Rafy' })).rejects.toThrow(
		'Sign in to continue'
	);
});

test('existing accounts get a default username and avatar once, keeping what they have', async () => {
	const t = convexTest(schema, modules);
	const kept = await createPlayer(t, 'kept@example.com');
	await kept.mutation(api.players.setUsername, { username: 'Rafy' });
	await kept.mutation(api.players.setAvatar, { avatar: { illustration: 'crown', color: 'rose' } });
	const legacy = await createPlayer(t, 'legacy@example.com', { profile: false });
	// Saved a username before avatars existed.
	const named = await createPlayer(t, 'named@example.com', { profile: false });
	await t.run(async (ctx) => {
		const user = await ctx.db
			.query('users')
			.withIndex('email', (q) => q.eq('email', 'named@example.com'))
			.unique();
		await ctx.db.patch('users', user!._id, { username: 'Named' });
	});
	// Saving the default profile keeps the placeholder each account already shows.
	const placeholder = await legacy.query(api.players.viewer, {});
	const namedPlaceholder = await named.query(api.players.viewer, {});
	expect(namedPlaceholder.username).toBe('Named');
	// More accounts than one batch, plus a Seat request that still stores the sign-in email.
	const gameId = await kept.mutation(api.games.create, { name: 'Old game' });
	await t.run(async (ctx) => {
		for (let index = 0; index < 120; index++)
			await ctx.db.insert('users', { email: `old${index}@example.com`, emailVerificationTime: 1 });
		const userId = (await ctx.db.query('users').first())!._id;
		await ctx.db.insert('seatRequests', {
			gameId,
			userId,
			email: 'legacy@example.com',
			status: 'pending'
		});
	});
	const backfill = async () => {
		vi.useFakeTimers();
		await t.mutation(internal.players.initializeProfiles, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		vi.useRealTimers();
	};
	await backfill();
	await t.run(async (ctx) => {
		const users = await ctx.db.query('users').collect();
		expect(users.filter((user) => !user.username || !user.avatar)).toEqual([]);
		const requests = await ctx.db.query('seatRequests').collect();
		expect(requests.map((request) => request.email)).toEqual([undefined]);
	});
	const assigned = await legacy.query(api.players.viewer, {});
	expect(assigned.username).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	expect(assigned).toEqual(placeholder);
	expect(await named.query(api.players.viewer, {})).toEqual(namedPlaceholder);
	await backfill();
	expect(await legacy.query(api.players.viewer, {})).toEqual(assigned);
	expect(await named.query(api.players.viewer, {})).toEqual(namedPlaceholder);
	expect(await kept.query(api.players.viewer, {})).toMatchObject({
		username: 'Rafy',
		avatar: { illustration: 'crown', color: 'rose' }
	});
});

test('a player saves an avatar choice and unknown ids change nothing', async () => {
	const t = convexTest(schema, modules);
	const player = await createPlayer(t, 'leo@example.com');
	await player.mutation(api.players.setAvatar, {
		avatar: { illustration: 'visor', color: 'teal' }
	});
	expect((await player.query(api.players.viewer, {})).avatar).toEqual({
		illustration: 'visor',
		color: 'teal'
	});
	await expect(
		player.mutation(api.players.setAvatar, {
			// @ts-expect-error The validator rejects ids outside the fixed set.
			avatar: { illustration: 'unicorn', color: 'teal' }
		})
	).rejects.toThrow();
	expect((await player.query(api.players.viewer, {})).avatar).toEqual({
		illustration: 'visor',
		color: 'teal'
	});
	await expect(
		t.mutation(api.players.setAvatar, { avatar: { illustration: 'classic', color: 'sky' } })
	).rejects.toThrow('Sign in to continue');
});

test('a sync check answers with the signed-in account and refuses a signed-out session', async () => {
	const t = convexTest(schema, modules);
	const player = await createPlayer(t, 'leo@example.com');
	const { id } = await player.query(api.players.viewer, {});
	expect(await player.query(api.players.confirmSync, { attempt: 1 })).toBe(id);
	await expect(t.query(api.players.confirmSync, { attempt: 2 })).rejects.toThrow(
		'Sign in to continue'
	);
});
