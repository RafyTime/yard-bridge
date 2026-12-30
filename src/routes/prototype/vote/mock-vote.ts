// PROTOTYPE (#110): a scored Round whose vote to continue is open, in memory only. A Game of two
// never votes (its loss ends the Game), so the smallest table here is three.
import { defaultRules } from '../../../convex/rules';
import type { Card } from '../../../convex/cards';
import { finalRanks } from '../../../convex/gameRanking';
import type { Game, Round, SeatId } from '#lib/round/copy.js';

export const choices = {
	panel: ['sheet', 'today', 'breakdown', 'short', 'both', 'named'],
	// How the Round ended: a vote, Mila's win, yours with a Finish bonus, an exact cutoff hit, or the
	// whole Game with only one player left.
	scene: ['vote', 'win', 'youwin', 'reset', 'gamewin', 'gameyouwin'],
	look: ['glow', 'suits', 'dim', 'off'],
	opens: ['scores', 'winner'],
	host: ['no', 'yes'],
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
		scene: read('scene', choices.scene),
		look: read('look', choices.look),
		opens: read('opens', choices.opens),
		host: read('host', choices.host),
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

/** `playing` is the moment before the last card; `agreed` is after everyone voted to continue. */
export type Phase = 'playing' | 'result' | 'agreed' | 'ended';

export function mockVote({ scene, host, viewer, leaving, names }: Settings, at: Phase) {
	const over = scene === 'gamewin' || scene === 'gameyouwin';
	const phase = over && at !== 'playing' ? 'ended' : at;
	const voting = scene === 'vote';
	const youWin = scene === 'youwin' || scene === 'gameyouwin';
	const long = names === 'long';
	// Leo is the viewer, Mila wins the Round and always stays.
	const two = leaving === '2';
	const crossed = (id: SeatId) =>
		over
			? id === (youWin ? ids.mila : ids.me)
			: voting &&
				(id === ids.dasha
					? viewer !== 'crossed' || two
					: id === ids.oleh
						? two && viewer !== 'crossed'
						: id === ids.me && viewer === 'crossed');
	const watching = voting && viewer === 'watching';
	// Two voters must remain, so two leaving or a player already out needs a fourth Seat.
	const fourth = two || watching || over;
	const hand = (id: SeatId, before: number, points: number, held: Card[]) => ({
		seatId: id,
		cards: held,
		finishBonus: 0,
		points,
		score: before + points,
		...(crossed(id) && { outcome: 'crossed' as const }),
		// Dasha lands exactly on the cutoff.
		...(scene === 'reset' && id === ids.dasha && { outcome: 'reset' as const, score: 0 })
	});
	const hands = [
		...(watching
			? []
			: [
					youWin
						? { ...hand(ids.me, 105, -20, []), finishBonus: 20 }
						: hand(
								ids.me,
								crossed(ids.me) ? 185 : 105,
								35,
								cards(['K', 'hearts'], ['10', 'clubs'], ['A', 'spades'])
							)
				]),
		youWin
			? hand(ids.mila, over ? 185 : 60, 25, cards(['K', 'clubs'], ['A', 'hearts']))
			: hand(ids.mila, 60, 0, []),
		// Dasha and Oleh went out earlier when the Game comes down to two.
		...(over
			? []
			: [
					hand(
						ids.dasha,
						crossed(ids.dasha) ? 160 : scene === 'reset' ? 135 : 40,
						65,
						cards(['Q', 'spades'], ['A', 'diamonds'], ['8', 'clubs'], ['7', 'hearts'])
					)
				]),
		...(fourth && !over
			? [hand(ids.oleh, crossed(ids.oleh) ? 190 : 90, 20, cards(['J', 'clubs']))]
			: [])
	];
	const remaining = hands.filter((item) => !item.outcome).map((item) => item.seatId);
	const scoreOf = (id: SeatId) =>
		hands.find((item) => item.seatId === id)?.score ?? (id === ids.oleh ? 231 : 214);
	const outIn = (id: SeatId) => {
		if (over && (id === ids.dasha || id === ids.oleh)) return id === ids.dasha ? 3 : 5;
		if (id === ids.me && watching) return 4;
		return phase === 'agreed' && crossed(id) ? 6 : null;
	};
	const ranks = finalRanks(
		[ids.me, ids.mila, ids.dasha, ...(fourth ? [ids.oleh] : [])].map((id) => ({
			_id: id,
			score: scoreOf(id),
			eliminatedInRound: outIn(id) ?? undefined
		}))
	);
	const seat = (id: SeatId, username: string) => ({
		id,
		username,
		isHost: id === (host === 'yes' ? ids.me : ids.mila),
		score: scoreOf(id),
		ready: true,
		eliminatedInRound: outIn(id),
		removedInRound: null,
		rank: phase === 'ended' ? (ranks.get(id) ?? null) : null
	});
	const game: Game = {
		id: 'game-prototype' as Game['id'],
		name: 'Prototype',
		status: phase === 'ended' ? 'finished' : 'active',
		rules: { ...defaultRules },
		version: 0,
		isHost: host === 'yes',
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
	const playing = phase === 'playing';
	const last: Card = { rank: youWin ? 'J' : '9', suit: 'hearts' };
	const topCard: Card = playing ? { rank: '10', suit: 'hearts' } : last;
	const finisher = youWin ? ids.me : ids.mila;
	const held = youWin ? [last] : (hands.find((item) => item.seatId === ids.me)?.cards ?? []);
	const table: Round = {
		id: 'round-prototype' as Round['id'],
		version: playing ? 29 : 30,
		number: 6,
		currentSeatId: finisher,
		hand: playing ? held : [],
		playable: playing && youWin ? held : [],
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
		seats: hands.map((item) => ({
			seatId: item.seatId,
			cardCount: item.cards.length || (playing ? 1 : 0)
		})),
		recentMoves: [
			{
				version: playing ? 29 : 30,
				seatId: playing ? ids.dasha : finisher,
				event: { kind: 'play', cards: [topCard], activeSuit: topCard.suit }
			}
		],
		result: playing
			? null
			: { ending: { kind: 'emptyHand', seatId: finisher }, multiplier: 1, hands },
		// A vote to end closes the decision; the finished Game's ranking isn't part of this.
		decision:
			!voting || phase !== 'result'
				? null
				: { remaining, votes: viewer === 'voted' ? [ids.me] : [] }
	};
	return { game, table };
}
