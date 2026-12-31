// The Round table's bottom sheet on phones, as the hand (#94) and the Round's result (#110) share
// it. One position runs through its heights and each panel draws itself from it, so drags, taps and
// automatic changes look the same.
import { cubicOut } from 'svelte/easing';
import { Tween } from 'svelte/motion';
import { still } from '#lib/round/motion.js';
import { positionOf, startDrag, tapLevel, type Level } from '#lib/round/sheet-levels.js';

export class Sheet {
	level = $state<Level>('compact');
	dragging = $state(false);
	readonly #position: Tween<number>;
	/** From 0 at the lowest height, through 1 when compact, to 2 when expanded. */
	readonly position = $derived.by(() => this.#position.current);
	/** How far past compact it is, from 0 to 1. */
	readonly open = $derived(Math.max(0, this.position - 1));
	/** How much of the compact height shows, from 0 to 1. */
	readonly shown = $derived(Math.min(1, this.position));
	readonly resting = $derived.by(
		() => !this.dragging && this.#position.current === this.#position.target
	);
	readonly #heights: () => Record<Level, number>;
	#press: { id: number; y: number; at: number } | null = null;
	#drag: ReturnType<typeof startDrag> | null = null;
	#dragged = false;
	#raised: Level | null = null;

	/** `heights` is measured as each drag starts; only the differences between them matter. */
	constructor(level: Level, heights: () => Record<Level, number>) {
		this.level = level;
		this.#position = new Tween(positionOf(level), { duration: 220, easing: cubicOut });
		this.#heights = heights;
	}

	settle(next: Level, instant = still()) {
		this.level = next;
		void this.#position.set(positionOf(next), instant ? { duration: 0 } : undefined);
	}

	toggle = () => this.settle(tapLevel(this.level));

	/** Where a drag under way ends instead of the lowest height, or null to end wherever it is let go. */
	raise(level: Level | null) {
		this.#raised = level;
	}

	/** Drops a drag under way, for when the sheet itself goes. */
	drop() {
		this.dragging = false;
		this.#drag = this.#press = null;
	}

	down = (event: PointerEvent & { currentTarget: HTMLElement }) => {
		if (this.#drag || !event.isPrimary || event.button) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		this.#press = { id: event.pointerId, y: event.clientY, at: event.timeStamp };
		this.#dragged = false;
	};

	move = (event: PointerEvent) => {
		if (this.#press?.id !== event.pointerId) return;
		if (!this.#drag) {
			// Smaller movements are still a tap.
			if (Math.abs(event.clientY - this.#press.y) < 6) return;
			this.#drag = startDrag({
				level: this.level,
				position: this.position,
				heights: this.#heights(),
				...this.#press
			});
			this.#raised = null;
			this.dragging = this.#dragged = true;
		}
		void this.#position.set(this.#drag.move(event.clientY, event.timeStamp), { duration: 0 });
	};

	/** For both `pointerup` and `pointercancel`. */
	up = (event: PointerEvent) => {
		if (this.#press?.id !== event.pointerId) return;
		this.#press = null;
		if (!this.#drag) return;
		const next =
			event.type === 'pointercancel' ? this.#drag.cancel() : this.#drag.release(event.timeStamp);
		this.#drag = null;
		this.dragging = false;
		this.settle(next === 'lowest' && this.#raised ? this.#raised : next);
	};

	/** The click on whatever `down` listens on. */
	tap = (event: MouseEvent) => {
		// A drag ends in a click too; a key press, which has no click count, never does.
		if (this.#dragged && event.detail) return void (this.#dragged = false);
		this.toggle();
	};
}
