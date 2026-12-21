import { expect } from '@playwright/test';
import { signInAs, test } from './fixtures/session';

test.describe('before the app runs', () => {
	test.use({ javaScriptEnabled: false });

	test('the page opens on the loading screen in its language', async ({ page }) => {
		await page.goto('/es/');
		await expect(page.getByText('Yard Bridge', { exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toHaveText('Preparando Yard Bridge…');
		await expect(page.getByRole('textbox')).toHaveCount(0);
	});
});

test('a reload while signed in shows Games before the server confirms the account', async ({
	page,
	backend
}) => {
	await page.goto('/');
	await signInAs(page, backend, 'leo@example.com');
	const viewer = backend.pauseNextQuery('players:viewer');
	await page.reload();
	await viewer.held;
	await expect(page.getByRole('heading', { name: 'Your unfinished games' })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Loading games…' })).toBeVisible();
	await expect(page.getByText('Starting Yard Bridge…')).toHaveCount(0);
	viewer.resume();
	await expect(page.getByText('No unfinished games yet. Create your first table.')).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Loading games…' })).toHaveCount(0);
});

test('a reload while signed out shows sign-in without signed-in content', async ({ page }) => {
	// Records whether signed-in content was ever on the page, however briefly.
	await page.addInitScript(() => {
		new MutationObserver(() => {
			if (document.body?.textContent?.includes('You are signed in'))
				document.documentElement.dataset.sawSignedIn = '';
		}).observe(document, { childList: true, subtree: true, characterData: true });
	});
	await page.goto('/');
	await expect(page.getByLabel('Email address')).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Email address')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-saw-signed-in');
});
