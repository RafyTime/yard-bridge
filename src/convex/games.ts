import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import type { QueryCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { getUser, requirePlayer } from './access';
import { finalRanks } from './gameRanking';
import { profileFields, profileOf, requestCodes } from './profiles';
import { currentRules, defaultRules, rulesValidator } from './rules';
import schema from './schema';

const gameStatus = schema.tables.games.validator.fields.status;
const gameSummary = v.object({ id: v.id('games'), name: v.string(), status: gameStatus });
const gameListItem = gameSummary.extend({ seatCount: v.number() });
const seatView = v.object({
	id: v.id('seats'),
	...profileFields,
	isHost: v.boolean(),
	score: v.number(),
	ready: v.boolean(),
	eliminatedInRound: v.union(v.number(), v.null()),
	removedInRound: v.union(v.number(), v.null()),
	// The Seat's final rank once the Game is finished; null while it continues or for a removed Seat.
	rank: v.union(v.number(), v.null())
});
const gameView = gameSummary.extend({
	rules: rulesValidator,
	version: v.number(),
	isHost: v.boolean(),
	viewerSeatId: v.id('seats'),
	canStart: v.boolean(),
	// Seats that voted to abandon the Game so far; empty when no abandonment is proposed.
	abandonVotes: v.array(v.id('seats')),
	seats: v.array(seatView)
});

export const create = mutation({
	args: { name: v.string() },
	returns: v.id('games'),
	handler: async (ctx, args) => {
		const player = await requirePlayer(ctx);
		const name = args.name.trim();
		if (name.length < 1 || name.length > 80)
			throw new ConvexError('Name must contain 1 to 80 characters');
		const gameId = await ctx.db.insert('games', {
			name,
			hostId: player._id,
			status: 'lobby',
			rules: defaultRules,
			version: 0
		});
		await ctx.db.insert('seats', { gameId, userId: player._id, score: 0, ready: false });
		return gameId;
	}
});

export const list = query({
	args: {},
	returns: v.array(gameListItem),
	handler: async (ctx) => {
		const player = await requirePlayer(ctx);
		const seats = await ctx.db
			.query('seats')
			.withIndex('by_userId', (q) => q.eq('userId', player._id))
			.order('desc')
			.take(100);
		const games = await Promise.all(seats.map((seat) => ctx.db.get('games', seat.gameId)));
		const active = games.filter(
			(game): game is NonNullable<typeof game> =>
				game !== null && (game.status === 'lobby' || game.status === 'active')
		);
		const seatCounts = await Promise.all(
			active.map(async (game) => {
				const gameSeats = await ctx.db
					.query('seats')
					.withIndex('by_gameId', (q) => q.eq('gameId', game._id))
					.take(4);
				return gameSeats.filter((seat) => seat.removedInRound === undefined).length;
			})
		);
		return active.map((game, index) => ({
			id: game._id,
			name: game.name,
			status: game.status,
			seatCount: seatCounts[index]!
		}));
	}
});

export const view = query({
	args: { gameId: v.id('games') },
	returns: gameView,
	handler: async (ctx, { gameId }) => {
		const player = await requirePlayer(ctx);
		const seat = await ctx.db
			.query('seats')
			.withIndex('by_gameId_and_userId', (q) => q.eq('gameId', gameId).eq('userId', player._id))
			.unique();
		if (!seat) throw new ConvexError('Game unavailable');
		const game = await ctx.db.get('games', gameId);
		if (!game) throw new ConvexError('Game unavailable');
		const seats = await ctx.db
			.query('seats')
			.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
			.take(4);
		const ranks =
			game.status === 'finished'
				? finalRanks(seats.filter((item) => item.removedInRound === undefined))
				: null;
		return {
			id: game._id,
			name: game.name,
			status: game.status,
			rules: currentRules(game.rules),
			version: game.version,
			isHost: game.hostId === player._id,
			viewerSeatId: seat._id,
			canStart:
				game.status === 'lobby' &&
				seats.length >= 2 &&
				seats.length <= 4 &&
				seats.every((item) => item.ready),
			abandonVotes: game.abandonVotes ?? [],
			seats: await Promise.all(
				seats.map(async (item) => ({
					id: item._id,
					...(await playerProfile(ctx, item.userId)),
					isHost: item.userId === game.hostId,
					score: item.score,
					ready: item.ready,
					eliminatedInRound: item.eliminatedInRound ?? null,
					removedInRound: item.removedInRound ?? null,
					rank: ranks?.get(item._id) ?? null
				}))
			)
		};
	}
});

async function playerProfile(ctx: QueryCtx, userId: Id<'users'>) {
	return profileOf(await getUser(ctx, userId));
}

// Pending requests with their current profiles. Requests that look identical to another one carry
// a short code, which the Host and that requester both see, so the Host can tell them apart.
async function pendingRequests(ctx: QueryCtx, gameId: Id<'games'>) {
	const requests = await ctx.db
		.query('seatRequests')
		.withIndex('by_gameId_and_status', (q) => q.eq('gameId', gameId).eq('status', 'pending'))
		.take(100);
	const profiled = await Promise.all(
		requests.map(async (request) => ({ request, ...(await playerProfile(ctx, request.userId)) }))
	);
	// Group lookalikes; the index returns requests oldest first, which keeps each group's codes stable.
	const groups = new Map<string, Id<'seatRequests'>[]>();
	for (const { request, username, avatar } of profiled) {
		const key = JSON.stringify([username, avatar.illustration, avatar.color]);
		groups.set(key, [...(groups.get(key) ?? []), request._id]);
	}
	const codes = new Map<Id<'seatRequests'>, string>();
	for (const ids of groups.values())
		if (ids.length > 1) requestCodes(ids).forEach((code, index) => codes.set(ids[index]!, code));
	return profiled.map((item) => ({ ...item, code: codes.get(item.request._id) ?? null }));
}

// Invitation previews deliberately omit rules, seats, and all private game state.
export const invite = mutation({
	args: { gameId: v.id('games') },
	returns: v.string(),
	handler: async (ctx, { gameId }) => {
		const player = await requirePlayer(ctx);
		const game = await ctx.db.get('games', gameId);
		if (!game || game.hostId !== player._id) throw new ConvexError('Host only');
		if (game.status !== 'lobby') throw new ConvexError('Lobby closed');
		const existing = await ctx.db
			.query('invitations')
			.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
			.unique();
		if (existing) return existing.token;
		const token = Array.from({ length: 32 }, () =>
			Math.floor(Math.random() * 256)
				.toString(16)
				.padStart(2, '0')
		).join('');
		await ctx.db.insert('invitations', { gameId, token });
		return token;
	}
});
async function invitationContext(ctx: QueryCtx, token: string) {
	const player = await requirePlayer(ctx);
	const invitation = await ctx.db
		.query('invitations')
		.withIndex('by_token', (q) => q.eq('token', token))
		.unique();
	const game = invitation && (await ctx.db.get('games', invitation.gameId));
	if (!game) throw new ConvexError('Invitation unavailable');
	const seat = await ctx.db
		.query('seats')
		.withIndex('by_gameId_and_userId', (q) => q.eq('gameId', game._id).eq('userId', player._id))
		.unique();
	// Approved Seats remain recoverable after the lobby closes.
	if (seat) return { player, game, seat, request: null };
	if (game.status !== 'lobby') throw new ConvexError('Lobby closed');
	const request = await ctx.db
		.query('seatRequests')
		.withIndex('by_gameId_and_userId', (q) => q.eq('gameId', game._id).eq('userId', player._id))
		.unique();
	return { player, game, seat, request };
}

export const invitation = query({
	args: { token: v.string() },
	returns: v.object({
		name: v.string(),
		status: v.union(
			v.literal('invited'),
			v.literal('pending'),
			v.literal('rejected'),
			v.literal('approved')
		),
		gameId: v.union(v.id('games'), v.null()),
		// Shown on the waiting screen while the Host needs it to tell this request apart.
		code: v.union(v.string(), v.null())
	}),
	handler: async (ctx, { token }) => {
		const { game, seat, request } = await invitationContext(ctx, token);
		if (seat) return { name: game.name, status: 'approved' as const, gameId: game._id, code: null };
		// A code depends on whether any other pending request looks the same, so compare them all.
		const pending =
			request?.status === 'pending'
				? (await pendingRequests(ctx, game._id)).find((item) => item.request._id === request._id)
				: undefined;
		return {
			name: game.name,
			status: request?.status ?? ('invited' as const),
			gameId: null,
			code: pending?.code ?? null
		};
	}
});
export const requestSeat = mutation({
	args: { token: v.string() },
	returns: v.null(),
	handler: async (ctx, { token }) => {
		const { player, game, seat, request } = await invitationContext(ctx, token);
		if (seat || request) return null;
		const requests = await ctx.db
			.query('seatRequests')
			.withIndex('by_gameId', (q) => q.eq('gameId', game._id))
			.take(100);
		if (requests.length >= 100) throw new ConvexError('Request limit reached');
		await ctx.db.insert('seatRequests', {
			gameId: game._id,
			userId: player._id,
			status: 'pending'
		});
		return null;
	}
});
export const requests = query({
	args: { gameId: v.id('games') },
	returns: v.array(
		v.object({
			id: v.id('seatRequests'),
			...profileFields,
			code: v.union(v.string(), v.null())
		})
	),
	handler: async (ctx, { gameId }) => {
		const player = await requirePlayer(ctx);
		const game = await ctx.db.get('games', gameId);
		if (!game || game.hostId !== player._id) throw new ConvexError('Host only');
		return (await pendingRequests(ctx, gameId)).map(({ request, username, avatar, code }) => ({
			id: request._id,
			username,
			avatar,
			code
		}));
	}
});
export const decideSeat = mutation({
	args: { requestId: v.id('seatRequests'), approve: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { requestId, approve }) => {
		const player = await requirePlayer(ctx);
		const request = await ctx.db.get('seatRequests', requestId);
		const game = request && (await ctx.db.get('games', request.gameId));
		if (!game || game.hostId !== player._id) throw new ConvexError('Host only');
		if (game.status !== 'lobby') throw new ConvexError('Lobby closed');
		if (!request || request.status !== 'pending') throw new ConvexError('Request unavailable');
		if (!approve) {
			await ctx.db.patch('seatRequests', requestId, { status: 'rejected' });
			return null;
		}
		const seats = await ctx.db
			.query('seats')
			.withIndex('by_gameId', (q) => q.eq('gameId', game._id))
			.take(4);
		if (seats.length >= 4) throw new ConvexError('Table full');
		if (!seats.some((seat) => seat.userId === request.userId))
			await ctx.db.insert('seats', {
				gameId: game._id,
				userId: request.userId,
				score: 0,
				ready: false
			});
		await ctx.db.delete('seatRequests', requestId);
		await ctx.db.patch('games', game._id, { version: game.version + 1 });
		return null;
	}
});
