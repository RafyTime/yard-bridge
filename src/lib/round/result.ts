// What the result sheet (#110) shows once a Round or its Game has ended: who it celebrates, every
// Seat's standing, and how far each score is toward the Score cutoff.
import * as m from '#lib/paraglide/messages.js';
import { list, seatOf, type Game, type Result, type Round, type Seat } from '#lib/round/copy.js';

type Outcome = {
	/** Null when nobody won, or when players share the win. */
	winner: Seat | null;
	title: string;
	detail: string;
};

export function outcomeOf(
	game: Game,
	{ number, recentMoves }: Pick<Round, 'number' | 'recentMoves'>,
	result: Result
): Outcome {
	const nobody = (title: string, detail: string): Outcome => ({ winner: null, title, detail });
	if (game.status === 'abandoned') return nobody(m.game_abandoned_title(), m.game_abandoned_hint());
	if (game.status === 'finished') {
		const champions = game.seats.filter((seat) => seat.rank === 1);
		const [winner] = champions;
		if (!winner || champions.length > 1)
			return nobody(
				m.game_over_shared({ names: list(champions.map((seat) => seat.username)) }),
				m.game_over_title()
			);
		const name = winner.username;
		// A Game that a removal finished left one player in play.
		const forfeit = recentMoves[0]?.event.kind === 'remove';
		return {
			winner,
			title: winner.id === game.viewerSeatId ? m.game_over_win_you() : m.game_over_win({ name }),
			detail: forfeit ? m.game_over_forfeit({ name }) : m.game_over_title()
		};
	}
	const { ending } = result;
	if (ending.kind === 'stopped')
		return nobody(m.round_result_stopped_title(), m.round_result_stopped());
	if (ending.kind === 'exhausted')
		return nobody(m.round_result_exhausted_title(), m.round_result_exhausted());
	const winner = seatOf(game, ending.seatId);
	const name = winner.username;
	const bridge = ending.kind === 'bridge';
	return winner.id === game.viewerSeatId
		? {
				winner,
				title: m.round_wins_you({ number }),
				detail: bridge ? m.round_result_bridge_you() : m.round_result_empty_you()
			}
		: {
				winner,
				title: m.round_wins({ name, number }),
				detail: bridge ? m.round_result_bridge({ name }) : m.round_result_empty({ name })
			};
}

/** A Seat and its hand in the last Round, which a Seat already out by then doesn't have. */
export type Standing = { seat: Seat; hand?: Result['hands'][number] };

/** Lowest score first and whoever crossed the cutoff last, or a finished Game's final ranking. */
export function standingsOf(game: Game, result: Result): Standing[] {
	if (game.status === 'finished')
		return game.seats
			.map((seat) => ({ seat, hand: result.hands.find((hand) => hand.seatId === seat.id) }))
			.toSorted((a, b) => (a.seat.rank ?? Infinity) - (b.seat.rank ?? Infinity) || 0);
	const crossed = ({ outcome }: Result['hands'][number]) => Number(outcome === 'crossed');
	return result.hands
		.toSorted((a, b) => crossed(a) - crossed(b) || a.score - b.score)
		.map((hand) => ({ seat: seatOf(game, hand.seatId), hand }));
}

/** A score `count` of the way (0 to 1) from before the Round to its result. `bar` and `earlier`
 * are percentages of the cutoff: the whole bar, and the part that was there before the Round. */
export function progressOf({ seat, hand }: Standing, cutoff: number, count: number) {
	const final = hand?.score ?? seat.score;
	const points = hand?.points ?? 0;
	// An exact hit scored the cutoff before it reset.
	const before = (hand?.outcome === 'reset' ? cutoff : final) - points;
	const score = count === 1 ? final : Math.round(before + points * count);
	const share = (value: number) => Math.min(100, Math.max(0, (value / cutoff) * 100));
	const zone: 'clear' | 'close' | 'over' =
		score > cutoff ? 'over' : score >= cutoff * 0.75 ? 'close' : 'clear';
	return { score, zone, bar: share(score), earlier: share(Math.min(before, score)) };
}

/** The vote's question, naming who would leave. */
export function questionOf(game: Game, result: Result) {
	const leaving = result.hands.filter((hand) => hand.outcome === 'crossed');
	const others = leaving
		.filter((hand) => hand.seatId !== game.viewerSeatId)
		.map((hand) => seatOf(game, hand.seatId).username);
	return others.length < leaving.length
		? m.round_decision_question_you({ names: list([m.round_decision_you(), ...others]) })
		: m.round_decision_question({ names: list(others), count: others.length });
}
