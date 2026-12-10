import { expect, type Page } from '@playwright/test';
import { authBackend } from './auth-backend';
import { test as base } from './next-build';

export type Backend = Awaited<ReturnType<typeof authBackend>>;

/** Gives each test the in-memory backend behind the real browser client. */
export const test = base.extend<{ backend: Backend }>({
	backend: async ({ context }, use) => {
		const backend = await authBackend(context);
		try {
			await use(backend);
		} finally {
			backend.restore();
		}
	}
});

// Account settings live behind the top bar's account button, not in the main layout.
export async function openAccount(page: Page) {
	await page.getByRole('button', { name: 'Account and settings', exact: true }).click();
	return page.getByRole('dialog', { name: 'Account and settings', exact: true });
}

export async function signOut(page: Page) {
	await (await openAccount(page)).getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByLabel('Email address')).toBeVisible();
}

// Submits the email from its focused field: under CI load, Firefox has dropped a pointer click on
// a just-mounted sign-in form. A complete code submits itself. By default this is the browser's
// first sign-in, which ends on the install offer sharing the signed-in heading; pass
// `installOffer: false` where the offer is already declined or the app is installed.
export async function signInAs(
	page: Page,
	backend: Backend,
	email: string,
	{ installOffer = true }: { installOffer?: boolean } = {}
) {
	const emailField = page.getByLabel('Email address');
	await emailField.fill(email);
	await emailField.press('Enter');
	const codeField = page.getByLabel('Sign-in code');
	// The field appears once the email is delivered, so `backend.code` is fresh only after it.
	await expect(codeField).toBeVisible();
	await codeField.fill(backend.code);
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	const skip = page.getByRole('button', { name: 'Continue to Games', exact: true });
	if (installOffer) await skip.click();
	await expect(skip).toHaveCount(0);
}

// Hands the browser to another account at `url`, as a second player on the same device would.
export async function switchAccount(page: Page, backend: Backend, url: string, email: string) {
	await signOut(page);
	await page.goto(url);
	await signInAs(page, backend, email, { installOffer: false });
}
