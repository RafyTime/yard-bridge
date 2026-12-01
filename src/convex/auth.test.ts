/// <reference types="vite/client" />

import { convexTest } from 'convex-test';
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob(['./**/*.{ts,js}', '!./**/*.test.ts', '!./**/*.d.ts']);
const issuer = 'https://auth-test.convex.site';
const keys = await generateKeyPair('RS256', { extractable: true });
const privateKey = await exportPKCS8(keys.privateKey);
let deliveredCode = '';
let deliveredMessage: { text: string; html?: string } | undefined;

beforeEach(() => {
	deliveredCode = '';
	deliveredMessage = undefined;
	vi.stubEnv('JWT_PRIVATE_KEY', privateKey);
	vi.stubEnv('CONVEX_SITE_URL', issuer);
	vi.stubEnv('SITE_URL', 'http://localhost:5173');
	vi.stubEnv('AUTH_RESEND_KEY', 'test-key');
	vi.stubEnv('AUTH_EMAIL_FROM', 'Yard Bridge <signin@example.com>');
	vi.stubGlobal(
		'fetch',
		vi.fn<typeof fetch>(async (_url, init) => {
			deliveredMessage = JSON.parse(String(init?.body)) as { text: string; html?: string };
			deliveredCode = deliveredMessage.text.match(/\b\d{6}\b/)![0];
			return Response.json({ id: 'test-email' });
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

test('an unsigned player cannot read a player identity', async () => {
	const t = convexTest(schema, modules);
	await expect(t.query(api.players.viewer, {})).rejects.toThrow('Sign in to continue');
});

test('the sign-in email sends the same code in plain text and HTML', async () => {
	const t = convexTest(schema, modules);
	await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email: 'leo@example.com' }
	});

	expect(deliveredCode).toMatch(/^\d{6}$/);
	expect(deliveredMessage).toMatchObject({
		text: expect.stringContaining(`Your Yard Bridge code is ${deliveredCode}.`),
		html: expect.stringContaining(`>${deliveredCode}</code>`)
	});
});

test('a delivered code grants only its player identity, refreshes, and cannot be reused', async () => {
	const t = convexTest(schema, modules);
	const email = 'leo@example.com';
	await t.action(api.auth.signIn, { provider: 'resend-otp', params: { email } });
	expect(deliveredCode).toMatch(/^\d{6}$/);
	const code = deliveredCode;
	const result = await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email, code }
	});
	expect(result.tokens).toBeTruthy();
	const { payload } = await jwtVerify(result.tokens!.token, keys.publicKey, {
		issuer,
		audience: 'convex'
	});
	const player = t.withIdentity({ subject: payload.sub!, issuer });
	const viewer = await player.query(api.players.viewer, {});
	expect(viewer.email).toBe(email);
	await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email: 'guest@example.com' }
	});
	const guestTokens = await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email: 'guest@example.com', code: deliveredCode }
	});
	const guest = await jwtVerify(guestTokens.tokens!.token, keys.publicKey, {
		issuer,
		audience: 'convex'
	});
	const guestViewer = await t
		.withIdentity({ subject: guest.payload.sub!, issuer })
		.query(api.players.viewer, {});
	expect(guestViewer.email).toBe('guest@example.com');
	expect(guestViewer.id).not.toBe(viewer.id);
	expect(await player.query(api.players.viewer, {})).toEqual(viewer);
	await expect(t.query(api.players.viewer, {})).rejects.toThrow('Sign in to continue');
	await expect(
		t.action(api.auth.signIn, {
			provider: 'resend-otp',
			params: { email, code }
		})
	).rejects.toThrow('Could not verify code');
	const refreshed = await t.action(api.auth.signIn, { refreshToken: result.tokens!.refreshToken });
	expect(refreshed.tokens).toBeTruthy();
	await player.action(api.auth.signOut, {});
	await expect(player.query(api.players.viewer, {})).rejects.toThrow('Sign in to continue');
	expect(await t.action(api.auth.signIn, { refreshToken: refreshed.tokens!.refreshToken })).toEqual(
		{ tokens: null }
	);
});

test('a new account gets a default profile once and keeps its choices on later sign-ins', async () => {
	const t = convexTest(schema, modules);
	async function signIn(email: string) {
		await t.action(api.auth.signIn, { provider: 'resend-otp', params: { email } });
		const { tokens } = await t.action(api.auth.signIn, {
			provider: 'resend-otp',
			params: { email, code: deliveredCode }
		});
		const { payload } = await jwtVerify(tokens!.token, keys.publicKey, {
			issuer,
			audience: 'convex'
		});
		return t.withIdentity({ subject: payload.sub!, issuer });
	}
	const player = await signIn('leo@example.com');
	const { username, avatar } = await player.query(api.players.viewer, {});
	expect(username).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	expect(avatar).toEqual({ illustration: expect.any(String), color: expect.any(String) });
	await player.mutation(api.players.setUsername, { username: 'Rafy' });
	await player.mutation(api.players.setAvatar, { avatar: { illustration: 'bow', color: 'mint' } });
	const again = await signIn('leo@example.com');
	expect(await again.query(api.players.viewer, {})).toMatchObject({
		username: 'Rafy',
		avatar: { illustration: 'bow', color: 'mint' }
	});
});

test('wrong, expired, replaced, and wrong-email codes never grant a session', async () => {
	const t = convexTest(schema, modules);
	const email = 'leo@example.com';
	const request = () => t.action(api.auth.signIn, { provider: 'resend-otp', params: { email } });
	const verify = (code: string, address = email) =>
		t.action(api.auth.signIn, {
			provider: 'resend-otp',
			params: { email: address, code }
		});
	await request();
	const previous = deliveredCode;
	await expect(verify('not-a-code')).rejects.toThrow('Could not verify code');
	await expect(verify(previous, 'someone-else@example.com')).rejects.toThrow(
		'Could not verify code'
	);
	await request();
	await expect(verify(previous)).rejects.toThrow('Could not verify code');
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(Date.now() + 16 * 60 * 1000);
	await expect(verify(deliveredCode)).rejects.toThrow('Could not verify code');
	await expect(t.query(api.players.viewer, {})).rejects.toThrow('Sign in to continue');
});

test('five wrong codes for one email lock out even the right code', async () => {
	const t = convexTest(schema, modules);
	const verify = (email: string, code: string) =>
		t.action(api.auth.signIn, { provider: 'resend-otp', params: { email, code } });
	const wrongCode = (code: string) => (code === '000000' ? '111111' : '000000');

	await t.action(api.auth.signIn, { provider: 'resend-otp', params: { email: 'leo@example.com' } });
	const leoCode = deliveredCode;
	for (let attempt = 0; attempt < 4; attempt++) {
		await expect(verify('leo@example.com', wrongCode(leoCode))).rejects.toThrow(
			'Could not verify code'
		);
	}
	expect((await verify('leo@example.com', leoCode)).tokens).toBeTruthy();

	await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email: 'guest@example.com' }
	});
	const guestCode = deliveredCode;
	for (let attempt = 0; attempt < 5; attempt++) {
		await expect(verify('guest@example.com', wrongCode(guestCode))).rejects.toThrow(
			'Could not verify code'
		);
	}
	await expect(verify('guest@example.com', guestCode)).rejects.toThrow('Could not verify code');
	// Requesting a new code does not reset the limit.
	await t.action(api.auth.signIn, {
		provider: 'resend-otp',
		params: { email: 'guest@example.com' }
	});
	await expect(verify('guest@example.com', deliveredCode)).rejects.toThrow('Could not verify code');
});

test('a provider delivery failure does not report a sent code or authenticate the player', async () => {
	const t = convexTest(schema, modules);
	vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
	await expect(
		t.action(api.auth.signIn, {
			provider: 'resend-otp',
			params: { email: 'leo@example.com' }
		})
	).rejects.toThrow('Could not send the sign-in email');
	await expect(t.query(api.players.viewer, {})).rejects.toThrow('Sign in to continue');
});
