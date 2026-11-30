// Temporary mock data until the Games list returns real Seat counts.

import { fnv1a } from '../../convex/profiles';

// A Game holds at most four Seats, matching the backend's limit.
export const mockSeatLimit = 4;

/** Mock taken-Seat count for a Game card until the Games list returns real counts. */
export function mockSeatCount(gameId: string) {
	// A stable hash, so a card's count never reshuffles while the list updates.
	return 1 + (fnv1a(gameId) % mockSeatLimit);
}
