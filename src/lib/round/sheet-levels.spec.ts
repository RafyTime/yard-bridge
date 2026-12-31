import { describe, expect, it } from 'vite-plus/test';
import { automaticLevel, startDrag, tapLevel, type Level } from './sheet-levels';

describe('automaticLevel', () => {
	it.each<[string, Level, { isTurn: boolean; fits: boolean }, Level]>([
		['your turn expands it', 'compact', { isTurn: true, fits: true }, 'expanded'],
		['your turn without room is compact', 'expanded', { isTurn: true, fits: false }, 'compact'],
		['another turn makes it compact', 'expanded', { isTurn: false, fits: true }, 'compact'],
		['another turn leaves the lowest height', 'lowest', { isTurn: false, fits: true }, 'lowest'],
		['your turn raises the lowest height', 'lowest', { isTurn: true, fits: false }, 'compact']
	])('%s', (_, level, turn, expected) => {
		expect(automaticLevel(level, turn)).toBe(expected);
	});
});

describe('tapLevel', () => {
	it('switches between compact and expanded, and raises the lowest height to compact', () => {
		expect(tapLevel('compact')).toBe('expanded');
		expect(tapLevel('expanded')).toBe('compact');
		expect(tapLevel('lowest')).toBe('compact');
	});
});

describe('startDrag', () => {
	const heights = { lowest: 0, compact: 100, expanded: 300 };
	const position = { lowest: 0, compact: 1, expanded: 2 };
	// Drags from `level` through `[y, time]` points, then lifts the finger at `end`.
	function drag(level: Level, points: [number, number][], end: number) {
		const started = startDrag({ level, position: position[level], heights, y: 500, at: 0 });
		const positions = points.map(([y, at]) => started.move(y, at));
		return { positions, level: started.release(end) };
	}

	it('follows the finger between the heights', () => {
		expect(drag('compact', [[400, 500]], 1000).positions).toEqual([1.5]);
		expect(drag('compact', [[550, 500]], 1000).positions).toEqual([0.5]);
		expect(drag('compact', [[0, 500]], 1000).positions).toEqual([2]);
	});

	it('settles a slow drag at the nearest height', () => {
		expect(drag('compact', [[420, 1000]], 1010).level).toBe('compact');
		expect(drag('compact', [[380, 1000]], 1010).level).toBe('expanded');
		expect(drag('compact', [[560, 1000]], 1010).level).toBe('lowest');
	});

	it('takes a flick to the next height', () => {
		expect(drag('compact', [[470, 30]], 35).level).toBe('expanded');
		expect(drag('compact', [[530, 30]], 35).level).toBe('lowest');
		expect(drag('lowest', [[470, 30]], 35).level).toBe('compact');
	});

	it('takes a flick one height only, however long, while a slow drag can go further', () => {
		expect(drag('lowest', [[380, 60]], 65).level).toBe('compact');
		expect(drag('lowest', [[250, 60]], 65).level).toBe('compact');
		expect(drag('lowest', [[250, 1000]], 1010).level).toBe('expanded');
	});

	it('stops one swipe down from expanded at compact', () => {
		const long = drag('expanded', [[900, 60]], 65);
		expect(long.positions).toEqual([1]);
		expect(long.level).toBe('compact');
	});

	it('is no flick once the finger has rested', () => {
		expect(drag('compact', [[470, 30]], 400).level).toBe('compact');
	});

	it('settles at the nearest height when the system takes the gesture', () => {
		const started = startDrag({ level: 'compact', position: 1, heights, y: 500, at: 0 });
		started.move(470, 30);
		expect(started.cancel()).toBe('compact');
	});
});
