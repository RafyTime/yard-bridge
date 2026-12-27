// The heights of the phone hand sheet (#94), and how turns, taps and drags move between them.

/** Lowest shows the status title only, and is only ever reached by dragging. */
const levels = ['lowest', 'compact', 'expanded'] as const;
export type Level = (typeof levels)[number];
/** The sheet's place among its heights, from 0 at the lowest to 2 when expanded. */
export const positionOf = (level: Level) => levels.indexOf(level);

/** The height for a new turn, hand or screen width. `fits` means expanding covers no last move. */
export function automaticLevel(level: Level, { isTurn, fits }: { isTurn: boolean; fits: boolean }) {
	if (isTurn) return fits ? 'expanded' : 'compact';
	return level === 'lowest' ? 'lowest' : 'compact';
}

export const tapLevel = (level: Level): Level => (level === 'compact' ? 'expanded' : 'compact');

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
// Finger speed, in pixels per millisecond, that makes a drag a flick.
const flick = 0.35;
// A finger that hasn't moved for this long, in milliseconds, has stopped.
const rested = 80;

/** Follows one drag of the handle, from the `position` it started at. */
export function startDrag({
	level,
	position,
	heights,
	y,
	at
}: {
	level: Level;
	position: number;
	heights: Record<Level, number>;
	y: number;
	at: number;
}) {
	const { lowest, compact, expanded } = heights;
	// One swipe down from expanded stops at compact, so nobody lands on the lowest by accident.
	const low = level === 'expanded' ? 1 : 0;
	const from =
		position < 1
			? lowest + (compact - lowest) * position
			: compact + (expanded - compact) * (position - 1);
	let current = position;
	let last = { y, at };
	let speed = 0;
	const settle = (round: (position: number) => number) => levels[round(current)];
	return {
		/** The position under a finger at `next`. */
		move(next: number, time: number) {
			speed = (speed + (last.y - next) / Math.max(time - last.at, 1)) / 2;
			last = { y: next, at: time };
			const height = from + y - next;
			current = clamp(
				height < compact
					? (height - lowest) / (compact - lowest)
					: 1 + (height - compact) / (expanded - compact),
				low,
				2
			);
			return current;
		},
		/** The height a finger lifted at `time` leaves the sheet at. */
		release(time: number) {
			if (time - last.at > rested || Math.abs(speed) < flick) return settle(Math.round);
			// The next height from where the drag began, or the nearest one when the finger went further.
			const next = positionOf(level) + 1;
			return settle(
				speed > 0 ? (at) => Math.max(Math.round(at), Math.min(Math.ceil(at), next)) : Math.floor
			);
		},
		/** The height when the system takes the gesture over. */
		cancel: () => settle(Math.round)
	};
}
