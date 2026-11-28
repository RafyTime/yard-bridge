import type { Id } from './_generated/dataModel';

type RankedSeat = { _id: Id<'seats'>; score: number; eliminatedInRound?: number };

// Seats still in play when the Game ends form the last elimination wave.
const wave = (seat: RankedSeat) => seat.eliminatedInRound ?? Infinity;

const outranks = (seat: RankedSeat, other: RankedSeat) =>
	wave(seat) > wave(other) || (wave(seat) === wave(other) && seat.score < other.score);

// The final rank of each Seat once a Game ends. Seats still in play outrank Eliminated players,
// later eliminations outrank earlier ones, and lower scores rank higher within one wave. Ties
// share a rank, so two Seats tied for second are both 2 and the next is 4.
export function finalRanks(seats: readonly RankedSeat[]) {
	return new Map(
		seats.map((seat) => [seat._id, 1 + seats.filter((other) => outranks(other, seat)).length])
	);
}
