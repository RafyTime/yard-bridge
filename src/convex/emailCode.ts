import { Email } from '@convex-dev/auth/providers/Email';
import { generateRandomString } from '@oslojs/crypto/random';
import { env } from './_generated/server';

const codeLifetimeMinutes = 15;
const expiryNotice = `It expires in ${codeLifetimeMinutes} minutes.`;
const unsolicitedCodeNotice = 'If you did not request this code, you can ignore this email.';

function signInEmailHtml(code: string) {
	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<meta name="color-scheme" content="light dark">
	<style>
		:root { color-scheme: light dark; }
		@media (prefers-color-scheme: dark) {
			.message { background-color: #181818 !important; color: #f5f5f5 !important; }
			.code { background-color: #303030 !important; color: #ffffff !important; }
		}
	</style>
</head>
<body class="message" style="margin: 0; background-color: #ffffff; color: #202020;">
	<div style="max-width: 480px; margin: 0 auto; padding: 28px 20px; font-family: Arial, sans-serif; font-size: 16px; line-height: 1.5;">
		<h1 style="margin: 0 0 16px; font-size: 24px; line-height: 1.25;">Your Yard Bridge sign-in code</h1>
		<p style="margin: 0 0 16px;">Enter this code to sign in. ${expiryNotice}</p>
		<p style="margin: 0 0 20px;"><code class="code" style="display: inline-block; padding: 8px 16px; border-radius: 8px; background-color: #eeeeee; color: #202020; font-family: 'Courier New', monospace; font-size: 32px; font-weight: bold; letter-spacing: 2px; white-space: nowrap;">${code}</code></p>
		<p style="margin: 0;">${unsolicitedCodeNotice}</p>
	</div>
</body>
</html>`;
}

export const emailCode = Email({
	id: 'resend-otp',
	maxAge: codeLifetimeMinutes * 60,
	generateVerificationToken: async () =>
		generateRandomString(
			{ read: (bytes) => bytes.set(crypto.getRandomValues(new Uint8Array(bytes.length))) },
			'0123456789',
			6
		),
	async sendVerificationRequest({ identifier, token }) {
		const apiKey = env.AUTH_RESEND_KEY;
		const from = env.AUTH_EMAIL_FROM;
		if (!apiKey || !from) throw new Error('Email delivery is not configured');

		const response = await fetch('https://api.resend.com/emails', {
			method: 'POST',
			headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				from,
				to: [identifier],
				subject: 'Your Yard Bridge sign-in code',
				text: `Your Yard Bridge code is ${token}. ${expiryNotice} ${unsolicitedCodeNotice}`,
				html: signInEmailHtml(token)
			})
		});
		// Provider responses can contain recipient details. Keep them out of client errors and logs.
		if (!response.ok) throw new Error('Could not send the sign-in email');
	}
});
