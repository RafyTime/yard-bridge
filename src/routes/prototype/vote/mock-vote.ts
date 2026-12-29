// PROTOTYPE (#110): a scored Round whose vote to continue is open, in memory only. A Game of two
// never votes (its loss ends the Game), so the smallest table here is three.
import { defaultRules } from '../../../convex/rules';
import type { Card } from '../../../convex/cards';
import type { Game, Round, SeatId } from '#lib/round/copy.js';

export const choices = {
	panel: ['today', 'breakdown', 'short', 'both', 'named'],
	viewer: ['vote', 'voted', 'crossed', 'watching'],
	leaving: ['1', '2'],
	names: ['short', 'long']
} as const;
export type Settings = { -readonly [K in keyof typeof choices]: (typeof choices)[K][number] };

export function readSettings(search: string): Settings {
	const params = new URLSearchParams(search);
	const read = <T extends string>(key: string, options: readonly T[]) =>
		options.find((option) => option === params.get(key)) ?? options[0];
	return {
		panel: read('panel', choices.panel),
		viewer: read('viewer', choices.viewer),
		leaving: read('leaving', choices.leaving),
		names: read('names', choices.names)
	};
}

const ids = {
	me: 'seat-me' as SeatId,
	mila: 'seat-mila' as SeatId,
	dasha: 'seat-dasha' as SeatId,
	oleh: 'seat-oleh' as SeatId
};
const cards = (...list: [Card['rank'], Card['suit']][]) =>
	list.map(([rank, suit]): Card => ({ rank, suit }));

export function mockVote({ viewer, leaving, names }: Settings, ended: boolean) {
	const long = names === 'long';
	// Leo is the viewer, Mila wins the Round and always stays.
	const two = leaving === '2';
	const crossed = (id: SeatId) =>
		id === ids.dasha
			? viewer !== 'crossed' || two
			: id === ids.oleh
				? two && viewer !== 'crossed'
				: id === ids.me && viewer === 'crossed';
	const watching = viewer === 'watching';
	// Two voters must remain, so two leaving or a player already out needs a fourth Seat.
	const fourth = two || watching;
	const hand = (id: SeatId, before: number, points: number, held: Card[]) => ({
		seatId: id,
		cards: held,
		finishBonus: 0,
		points,
		score: before + points,
		...(crossed(id) && { outcome: 'crossed' as const })
	});
	const hands = [
		...(watching
			? []
			: [
					hand(
						ids.me,
						viewer === 'crossed' ? 185 : 105,
						35,
						cards(['K', 'hearts'], ['10', 'clubs'], ['A', 'spades'])
					)
				]),
		hand(ids.mila, 60, 0, []),
		hand(
			ids.dasha,
			crossed(ids.dasha) ? 160 : 40,
			65,
			cards(['Q', 'spades'], ['A', 'diamonds'], ['8', 'clubs'], ['7', 'hearts'])
		),
		...(fourth ? [hand(ids.oleh, crossed(ids.oleh) ? 190 : 90, 20, cards(['J', 'clubs']))] : [])
	];
	const remaining = hands.filter((item) => !item.outcome).map((item) => item.seatId);
	const seat = (id: SeatId, username: string) => ({
		id,
		username,
		isHost: id === ids.mila,
		score: hands.find((item) => item.seatId === id)?.score ?? 214,
		ready: true,
		eliminatedInRound: id === ids.me && watching ? 4 : null,
		removedInRound: null,
		rank: null
	});
	const game: Game = {
		id: 'game-prototype' as Game['id'],
		name: 'Prototype',
		status: 'active',
		rules: { ...defaultRules },
		version: 0,
		isHost: false,
		viewerSeatId: ids.me,
		canStart: false,
		abandonVotes: [],
		seats: [
			{ ...seat(ids.me, 'Leo'), avatar: { illustration: 'cap', color: 'sky' } },
			{
				...seat(ids.mila, long ? 'Mila-Oleksandra Kovalen' : 'Mila'),
				avatar: { illustration: 'bun', color: 'rose' }
			},
			{
				...seat(ids.dasha, long ? 'Dasha Shevchenko-Bondar' : 'Dasha'),
				avatar: { illustration: 'bob', color: 'mint' }
			},
			...(fourth
				? [{ ...seat(ids.oleh, 'Oleh'), avatar: { illustration: 'cap', color: 'mint' } as const }]
				: [])
		]
	};
	const topCard: Card = { rank: '9', suit: 'hearts' };
	const table: Round = {
		id: 'round-prototype' as Round['id'],
		version: 30,
		number: 6,
		currentSeatId: ids.mila,
		hand: [],
		playable: [],
		canDraw: false,
		cancelWith: [],
		mustPlayDrawn: false,
		mustCover: false,
		drawnCard: null,
		effect: null,
		topCard,
		activeSuit: topCard.suit,
		drawCount: 12,
		starterSeatId: ids.mila,
		opening: { kind: 'none' },
		openingEffects: false,
		seats: hands.map((item) => ({ seatId: item.seatId, cardCount: item.cards.length })),
		recentMoves: [
			{
				version: 30,
				seatId: ids.mila,
				event: { kind: 'play', cards: [topCard], activeSuit: topCard.suit }
			}
		],
		result: { ending: { kind: 'emptyHand', seatId: ids.mila }, multiplier: 1, hands },
		// A vote to end closes the decision; the finished Game's ranking isn't part of this.
		decision: ended ? null : { remaining, votes: viewer === 'voted' ? [ids.me] : [] }
	};
	return { game, table };
}
