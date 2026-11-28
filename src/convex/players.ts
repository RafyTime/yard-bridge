import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requirePlayer } from './access';
import { avatarValidator, checkUsername, randomAvatar, randomUsername } from './profiles';

/** The public Player Profile of an account; never includes the sign-in email. */
export function profileOf(user: Doc<'users'>) {
	if (user.username === undefined || user.avatar === undefined)
		throw new ConvexError('Player Profile missing');
	return { username: user.username, avatar: user.avatar };
}

/** Return-validator fields for views that show a Player Profile. */
export const profileFields = { username: v.string(), avatar: avatarValidator };

/** Assigns the default Player Profile to an account that has none; later calls keep it. */
export async function initializeProfile(ctx: MutationCtx, userId: Id<'users'>) {
	const user = await ctx.db.get('users', userId);
	if (!user) throw new Error(`User ${userId} not found`);
	if (user.username !== undefined && user.avatar !== undefined) return;
	await ctx.db.patch('users', userId, {
		username: user.username ?? randomUsername(),
		avatar: user.avatar ?? randomAvatar()
	});
}

export const viewer = query({
	args: {},
	returns: v.object({ id: v.id('users'), email: v.string(), ...profileFields }),
	handler: async (ctx) => {
		const player = await requirePlayer(ctx);
		return { id: player.id, email: player.email, ...profileOf(player.user) };
	}
});

export const setUsername = mutation({
	args: { username: v.string() },
	returns: v.null(),
	handler: async (ctx, args) => {
		const player = await requirePlayer(ctx);
		const check = checkUsername(args.username);
		if (!check.ok) throw new ConvexError('Invalid username');
		await ctx.db.patch('users', player.id, { username: check.username });
		return null;
	}
});

export const setAvatar = mutation({
	args: { avatar: avatarValidator },
	returns: v.null(),
	handler: async (ctx, { avatar }) => {
		const player = await requirePlayer(ctx);
		await ctx.db.patch('users', player.id, { avatar });
		return null;
	}
});

export const initializeAccount = internalMutation({
	args: { userId: v.id('users') },
	returns: v.null(),
	handler: async (ctx, { userId }) => {
		await initializeProfile(ctx, userId);
		return null;
	}
});

// New accounts get their profile at sign-in. Run once per deployment for accounts created before
// Player Profiles: `bunx convex run players:initializeProfiles`. It also clears the sign-in
// email that older Seat requests stored for the Host.
export const initializeProfiles = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		for await (const user of ctx.db.query('users'))
			if (user.username === undefined || user.avatar === undefined)
				await initializeProfile(ctx, user._id);
		for await (const request of ctx.db.query('seatRequests'))
			if (request.email !== undefined)
				await ctx.db.patch('seatRequests', request._id, { email: undefined });
		return null;
	}
});
