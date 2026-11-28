import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalMutation, mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { getUser, requirePlayer } from './access';
import {
	avatarValidator,
	checkUsername,
	profileFields,
	profileOf,
	randomAvatar,
	randomUsername
} from './profiles';

/** Assigns the default Player Profile to an account that has none; later calls keep it. */
export async function initializeProfile(ctx: MutationCtx, userId: Id<'users'>) {
	const user = await getUser(ctx, userId);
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
		return { id: player._id, email: player.email, ...profileOf(player) };
	}
});

export const setUsername = mutation({
	args: { username: v.string() },
	returns: v.null(),
	handler: async (ctx, args) => {
		const player = await requirePlayer(ctx);
		const check = checkUsername(args.username);
		if (!check.ok) throw new ConvexError('Invalid username');
		await ctx.db.patch('users', player._id, { username: check.username });
		return null;
	}
});

export const setAvatar = mutation({
	args: { avatar: avatarValidator },
	returns: v.null(),
	handler: async (ctx, { avatar }) => {
		const player = await requirePlayer(ctx);
		await ctx.db.patch('users', player._id, { avatar });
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
// email that older Seat requests stored for the Host. Each run handles one page, then schedules
// the next, so no transaction reads a whole table.
const backfillBatch = 100;

export const initializeProfiles = internalMutation({
	args: {
		table: v.optional(v.union(v.literal('users'), v.literal('seatRequests'))),
		cursor: v.optional(v.union(v.string(), v.null()))
	},
	returns: v.null(),
	handler: async (ctx, { table = 'users', cursor = null }) => {
		const options = { numItems: backfillBatch, cursor };
		let next;
		if (table === 'users') {
			next = await ctx.db.query('users').paginate(options);
			for (const user of next.page)
				if (user.username === undefined || user.avatar === undefined)
					await initializeProfile(ctx, user._id);
		} else {
			next = await ctx.db.query('seatRequests').paginate(options);
			for (const request of next.page)
				if (request.email !== undefined)
					await ctx.db.patch('seatRequests', request._id, { email: undefined });
		}
		if (!next.isDone)
			await ctx.scheduler.runAfter(0, internal.players.initializeProfiles, {
				table,
				cursor: next.continueCursor
			});
		else if (table === 'users')
			await ctx.scheduler.runAfter(0, internal.players.initializeProfiles, {
				table: 'seatRequests'
			});
		return null;
	}
});
