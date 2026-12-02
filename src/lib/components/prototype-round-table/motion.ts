// PROTOTYPE (#48): cards fly from the hand to the pile. The global reduced-motion rule in
// layout.css flattens these CSS animations, so no separate setting is needed.
import { cubicOut } from 'svelte/easing';
import { crossfade, scale } from 'svelte/transition';

export const [send, receive] = crossfade({
	duration: 320,
	easing: cubicOut,
	fallback: (node) => scale(node, { start: 0.85, duration: 200 })
});
