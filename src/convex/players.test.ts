/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test } from 'vite-plus/test';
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

test('existing accounts without a profile get a default username once', async () => {
	const t = convexTest(schema, modules);
	const kept = await createPlayer(t, 'kept@example.com');
	await kept.mutation(api.players.setUsername, { username: 'Rafy' });
	const legacy = await createPlayer(t, 'legacy@example.com', { profile: false });
	await expect(legacy.query(api.players.viewer, {})).rejects.toThrow('Player Profile missing');
	await t.mutation(internal.players.initializeProfiles, {});
	const { username } = await legacy.query(api.players.viewer, {});
	expect(username).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	await t.mutation(internal.players.initializeProfiles, {});
	expect((await legacy.query(api.players.viewer, {})).username).toBe(username);
	expect((await kept.query(api.players.viewer, {})).username).toBe('Rafy');
});
