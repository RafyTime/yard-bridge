import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { authTables } from '@convex-dev/auth/server';
import { storedRulesValidator } from './rules';
import { cardValidator, effectValidator, openingValidator, suitValidator } from './cards';
import { recentMoveValidator } from './roundEvents';
import { finishValidator, roundResultValidator } from './roundScoring';
import { avatarValidator } from './profiles';

export default defineSchema({
	...authTables,
	// The Player Profile lives on the account. Optional because Convex Auth inserts the user before
	// `initializeProfile` fills it, and accounts from before Player Profiles have none until they sign
	// in again or the backfill runs; views show `profileOf`'s stable default meanwhile.
	users: defineTable({
		...authTables.users.validator.fields,
		username: v.optional(v.string()),
		avatar: v.optional(avatarValidator)
	})
		.index('email', ['email'])
		.index('phone', ['phone']),
	games: defineTable({
		name: v.string(),
		hostId: v.id('users'),
		status: v.union(
			v.literal('lobby'),
			v.literal('active'),
			v.literal('finished'),
			v.literal('abandoned')
		),
		rules: storedRulesValidator,
		version: v.number(),
		// Seats still in play that voted to abandon the Game. One refusal, or a change in who is
		// still in play, clears it; once every Seat still in play has voted, the Game is abandoned.
		abandonVotes: v.optional(v.array(v.id('seats')))
	}),
	rounds: defineTable({
		gameId: v.id('games'),
		number: v.number(),
		rules: storedRulesValidator,
		drawPile: v.array(cardValidator),
		playedPile: v.array(cardValidator),
		starterSeatId: v.id('seats'),
		currentSeatId: v.id('seats'),
		activeSuit: v.union(suitValidator, v.null()),
		opening: openingValidator,
		effect: v.union(effectValidator, v.null()),
		// A Draw that found a playable card leaves it here until the current Seat plays it.
		drawnCard: v.union(cardValidator, v.null()),
		// The current Seat placed the top 6 and must cover it before play passes.
		mustCover: v.boolean(),
		// Counts recycles of the played pile; scoring applies the multiplier after the first.
		recycles: v.number(),
		// Increases with every accepted turn command so stale or repeated moves cannot commit.
		version: v.number(),
		handCounts: v.array(v.object({ seatId: v.id('seats'), cardCount: v.number() })),
		// The Finish that ends the Round once its Pending effect resolves, with the Jacks that ended
		// its Batch when it emptied the hand.
		finish: v.optional(finishValidator),
		// Consecutive passes with nothing left to draw or recycle; the Round ends once every Seat has.
		exhaustedPasses: v.number(),
		// Set once the Round ends; every later turn command is rejected.
		result: v.union(roundResultValidator, v.null()),
		// Set when a Seat crossed the Score cutoff and two or more remain: the remaining Seats that
		// voted to continue. The decision stays open until all of them have; a vote to stop clears it.
		continueVotes: v.optional(v.array(v.id('seats')))
	}).index('by_gameId', ['gameId']),
	roundHands: defineTable({
		roundId: v.id('rounds'),
		seatId: v.id('seats'),
		cards: v.array(cardValidator)
	}).index('by_roundId_and_seatId', ['roundId', 'seatId']),
	// One public event per accepted Round command, saved with the move it describes.
	roundEvents: defineTable({
		roundId: v.id('rounds'),
		...recentMoveValidator.fields
	}).index('by_roundId_and_version', ['roundId', 'version']),
	savedRules: defineTable({
		ownerId: v.id('users'),
		name: v.string(),
		rules: storedRulesValidator
	}).index('by_ownerId', ['ownerId']),
	seats: defineTable({
		gameId: v.id('games'),
		userId: v.id('users'),
		score: v.number(),
		ready: v.boolean(),
		// The Round whose loss Eliminated this Seat, once the remaining Seats chose to continue.
		eliminatedInRound: v.optional(v.number()),
		// The Round in which the Host removed this Seat from the Game. Unlike an Eliminated player, a
		// removed one is unranked.
		removedInRound: v.optional(v.number())
	})
		.index('by_userId', ['userId'])
		.index('by_gameId', ['gameId'])
		.index('by_gameId_and_userId', ['gameId', 'userId']),
	invitations: defineTable({ gameId: v.id('games'), token: v.string() })
		.index('by_gameId', ['gameId'])
		.index('by_token', ['token']),
	seatRequests: defineTable({
		gameId: v.id('games'),
		userId: v.id('users'),
		// Legacy: sign-in email is no longer shared with the Host. `initializeProfiles` clears it;
		// drop the field once deployments have run it.
		email: v.optional(v.string()),
		status: v.union(v.literal('pending'), v.literal('rejected'))
	})
		.index('by_gameId', ['gameId'])
		.index('by_gameId_and_userId', ['gameId', 'userId'])
		.index('by_gameId_and_status', ['gameId', 'status']),
	// Temporary shared data for the foundation connection check.
	smokeCounters: defineTable({
		name: v.literal('foundation'),
		value: v.number()
	}).index('by_name', ['name'])
});
