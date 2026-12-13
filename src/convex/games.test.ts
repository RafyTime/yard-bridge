/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';
import { createPlayer } from '../../tests/fixtures/convex-player';

const modules = import.meta.glob(['./**/*.{ts,js}', '!./**/*.test.ts', '!./**/*.d.ts']);

test('a player creates private games and resumes the same host seat in a new session', async () => {
	const t = convexTest(schema, modules);
	const [first, second] = await t.run(async (ctx) => {
		const userId = await ctx.db.insert('users', {
			email: 'leo@example.com',
			emailVerificationTime: 1,
			username: 'Leo',
			avatar: { illustration: 'classic', color: 'sky' }
		});
		const first = await ctx.db.insert('authSessions', {
			userId,
			expirationTime: Date.now() + 100000
		});
		const second = await ctx.db.insert('authSessions', {
			userId,
			expirationTime: Date.now() + 100000
		});
		return [`${userId}|${first}`, `${userId}|${second}`];
	});
	const player = t.withIdentity({ subject: first });
	const gameId = await player.mutation(api.games.create, { name: '  Evening game  ' });
	const otherId = await player.mutation(api.games.create, { name: 'Weekend' });
	const game = await player.query(api.games.view, { gameId });
	expect(game.name).toBe('Evening game');
	expect(game.status).toBe('lobby');
	expect(game.isHost).toBe(true);
	expect(game.rules).toEqual({
		scoreCutoff: 200,
		kingOfSpades: false,
		handSize: 5,
		openingEffects: true,
		batchMode: 'same-rank',
		drawnCardBatching: true,
		bridgeDeclaration: 'four-of-a-kind',
		aceBehavior: 'skip',
		recycleMultiplier: 2,
		starterPolicy: 'highest-score'
	});
	expect(game.seats).toHaveLength(1);
	expect(game.seats[0]).toMatchObject({ id: game.viewerSeatId, score: 0, ready: false });
	const returning = t.withIdentity({ subject: second });
	expect(await returning.query(api.games.list, {})).toEqual([
		{ id: otherId, name: 'Weekend', status: 'lobby', seatCount: 1 },
		{ id: gameId, name: 'Evening game', status: 'lobby', seatCount: 1 }
	]);
	expect(await returning.query(api.games.view, { gameId })).toEqual(game);
	await expect(t.query(api.games.view, { gameId })).rejects.toThrow('Sign in to continue');
	const outsider = await createPlayer(t, 'other@example.com');
	expect(await outsider.query(api.games.list, {})).toEqual([]);
	await expect(outsider.query(api.games.view, { gameId })).rejects.toThrow('Game unavailable');
	await expect(player.mutation(api.games.create, { name: '  ' })).rejects.toThrow(
		'Name must contain'
	);
	await expect(t.mutation(api.games.create, { name: 'Private' })).rejects.toThrow(
		'Sign in to continue'
	);
});

test('a Seat without a saved Player Profile shows a stable default until one is saved', async () => {
	const t = convexTest(schema, modules);
	// Signed in before Player Profiles, so sign-in never filled one in.
	const legacy = await createPlayer(t, 'legacy@example.com', { profile: false });
	const gameId = await legacy.mutation(api.games.create, { name: 'Legacy game' });
	const game = await legacy.query(api.games.view, { gameId });
	const [seat] = game.seats;
	expect(seat!.username).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	expect(await legacy.query(api.games.view, { gameId })).toEqual(game);
	expect(await legacy.query(api.players.viewer, {})).toMatchObject({
		username: seat!.username,
		avatar: seat!.avatar
	});
});
