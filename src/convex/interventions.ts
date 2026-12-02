import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requirePlayer } from './access';
import { recordEvent } from './roundEvents';
import type { RoundEvent } from './roundEvents';
import type { RoundResult } from './roundScoring';
import { openDecision } from './rounds';

// Host interventions for when real life interrupts the table. A stopped Round scores nothing:
// its hands are revealed with no points, and earlier Game scores stay as they were.

// Load a Game and the caller's Seat in it, rejecting outsiders.
async function seatedGame(ctx: MutationCtx, gameId: Id<'games'>) {
	const player = await requirePlayer(ctx);
	const game = await ctx.db.get('games', gameId);
	const seat =
		game &&
		(await ctx.db
			.query('seats')
			.withIndex('by_gameId_and_userId', (q) => q.eq('gameId', gameId).eq('userId', player._id))
			.unique());
	if (!game || !seat) throw new ConvexError('Game unavailable');
	return { game, seat };
}

// Record an intervention on the Round, stopping it unscored if it is still in play.
async function intervene(
	ctx: MutationCtx,
	round: Doc<'rounds'>,
	seatId: Id<'seats'>,
	event: RoundEvent
) {
	const version = round.version + 1;
	const result = round.result ?? (await stoppedResult(ctx, round));
	await ctx.db.patch('rounds', round._id, { version, result });
	await recordEvent(ctx, round._id, { version, seatId, event });
}

async function stoppedResult(ctx: MutationCtx, round: Doc<'rounds'>): Promise<RoundResult> {
	const hands = await Promise.all(
		round.handCounts.map(async ({ seatId }) => {
			const [seat, hand] = await Promise.all([
				ctx.db.get('seats', seatId),
				ctx.db
					.query('roundHands')
					.withIndex('by_roundId_and_seatId', (q) =>
						q.eq('roundId', round._id).eq('seatId', seatId)
					)
					.unique()
			]);
			if (!seat || !hand) throw new ConvexError('Game unavailable');
			return { seatId, cards: hand.cards, finishBonus: 0, points: 0, score: seat.score };
		})
	);
	return { ending: { kind: 'stopped' }, multiplier: 1, hands };
}

// The Host stops the Round in play. Its version guards against stopping a newer Round.
export const stopRound = mutation({
	args: { roundId: v.id('rounds'), expectedVersion: v.number() },
	returns: v.null(),
	handler: async (ctx, { roundId, expectedVersion }) => {
		const round = await ctx.db.get('rounds', roundId);
		if (!round) throw new ConvexError('Game unavailable');
		const { game, seat } = await seatedGame(ctx, round.gameId);
		if (game.hostId !== seat.userId) throw new ConvexError('Host only');
		if (round.version !== expectedVersion)
			throw new ConvexError('Round changed. Review the latest table');
		if (round.result) throw new ConvexError('The Round is over');
		await intervene(ctx, round, seat._id, { kind: 'stop' });
		return null;
	}
});

// Seats still playing: neither Eliminated nor removed. Index order puts the longest-seated first.
async function seatsInPlay(ctx: MutationCtx, gameId: Id<'games'>) {
	const seats = await ctx.db
		.query('seats')
		.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
		.take(4);
	return seats.filter(
		(seat) => seat.eliminatedInRound === undefined && seat.removedInRound === undefined
	);
}

async function latestRound(ctx: MutationCtx, gameId: Id<'games'>) {
	const round = await ctx.db
		.query('rounds')
		.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
		.order('desc')
		.first();
	if (!round) throw new ConvexError('Round unavailable');
	return round;
}

function requireActive(game: Doc<'games'>) {
	if (game.status === 'lobby') throw new ConvexError('The Game has not started');
	if (game.status !== 'active') throw new ConvexError('The Game is over');
}

// The Host removes a Seat still in play, which stops the Round in play unscored. Removing their
// own Seat is how the Host leaves; Host control passes to the longest-seated player still in
// play. A sole remaining player wins by forfeit. Removal waits while the remaining players decide
// whether to continue after a loss, since that vote settles who is still in play.
export const removeSeat = mutation({
	args: { gameId: v.id('games'), seatId: v.id('seats') },
	returns: v.null(),
	handler: async (ctx, { gameId, seatId }) => {
		const { game, seat } = await seatedGame(ctx, gameId);
		if (game.hostId !== seat.userId) throw new ConvexError('Host only');
		requireActive(game);
		const inPlay = await seatsInPlay(ctx, gameId);
		const removed = inPlay.find((item) => item._id === seatId);
		if (!removed) throw new ConvexError('That player is not in play');
		const round = await latestRound(ctx, gameId);
		if (openDecision(round)) throw new ConvexError('Players are still deciding');
		await intervene(ctx, round, seat._id, { kind: 'remove', removedSeatId: seatId });
		await ctx.db.patch('seats', seatId, { removedInRound: round.number });
		const remaining = inPlay.filter((item) => item._id !== seatId);
		// An active Game always has two or more Seats in play, so one remains to take Host control.
		const successor = remaining[0];
		if (!successor) throw new Error(`Game ${gameId} had no Seat in play besides ${seatId}`);
		await ctx.db.patch('games', gameId, {
			version: game.version + 1,
			// Who is still in play changed, so any vote to abandon starts over.
			abandonVotes: undefined,
			hostId: removed.userId === game.hostId ? successor.userId : game.hostId,
			...(remaining.length < 2 && { status: 'finished' as const })
		});
		return null;
	}
});

// A Seat still in play votes to abandon the unfinished Game, or refuses, which clears every vote.
// Once every Seat still in play agrees, the Game ends as abandoned: unranked, with no winner,
// and the Round in play stops unscored.
export const abandon = mutation({
	args: { gameId: v.id('games'), abandon: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { gameId, abandon: choice }) => {
		const { game, seat } = await seatedGame(ctx, gameId);
		requireActive(game);
		const inPlay = await seatsInPlay(ctx, gameId);
		if (!inPlay.some((item) => item._id === seat._id))
			throw new ConvexError('Only players still in play decide');
		const votes = game.abandonVotes ?? [];
		const version = game.version + 1;
		if (!choice) {
			if (!votes.length) throw new ConvexError('No abandonment proposed');
			await ctx.db.patch('games', gameId, { version, abandonVotes: undefined });
			return null;
		}
		if (votes.includes(seat._id)) throw new ConvexError('You already voted');
		const abandonVotes = [...votes, seat._id];
		if (inPlay.some((item) => !abandonVotes.includes(item._id))) {
			await ctx.db.patch('games', gameId, { version, abandonVotes });
			return null;
		}
		await intervene(ctx, await latestRound(ctx, gameId), seat._id, { kind: 'abandon' });
		await ctx.db.patch('games', gameId, { version, status: 'abandoned', abandonVotes: undefined });
		return null;
	}
});
