/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';
import { createPlayer } from '../../tests/fixtures/convex-player';
const modules = import.meta.glob(['./**/*.{ts,js}', '!./**/*.test.ts', '!./**/*.d.ts']);
async function table() {
	const t = convexTest(schema, modules);
	const player = (email: string) => createPlayer(t, email);
	return { t, player };
}
test('an invitation requests host approval before it grants a seat or private game view', async () => {
	const { t, player } = await table();
	const host = await player('host@example.com');
	const guest = await player('guest@example.com');
	const gameId = await host.mutation(api.games.create, { name: 'Evening' });
	const token = await host.mutation(api.games.invite, { gameId });
	expect(await guest.query(api.games.invitation, { token })).toEqual({
		name: 'Evening',
		status: 'invited',
		gameId: null,
		code: null
	});
	await expect(guest.query(api.games.view, { gameId })).rejects.toThrow('Game unavailable');
	await guest.mutation(api.games.requestSeat, { token });
	await guest.mutation(api.games.requestSeat, { token });
	expect(await guest.query(api.games.list, {})).toEqual([]);
	const requests = await host.query(api.games.requests, { gameId });
	expect(requests).toHaveLength(1);
	expect(requests[0]).toEqual({
		id: requests[0].id,
		username: 'guest',
		avatar: { illustration: 'classic', color: 'sky' },
		code: null
	});
	await expect(guest.query(api.games.requests, { gameId })).rejects.toThrow('Host only');
	await expect(
		guest.mutation(api.games.decideSeat, { requestId: requests[0].id, approve: true })
	).rejects.toThrow('Host only');
	await host.mutation(api.games.decideSeat, { requestId: requests[0].id, approve: true });
	const view = await guest.query(api.games.view, { gameId });
	expect(view.seats).toHaveLength(2);
	expect(view.isHost).toBe(false);
	expect(await guest.query(api.games.invitation, { token })).toEqual({
		name: 'Evening',
		status: 'approved',
		gameId,
		code: null
	});
	await guest.mutation(api.games.requestSeat, { token });
	expect((await guest.query(api.games.view, { gameId })).viewerSeatId).toBe(view.viewerSeatId);
	await expect(t.query(api.games.invitation, { token })).rejects.toThrow('Sign in to continue');
});

test('only the host admits two to four players and rejected or excess requests grant no access', async () => {
	const { t, player } = await table();
	const host = await player('host@example.com');
	const gameId = await host.mutation(api.games.create, { name: 'Four seats' });
	const token = await host.mutation(api.games.invite, { gameId });
	const guests = await Promise.all(
		['two', 'three', 'four', 'five', 'rejected'].map((name) => player(`${name}@example.com`))
	);
	await expect(guests[0].mutation(api.games.invite, { gameId })).rejects.toThrow('Host only');
	for (const guest of guests) await guest.mutation(api.games.requestSeat, { token });
	let requests = await host.query(api.games.requests, { gameId });
	const rejected = requests.find((request) => request.username === 'rejected')!;
	await host.mutation(api.games.decideSeat, { requestId: rejected.id, approve: false });
	expect((await guests[4].query(api.games.invitation, { token })).status).toBe('rejected');
	await expect(guests[4].query(api.games.view, { gameId })).rejects.toThrow('Game unavailable');
	for (let i = 0; i < 3; i++) {
		requests = await host.query(api.games.requests, { gameId });
		await host.mutation(api.games.decideSeat, { requestId: requests[0].id, approve: true });
		expect((await host.query(api.games.view, { gameId })).seats).toHaveLength(i + 2);
	}
	requests = await host.query(api.games.requests, { gameId });
	await expect(
		host.mutation(api.games.decideSeat, { requestId: requests[0].id, approve: true })
	).rejects.toThrow('Table full');
	expect((await host.query(api.games.view, { gameId })).seats).toHaveLength(4);
	const guest = guests[0];
	const viewer = await guest.query(api.players.viewer, {});
	const oldView = await guest.query(api.games.view, { gameId });
	const subject = await t.run(async (ctx) => {
		const sessionId = await ctx.db.insert('authSessions', {
			userId: viewer.id,
			expirationTime: Date.now() + 100000
		});
		return `${viewer.id}|${sessionId}`;
	});
	expect((await t.withIdentity({ subject }).query(api.games.view, { gameId })).viewerSeatId).toBe(
		oldView.viewerSeatId
	);
});

test('the lobby and Host approvals show current profiles, never sign-in email', async () => {
	const { t, player } = await table();
	const host = await player('host@example.com');
	const guest = await player('guest@example.com');
	const gameId = await host.mutation(api.games.create, { name: 'Evening' });
	const token = await host.mutation(api.games.invite, { gameId });
	await guest.mutation(api.games.requestSeat, { token });
	await guest.mutation(api.players.setUsername, { username: 'Lucky Otter' });
	await guest.mutation(api.players.setAvatar, { avatar: { illustration: 'cap', color: 'peach' } });
	const [request] = await host.query(api.games.requests, { gameId });
	expect(request).toEqual({
		id: request.id,
		username: 'Lucky Otter',
		avatar: { illustration: 'cap', color: 'peach' },
		code: null
	});
	expect(
		JSON.stringify(await t.run((ctx) => ctx.db.get('seatRequests', request.id)))
	).not.toContain('guest@example.com');
	await host.mutation(api.games.decideSeat, { requestId: request.id, approve: true });
	await guest.mutation(api.players.setUsername, { username: 'Sly Fox' });
	// Edits show live, including after the Seat is granted.
	await guest.mutation(api.players.setAvatar, { avatar: { illustration: 'beard', color: 'sand' } });
	expect(
		(await host.query(api.games.view, { gameId })).seats.map(({ username, avatar }) => ({
			username,
			avatar
		}))
	).toEqual([
		{ username: 'host', avatar: { illustration: 'classic', color: 'sky' } },
		{ username: 'Sly Fox', avatar: { illustration: 'beard', color: 'sand' } }
	]);
});

test('pending requests sharing username and avatar get a short code the requester also sees', async () => {
	const { player } = await table();
	const host = await player('host@example.com');
	const gameId = await host.mutation(api.games.create, { name: 'Evening' });
	const token = await host.mutation(api.games.invite, { gameId });
	const [first, second, third] = await Promise.all(
		['one', 'two', 'three'].map((name) => player(`${name}@example.com`))
	);
	for (const guest of [first, second, third])
		await guest.mutation(api.games.requestSeat, { token });
	await first.mutation(api.players.setUsername, { username: 'Lucky Otter' });
	await second.mutation(api.players.setUsername, { username: 'Lucky Otter' });
	await second.mutation(api.players.setAvatar, { avatar: { illustration: 'bun', color: 'sky' } });
	// The same name with a different avatar is already distinguishable.
	expect((await host.query(api.games.requests, { gameId })).map((request) => request.code)).toEqual(
		[null, null, null]
	);
	await second.mutation(api.players.setAvatar, {
		avatar: { illustration: 'classic', color: 'sky' }
	});
	const requests = await host.query(api.games.requests, { gameId });
	const codes = requests.map((request) => request.code);
	expect(codes[0]).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
	expect(codes[1]).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
	expect(codes[0]).not.toBe(codes[1]);
	expect(codes[2]).toBeNull();
	expect((await first.query(api.games.invitation, { token })).code).toBe(codes[0]);
	expect((await third.query(api.games.invitation, { token })).code).toBeNull();
	await second.mutation(api.players.setUsername, { username: 'Sly Fox' });
	expect((await host.query(api.games.requests, { gameId })).map((request) => request.code)).toEqual(
		[null, null, null]
	);
	expect((await first.query(api.games.invitation, { token })).code).toBeNull();
});
