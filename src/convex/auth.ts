import { convexAuth } from '@convex-dev/auth/server';
import { internal } from './_generated/api';
import { emailCode } from './emailCode';

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
	providers: [emailCode],
	// Convex Auth defaults to 10 failed codes per email, refilling one every 6 minutes
	// (240 guesses a day). For a 6-digit code we halve that; a correct code resets it.
	signIn: { maxFailedAttempsPerHour: 5 },
	callbacks: {
		// Every sign-in fills a missing Player Profile, so players never have to choose one first.
		async afterUserCreatedOrUpdated(ctx, { userId }) {
			await ctx.runMutation(internal.players.initializeAccount, { userId });
		}
	}
});
