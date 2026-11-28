/** Up to two initials from a username, or "?" when it is blank. */
export function initials(name: string) {
	return (
		name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((word) => [...word][0]!.toUpperCase())
			.join('') || '?'
	);
}
