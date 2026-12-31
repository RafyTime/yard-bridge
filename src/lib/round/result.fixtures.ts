// Builds the Games and Rounds that the result tests describe. Rafy is the viewer. Convex brands its
// ids, so made-up ones need an assertion.
import type { Card } from '../../convex/cards';
import { defaultRules } from '../../convex/rules';
import type { Game, Result, Round, SeatId } from '#lib/round/copy.js';

export type Hand = Result['hands'][number];
type Seat = Game['seats'][number];
export const id = (name: string) => name.toLowerCase() as SeatId;

export const seat = (username: string, extra: Partial<Seat> = {}): Seat => ({
	id: id(username),
	username,
	avatar: { illustration: 'cap', color: 'sky' },
	isHost: false,
	score: 0,
	ready: true,
	eliminatedInRound: null,
	removedInRound: null,
	rank: null,
	...extra
});
export const game = (seats: Seat[], status: Game['status'] = 'active'): Game => ({
	id: 'game' as Game['id'],
	name: 'Table',
	status,
	rules: defaultRules,
	version: 1,
	isHost: false,
	viewerSeatId: id('Rafy'),
	canStart: false,
	abandonVotes: [],
	seats
});
export const hand = (
	name: string,
	points: number,
	score: number,
	outcome?: Hand['outcome']
): Hand => ({
	seatId: id(name),
	cards: [],
	finishBonus: 0,
	points,
	score,
	outcome
});
export const result = (hands: Hand[], ending: Result['ending']): Result => ({
	ending,
	multiplier: 1,
	hands
});
const nineOfHearts: Card = { rank: '9', suit: 'hearts' };
const play: Event = {
	kind: 'play',
	cards: [nineOfHearts],
	activeSuit: 'hearts'
};
type Event = Round['recentMoves'][number]['event'];
/** A finished Round, whose last move was `event`. */
export const round = (event: Event = play, extra: Partial<Round> = {}): Round => ({
	id: 'round' as Round['id'],
	number: 6,
	version: 1,
	hand: [],
	playable: [],
	canDraw: false,
	cancelWith: [],
	drawnCard: null,
	mustPlayDrawn: false,
	topCard: nineOfHearts,
	drawCount: 12,
	starterSeatId: id('Rafy'),
	currentSeatId: id('Rafy'),
	activeSuit: 'hearts',
	mustCover: false,
	opening: { kind: 'none' },
	effect: null,
	openingEffects: false,
	seats: [],
	recentMoves: [{ version: 1, seatId: id('Rafy'), event }],
	result: null,
	decision: null,
	...extra
});
