import type { Id } from './_generated/dataModel';

type RankedSeat = { _id: Id<'seats'>; score: number; eliminatedInRound?: number };

// The Round a Seat left play in; Seats still in play when the Game ends left it last.
const eliminationRound = (seat: RankedSeat) => seat.eliminatedInRound ?? Infinity;

const outranks = (seat: RankedSeat, other: RankedSeat) =>
	eliminationRound(seat) > eliminationRound(other) ||
	(eliminationRound(seat) === eliminationRound(other) && seat.score < other.score);

// The final rank of each Seat once a Game ends. Seats still in play outrank Eliminated players,
// later eliminations outrank earlier ones, and lower scores rank higher within one wave. Ties
// share a rank, so two Seats tied for second are both 2 and the next is 4.
export function finalRanks(seats: readonly RankedSeat[]) {
	return new Map(
		seats.map((seat) => [seat._id, 1 + seats.filter((other) => outranks(other, seat)).length])
	);
}
