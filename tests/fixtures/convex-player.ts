import type { TestConvex } from 'convex-test';
import type schema from '../../src/convex/schema';

// Seed verified identity and a durable session; scenarios still use public commands and views.
// The username defaults to the email's local part and the avatar to the first choices; `profile: false` seeds an account from before
// Player Profiles existed.
export async function createPlayer(
	t: TestConvex<typeof schema>,
	email: string,
	{ profile = true } = {}
) {
	const subject = await t.run(async (ctx) => {
		const userId = await ctx.db.insert('users', {
			email,
			emailVerificationTime: 1,
			...(profile && {
				username: email.split('@')[0],
				avatar: { illustration: 'classic', color: 'sky' } as const
			})
		});
		const sessionId = await ctx.db.insert('authSessions', {
			userId,
			expirationTime: Date.now() + 100000
		});
		return `${userId}|${sessionId}`;
	});
	return t.withIdentity({ subject });
}
