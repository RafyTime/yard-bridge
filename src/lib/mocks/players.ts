// Temporary mock data until the Games list returns real Seat counts.

// FNV-1a: a small, stable string hash, so a card's count never reshuffles while the list updates.
function hash(id: string) {
	let value = 0x811c9dc5;
	for (let index = 0; index < id.length; index++) {
		value ^= id.charCodeAt(index);
		value = Math.imul(value, 0x01000193);
	}
	return value >>> 0;
}

// A Game holds at most four Seats, matching the backend's limit.
export const mockSeatLimit = 4;

/** Mock taken-Seat count for a Game card until the Games list returns real counts. */
export function mockSeatCount(gameId: string) {
	return 1 + (hash(gameId) % mockSeatLimit);
}
