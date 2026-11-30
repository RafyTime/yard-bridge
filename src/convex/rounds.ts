import { ConvexError, v } from 'convex/values';
import type { ObjectType } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requirePlayer } from './access';
import {
	cardValidator,
	effectValidator,
	openingValidator,
	orderedDeck,
	sameCard,
	shuffle,
	suitValidator
} from './cards';
import { initializeRound, laterStarter } from './roundInitialization';
import { recentMoveValidator, recentMoves, recordEvent } from './roundEvents';
import type { RoundEvent } from './roundEvents';
import { currentRules } from './rules';
import { applyCutoff, finishBonusPerJack, handPoints, roundResultValidator } from './roundScoring';
import type { RoundResult } from './roundScoring';
import {
	batchProblem,
	blockedReason,
	canPlay,
	cancelAces,
	declaresBridge,
	drawCards,
	drawEffect,
	drawForTurn,
	nextSeatId,
	playableCards,
	tableOf,
	trailingJacks,
	withCardCount
} from './roundTurns';
import type { Round } from './roundTurns';

export const start = mutation({
	args: { gameId: v.id('games'), expectedGameVersion: v.number() },
	returns: v.null(),
	handler: async (ctx, { gameId, expectedGameVersion }) => {
		const player = await requirePlayer(ctx);
		const game = await ctx.db.get('games', gameId);
		if (!game || game.hostId !== player._id) throw new ConvexError('Host only');
		if (game.status !== 'lobby') throw new ConvexError('Round already started');
		if (game.version !== expectedGameVersion)
			throw new ConvexError('Game changed. Review the latest rules');
		const seats = await ctx.db
			.query('seats')
			.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
			.take(5);
		if (seats.length < 2 || seats.length > 4 || seats.some((seat) => !seat.ready))
			throw new ConvexError('Every player must review the rules');
		const hostSeat = seats.find((seat) => seat.userId === player._id);
		if (!hostSeat) throw new ConvexError('The Host has no Seat at this table');
		const deck = shuffle(orderedDeck);
		const starterIndex = Math.floor(Math.random() * seats.length);
		await deal(ctx, {
			gameId,
			number: 1,
			deck,
			seats: seats.map((seat) => seat._id),
			starterSeatId: seats[starterIndex]._id,
			rules: currentRules(game.rules),
			callerSeatId: hostSeat._id
		});
		await ctx.db.patch('games', gameId, { status: 'active', version: game.version + 1 });
		return null;
	}
});

// Read a Round's frozen rules in their current shape.
const withCurrentRules = (round: Doc<'rounds'>): Round => ({
	...round,
	rules: currentRules(round.rules)
});

// Load a Round and the caller's Seat in its Game, rejecting outsiders.
async function seatedRound(ctx: MutationCtx, roundId: Id<'rounds'>) {
	const player = await requirePlayer(ctx);
	const stored = await ctx.db.get('rounds', roundId);
	const round = stored && withCurrentRules(stored);
	const seat =
		round &&
		(await ctx.db
			.query('seats')
			.withIndex('by_gameId_and_userId', (q) =>
				q.eq('gameId', round.gameId).eq('userId', player._id)
			)
			.unique());
	if (!round || !seat) throw new ConvexError('Game unavailable');
	return { round, seat };
}

// The Host continues a finished Round into the next one. The finished Round's version guards
// against a stale or repeated request dealing twice.
export const next = mutation({
	args: { roundId: v.id('rounds'), expectedVersion: v.number() },
	returns: v.null(),
	handler: async (ctx, { roundId, expectedVersion }) => {
		const { round, seat } = await seatedRound(ctx, roundId);
		const game = await ctx.db.get('games', round.gameId);
		if (game?.hostId !== seat.userId) throw new ConvexError('Host only');
		if (game.status !== 'active') throw new ConvexError('The Game is over');
		const { result } = round;
		if (!result) throw new ConvexError('The Round is still in play');
		const latest = await ctx.db
			.query('rounds')
			.withIndex('by_gameId', (q) => q.eq('gameId', round.gameId))
			.order('desc')
			.first();
		if (latest?._id !== round._id || round.version !== expectedVersion)
			throw new ConvexError('Round changed. Review the latest table');
		if (openDecision(round)) throw new ConvexError('Players are still deciding');
		// Seats that crossed the cutoff were Eliminated when the rest chose to continue, and removed
		// Seats left the Game.
		const seats = await ctx.db
			.query('seats')
			.withIndex('by_gameId', (q) => q.eq('gameId', round.gameId))
			.take(4);
		const remaining = remainingHands(result).filter(({ seatId }) =>
			seats.some((item) => item._id === seatId && item.removedInRound === undefined)
		);
		const deck = shuffle(orderedDeck);
		const starterSeatId = laterStarter(round.rules.starterPolicy, round.starterSeatId, remaining);
		await deal(ctx, {
			gameId: round.gameId,
			number: round.number + 1,
			deck,
			seats: remaining.map((hand) => hand.seatId),
			starterSeatId,
			rules: round.rules,
			callerSeatId: seat._id
		});
		return null;
	}
});

// Save a new Round's deal and its public start event.
async function deal(
	ctx: MutationCtx,
	{
		gameId,
		number,
		callerSeatId,
		...setup
	}: Parameters<typeof initializeRound>[0] & {
		gameId: Id<'games'>;
		number: number;
		callerSeatId: Id<'seats'>;
	}
) {
	const { hands, ...round } = initializeRound(setup);
	const roundId = await ctx.db.insert('rounds', { gameId, number, ...round });
	for (const hand of hands) await ctx.db.insert('roundHands', { roundId, ...hand });
	await recordEvent(ctx, roundId, {
		version: round.version,
		seatId: callerSeatId,
		event: { kind: 'start', topCard: round.playedPile[0] }
	});
}

export const view = query({
	args: { gameId: v.id('games') },
	returns: v.object({
		id: v.id('rounds'),
		number: v.number(),
		version: v.number(),
		hand: v.array(cardValidator),
		// Server-decided moves for this viewer; both stay empty outside the viewer's turn.
		playable: v.array(cardValidator),
		canDraw: v.boolean(),
		// Aces the viewer may play to cancel the effect aimed at them; empty for everyone else.
		cancelWith: v.array(cardValidator),
		drawnCard: v.union(cardValidator, v.null()),
		// Public: the current Seat drew a playable card and must play it. Only that Seat sees the card.
		mustPlayDrawn: v.boolean(),
		topCard: cardValidator,
		drawCount: v.number(),
		starterSeatId: v.id('seats'),
		currentSeatId: v.id('seats'),
		activeSuit: v.union(suitValidator, v.null()),
		opening: openingValidator,
		effect: v.union(effectValidator, v.null()),
		mustCover: v.boolean(),
		openingEffects: v.boolean(),
		seats: v.array(v.object({ seatId: v.id('seats'), cardCount: v.number() })),
		// The latest public moves, newest first, identical for every Seat.
		recentMoves: v.array(recentMoveValidator),
		// Every Seat's final hand and points once the Round ends; hands stay private until then.
		result: v.union(roundResultValidator, v.null()),
		// While the remaining Seats decide whether to continue after a loss: who decides, and who has
		// voted to continue so far. Null when no decision is open.
		decision: v.union(
			v.object({ remaining: v.array(v.id('seats')), votes: v.array(v.id('seats')) }),
			v.null()
		)
	}),
	handler: async (ctx, { gameId }) => {
		const player = await requirePlayer(ctx);
		const seat = await ctx.db
			.query('seats')
			.withIndex('by_gameId_and_userId', (q) => q.eq('gameId', gameId).eq('userId', player._id))
			.unique();
		if (!seat) throw new ConvexError('Game unavailable');
		const latest = await ctx.db
			.query('rounds')
			.withIndex('by_gameId', (q) => q.eq('gameId', gameId))
			.order('desc')
			.first();
		if (!latest) throw new ConvexError('Round unavailable');
		const round = withCurrentRules(latest);
		const hand = await ctx.db
			.query('roundHands')
			.withIndex('by_roundId_and_seatId', (q) => q.eq('roundId', round._id).eq('seatId', seat._id))
			.unique();
		// An Eliminated or removed player still watches the table, with no hand of their own.
		if (!hand && seat.eliminatedInRound === undefined && seat.removedInRound === undefined)
			throw new ConvexError('Game unavailable');
		const cards = hand?.cards ?? [];
		const playable = playableCards(round, seat._id, cards);
		const isTurn = round.currentSeatId === seat._id;
		return {
			id: round._id,
			number: round.number,
			version: round.version,
			hand: cards,
			playable,
			canDraw: isTurn && !blockedReason(round) && !playable.length,
			cancelWith: cancelAces(round, seat._id, cards),
			drawnCard: isTurn ? round.drawnCard : null,
			mustPlayDrawn: !!round.drawnCard,
			topCard: round.playedPile[round.playedPile.length - 1],
			drawCount: round.drawPile.length,
			starterSeatId: round.starterSeatId,
			currentSeatId: round.currentSeatId,
			activeSuit: round.activeSuit,
			mustCover: round.mustCover,
			opening: round.opening,
			effect: round.effect,
			openingEffects: round.rules.openingEffects,
			seats: round.handCounts,
			recentMoves: await recentMoves(ctx, round),
			result: round.result,
			decision: openDecision(round)
		};
	}
});

const turnArgs = { roundId: v.id('rounds'), expectedVersion: v.number() };
type Turn = ObjectType<typeof turnArgs>;

// Load the Round for the caller's turn, rejecting outsiders, stale versions, and other Seats.
async function currentTurn(ctx: MutationCtx, { roundId, expectedVersion }: Turn) {
	const { round, seat } = await seatedRound(ctx, roundId);
	if (round.result) throw new ConvexError('The Round is over');
	if (round.version !== expectedVersion)
		throw new ConvexError('Round changed. Review the latest table');
	if (round.currentSeatId !== seat._id) throw new ConvexError('Not your turn');
	return round;
}

// Load the caller's hand for the turn.
async function currentHand(ctx: MutationCtx, round: Round) {
	const hand = await ctx.db
		.query('roundHands')
		.withIndex('by_roundId_and_seatId', (q) =>
			q.eq('roundId', round._id).eq('seatId', round.currentSeatId)
		)
		.unique();
	if (!hand) throw new ConvexError('Game unavailable');
	return hand;
}

type RoundPatch = Partial<
	Omit<Round, '_id' | '_creationTime' | 'version' | 'result' | 'continueVotes' | 'rules' | 'gameId'>
>;
type RoundEnding = NonNullable<RoundResult['ending']>;

// Commit the current Seat's accepted command: advance the Round version so stale or repeated
// moves are rejected, and record the command's public event in the same mutation. Call it after
// saving the mover's hand, since a command that finishes the Round scores it here. Any command
// other than an exhausted pass resets the count of exhausted passes.
async function commitTurn(ctx: MutationCtx, round: Round, patch: RoundPatch, event: RoundEvent) {
	const version = round.version + 1;
	const changes = { exhaustedPasses: 0, ...patch, version };
	const finish = round.finish ?? finishOf({ ...round, ...changes }, round.currentSeatId, event);
	const updated = { ...round, ...changes, finish };
	const ending = roundEnding(updated);
	const result = ending && (await scoreRound(ctx, updated, ending));
	const continueVotes = result ? await resolveCutoff(ctx, round.gameId, result) : undefined;
	await ctx.db.patch('rounds', round._id, { ...changes, finish, result, continueVotes });
	await recordEvent(ctx, round._id, { version, seatId: round.currentSeatId, event });
}

// Whether the mover's command is the Finish: a played Batch that declares a Bridge, or any command
// that leaves their hand empty with no 6 to cover, such as a waived cover or a cancelling last
// Ace. Only an emptied hand earns the Finish bonus for the Jacks ending its Batch.
function finishOf(moved: Round, seatId: Id<'seats'>, event: RoundEvent): Round['finish'] {
	const batch = event.kind === 'play' ? event.cards : [];
	const emptied =
		!moved.mustCover && moved.handCounts.some((seat) => seat.seatId === seatId && !seat.cardCount);
	const jacks = emptied ? trailingJacks(batch) : 0;
	if (declaresBridge(batch, moved.rules)) return { kind: 'bridge', seatId, jacks };
	if (emptied) return { kind: 'emptyHand', seatId, jacks };
	return undefined;
}

// The Round ends once a finishing play has resolved, with no 6 still waiting for a cover and no
// draw or skip still waiting on its target, or once every Seat has passed with nothing to draw.
function roundEnding(round: Round): RoundEnding | null {
	const { finish } = round;
	if (finish && !round.mustCover && !round.effect)
		return { kind: finish.kind, seatId: finish.seatId };
	if (round.exhaustedPasses >= round.handCounts.length) return { kind: 'exhausted' };
	return null;
}

// Score every remaining hand into the Game and reveal the final hands. The recycle multiplier
// applies once if the played pile was ever recycled. A hand emptied by the Finish then earns the
// Finish bonus for each Jack that ended its Batch, which can make its points and score negative.
async function scoreRound(
	ctx: MutationCtx,
	round: Round,
	ending: RoundEnding
): Promise<RoundResult> {
	const multiplier = round.recycles ? round.rules.recycleMultiplier : 1;
	const finisher = ending.kind === 'exhausted' ? null : round.finish;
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
			const finishBonus =
				finisher?.seatId === seatId && !hand.cards.length ? finishBonusPerJack * finisher.jacks : 0;
			const points = handPoints(hand.cards, round.rules) * multiplier - finishBonus;
			const cutoff = applyCutoff(seat.score + points, round.rules);
			await ctx.db.patch('seats', seatId, { score: cutoff.score });
			return { seatId, cards: hand.cards, finishBonus, points, ...cutoff };
		})
	);
	return { ending, multiplier, hands };
}

// The hands of Seats that stayed within the Score cutoff.
const remainingHands = (result: RoundResult) =>
	result.hands.filter((hand) => hand.outcome !== 'crossed');

// The remaining Seats' open vote on continuing after a loss: who decides, and who has voted to
// continue so far. Null when no Seat crossed, a vote to stop closed it, or every Seat agreed.
export function openDecision({
	result,
	continueVotes: votes
}: Pick<Round, 'result' | 'continueVotes'>) {
	if (!result || !votes) return null;
	const remaining = remainingHands(result).map((hand) => hand.seatId);
	return votes.length < remaining.length ? { remaining, votes } : null;
}

// After a scored Round in which a Seat crossed the Score cutoff, two or more remaining Seats decide
// whether to continue, starting with no votes. With one Seat or none left, the Game ends.
async function resolveCutoff(ctx: MutationCtx, gameId: Id<'games'>, result: RoundResult) {
	const remaining = remainingHands(result).length;
	if (remaining === result.hands.length) return undefined;
	if (remaining > 1) return [];
	await finishGame(ctx, gameId);
	return undefined;
}

async function finishGame(ctx: MutationCtx, gameId: Id<'games'>) {
	const game = await ctx.db.get('games', gameId);
	if (!game) throw new ConvexError('Game unavailable');
	await ctx.db.patch('games', gameId, { status: 'finished', version: game.version + 1 });
}

// A remaining Seat votes on continuing after a loss. One vote to stop ends the Game, and the Seats
// that crossed share the last elimination wave with those still in play. Once every remaining
// Seat votes to continue, the Seats that crossed are Eliminated and the Host can deal the next
// Round without them.
export const vote = mutation({
	args: { ...turnArgs, continue: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { roundId, expectedVersion, continue: choice }) => {
		const { round, seat } = await seatedRound(ctx, roundId);
		const game = await ctx.db.get('games', round.gameId);
		const decision = openDecision(round);
		if (game?.status !== 'active' || !decision) throw new ConvexError('No decision to make');
		if (round.version !== expectedVersion)
			throw new ConvexError('Round changed. Review the latest table');
		const { remaining, votes } = decision;
		if (!remaining.includes(seat._id)) throw new ConvexError('Only remaining players decide');
		if (votes.includes(seat._id)) throw new ConvexError('You already voted');
		const version = round.version + 1;
		const continueVotes = choice ? [...votes, seat._id] : undefined;
		await ctx.db.patch('rounds', round._id, { version, continueVotes });
		await recordEvent(ctx, round._id, {
			version,
			seatId: seat._id,
			event: { kind: 'vote', continue: choice }
		});
		if (!choice) await finishGame(ctx, round.gameId);
		else if (continueVotes?.length === remaining.length) {
			for (const { seatId } of round.handCounts)
				if (!remaining.includes(seatId))
					await ctx.db.patch('seats', seatId, { eliminatedInRound: round.number });
			// An Eliminated Host can no longer play, so Host control passes to the longest-seated
			// survivor; Round Seats keep seating order.
			const survivors = await Promise.all(
				remaining.map(async (seatId) => {
					const survivor = await ctx.db.get('seats', seatId);
					if (!survivor) throw new Error(`Seat ${seatId} not found`);
					return survivor;
				})
			);
			// An open decision always has two or more remaining Seats.
			const successor = survivors[0];
			if (!successor) throw new Error(`Round ${round._id} decided with no remaining Seat`);
			const hostId = survivors.some((survivor) => survivor.userId === game.hostId)
				? game.hostId
				: successor.userId;
			// Who is still in play changed, so any vote to abandon starts over.
			await ctx.db.patch('games', game._id, {
				hostId,
				abandonVotes: undefined,
				version: game.version + 1
			});
		}
		return null;
	}
});

// Load the turn for Play or Draw, rejecting pending states these moves cannot resolve.
async function ordinaryTurn(ctx: MutationCtx, turn: Turn) {
	const round = await currentTurn(ctx, turn);
	const blocked = blockedReason(round);
	if (blocked) throw new ConvexError(blocked);
	return { round, hand: await currentHand(ctx, round) };
}

// The starter of an opening Jack sets the active suit, then play passes on.
export const chooseSuit = mutation({
	args: { ...turnArgs, suit: suitValidator },
	returns: v.null(),
	handler: async (ctx, { suit, ...turn }) => {
		const round = await currentTurn(ctx, turn);
		if (round.opening.kind !== 'choose-suit') throw new ConvexError('No suit to choose');
		await commitTurn(
			ctx,
			round,
			{ activeSuit: suit, opening: { kind: 'none' }, currentSeatId: nextSeatId(round) },
			{ kind: 'chooseSuit', suit }
		);
		return null;
	}
});

export const play = mutation({
	// `cards` is an ordered batch placed first to last; the last card is the new top. A Jack on
	// top needs the chosen `suit`.
	args: { ...turnArgs, cards: v.array(cardValidator), suit: v.optional(suitValidator) },
	returns: v.null(),
	handler: async (ctx, { cards: batch, suit, ...turn }) => {
		const { round, hand } = await ordinaryTurn(ctx, turn);
		const problem = batchProblem(
			{ ...tableOf(round), drawnCard: round.drawnCard },
			batch,
			round.rules
		);
		if (problem) throw new ConvexError(problem);
		const cards = [...hand.cards];
		for (const card of batch) {
			const index = cards.findIndex((held) => sameCard(held, card));
			if (index < 0) throw new ConvexError('Card not in your hand');
			cards.splice(index, 1);
		}
		const top = batch[batch.length - 1];
		if (top.rank === 'J' && !suit) throw new ConvexError('Choose a suit for the Jack');
		if (top.rank !== 'J' && suit) throw new ConvexError('Only a Jack chooses a suit');
		// A 6 on top keeps the turn until the same Seat covers it.
		const mustCover = top.rank === '6';
		const next = nextSeatId(round);
		const effect = drawEffect(batch, round.rules);
		await ctx.db.patch('roundHands', hand._id, { cards });
		const activeSuit = suit ?? top.suit;
		await commitTurn(
			ctx,
			round,
			{
				playedPile: [...round.playedPile, ...batch],
				activeSuit,
				currentSeatId: mustCover ? round.currentSeatId : next,
				mustCover,
				effect: effect && { targetSeatId: next, ...effect },
				drawnCard: null,
				handCounts: withCardCount(round, hand.seatId, cards.length)
			},
			{ kind: 'play', cards: batch, activeSuit }
		);
		return null;
	}
});

export const draw = mutation({
	args: turnArgs,
	returns: v.null(),
	handler: async (ctx, turn) => {
		const { round, hand } = await ordinaryTurn(ctx, turn);
		if (round.drawnCard) throw new ConvexError('Play the card you drew');
		if (hand.cards.some((card) => canPlay(tableOf(round), card)))
			throw new ConvexError('You already have a playable card');
		const { drawn, playable, ...piles } = drawForTurn(round);
		const cards = [...hand.cards, ...drawn];
		// A pass counts toward an exhausted table only when nothing more could be drawn: no card was
		// drawn, or a 6 cover was drawn for until the cards ran out.
		const exhausted = !playable && (!drawn.length || round.mustCover);
		await ctx.db.patch('roundHands', hand._id, { cards });
		await commitTurn(
			ctx,
			round,
			{
				...piles,
				// A Seat that owes a 6 cover passes only when nothing more could be drawn, which waives it.
				currentSeatId: playable ? round.currentSeatId : nextSeatId(round),
				drawnCard: playable,
				mustCover: playable ? round.mustCover : false,
				handCounts: withCardCount(round, hand.seatId, cards.length),
				exhaustedPasses: exhausted ? round.exhaustedPasses + 1 : 0
			},
			{
				kind: 'draw',
				count: drawn.length,
				recycles: piles.recycles - round.recycles,
				passed: !playable,
				coverWaived: !playable && round.mustCover
			}
		);
		return null;
	}
});

// The target of a pending effect draws its cards, or what remains after recycling, then plays
// on unless the effect skips them. A zero-draw skip, such as an opening Ace, is a plain skip.
export const accept = mutation({
	args: turnArgs,
	returns: v.null(),
	handler: async (ctx, turn) => {
		const round = await currentTurn(ctx, turn);
		const { effect } = round;
		if (!effect) throw new ConvexError('No effect to accept');
		const hand = await currentHand(ctx, round);
		const { drawn, ...piles } = drawCards(round, effect.drawCount);
		const cards = [...hand.cards, ...drawn];
		await ctx.db.patch('roundHands', hand._id, { cards });
		await commitTurn(
			ctx,
			round,
			{
				...piles,
				effect: null,
				currentSeatId: effect.skip ? nextSeatId(round) : round.currentSeatId,
				handCounts: withCardCount(round, hand.seatId, cards.length)
			},
			{
				kind: 'accept',
				count: drawn.length,
				recycles: piles.recycles - round.recycles,
				skipped: effect.skip
			}
		);
		return null;
	}
});

// Under the cancellation rule, the target of a pending effect plays an Ace from hand instead of
// accepting. The Ace goes on top, the whole effect is dropped, and play passes onward.
export const cancel = mutation({
	args: { ...turnArgs, card: cardValidator },
	returns: v.null(),
	handler: async (ctx, { card, ...turn }) => {
		const round = await currentTurn(ctx, turn);
		if (round.rules.aceBehavior !== 'cancel') throw new ConvexError('Ace cancellation is off');
		if (!round.effect) throw new ConvexError('No effect to cancel');
		const hand = await currentHand(ctx, round);
		if (!cancelAces(round, hand.seatId, hand.cards).some((ace) => sameCard(ace, card)))
			throw new ConvexError('Cancel with an Ace from your hand');
		const cards = hand.cards.filter((held) => !sameCard(held, card));
		await ctx.db.patch('roundHands', hand._id, { cards });
		await commitTurn(
			ctx,
			round,
			{
				playedPile: [...round.playedPile, card],
				activeSuit: card.suit,
				effect: null,
				currentSeatId: nextSeatId(round),
				handCounts: withCardCount(round, hand.seatId, cards.length)
			},
			{ kind: 'cancel', card }
		);
		return null;
	}
});
