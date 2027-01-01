import { expect, type Page } from '@playwright/test';
import { openAccount, signInAs, signOut, test } from './fixtures/session';
import { setUsername } from './fixtures/game';

// Holds back the browser's own install prompt so each test chooses the install route it sees.
async function blockNativeInstallPrompt(page: Page) {
	await page.addInitScript(() =>
		window.addEventListener('beforeinstallprompt', (event) => {
			if (event.isTrusted) event.stopImmediatePropagation();
		})
	);
}

test('email code signs in, returns after reload and reopening, then signs out', async ({
	page,
	context,
	backend
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Pull up a chair', exact: true })).toBeVisible();
	await expect(page.getByLabel('Email address')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send code', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByLabel('Email address').fill('Leo@example.com');
	const deliver = backend.pauseNextDelivery();
	await page.getByRole('button', { name: 'Send code', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Sending code…', exact: true })).toBeDisabled();
	deliver();
	await expect(page.getByLabel('Sign-in code')).toBeVisible();
	await expect(page.getByLabel('Sign-in code')).toBeFocused();
	await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible();
	await expect(page.getByText('leo@example.com', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Sign-in code')).toHaveAttribute('autocomplete', 'one-time-code');
	const firstCode = backend.code;
	await page.getByLabel('Sign-in code').fill('000000' === firstCode ? '111111' : '000000');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'invalid or has expired'
	);
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toHaveCount(
		0
	);
	await page.getByRole('button', { name: 'Send a new code', exact: true }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Code sent.' })).toBeVisible();
	await page.getByLabel('Sign-in code').fill(backend.code);
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	await expect(page.getByText('leo@example.com', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
	const accountTrigger = page.getByRole('button', { name: 'Account and settings', exact: true });
	// Open from the keyboard so the drawer has a focused trigger to restore on WebKit.
	await accountTrigger.press('Enter');
	const account = page.getByRole('dialog', { name: 'Account and settings', exact: true });
	await expect(account.getByText('leo@example.com', { exact: true })).toBeVisible();
	const username = account.getByLabel('Username', { exact: true });
	// Every new account starts with a default adjective-and-animal name.
	await expect(username).toHaveValue(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	await username.fill('---');
	await username.press('Enter');
	await expect(account.getByRole('alert')).toHaveText('Include at least one letter or number.');
	await username.fill('  Lucky   Otter ');
	await username.press('Enter');
	await expect(username).toHaveValue('Lucky Otter');
	await expect(account.getByRole('alert')).toHaveCount(0);
	// Close only once the save is answered, so slow WebKit runners don't race the drawer.
	await backend.settled();
	await page.keyboard.press('Escape');
	// Right after sign-in, WebKit under full-suite load can keep the closed drawer mounted in its
	// exit state; the reload below clears it. Assert the close itself, not the unmount.
	await expect(accountTrigger).toHaveAttribute('aria-expanded', 'false');
	await expect(accountTrigger).toBeFocused();
	// A value left by the former browser-local preview is discarded, not shown.
	await page.evaluate(() =>
		localStorage.setItem(
			'yard-bridge:mock-profile:leo@example.com',
			JSON.stringify({ username: 'Old Preview', avatar: 2 })
		)
	);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	const reloaded = await openAccount(page);
	await expect(reloaded.getByLabel('Username', { exact: true })).toHaveValue('Lucky Otter');
	expect(
		await page.evaluate(() => localStorage.getItem('yard-bridge:mock-profile:leo@example.com'))
	).toBeNull();
	await page.keyboard.press('Escape');
	await page.close();
	const reopened = await context.newPage();
	await reopened.goto('/');
	await expect(
		reopened.getByRole('heading', { name: 'You are signed in', exact: true })
	).toBeVisible();
	await signOut(reopened);
	await reopened.reload();
	await expect(reopened.getByLabel('Email address')).toBeVisible();
});

test('code boxes fill as digits are typed, erased, or pasted and a full code signs in', async ({
	page,
	backend
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/');
	await page.getByLabel('Email address').fill('leo@example.com');
	await page.getByLabel('Email address').press('Enter');
	const code = page.getByLabel('Sign-in code');
	await expect(code).toBeFocused();
	await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
	await expect(code).toHaveAttribute('inputmode', 'numeric');
	const boxes = page.locator('[data-slot="input-otp-slot"]');
	await expect(boxes).toHaveText(['', '', '', '', '', '']);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.keyboard.type('12');
	await expect(boxes).toHaveText(['1', '2', '', '', '', '']);
	await page.keyboard.press('Backspace');
	await expect(boxes).toHaveText(['1', '', '', '', '', '']);
	// A partial code never reaches the server, where it would count toward the sign-in limit.
	await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
	await page.keyboard.press('Enter');
	await expect(boxes).toHaveText(['1', '', '', '', '', '']);
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await page.keyboard.press('Backspace');
	const paste = (text: string) =>
		code.evaluate((input, text) => {
			const clipboardData = new DataTransfer();
			clipboardData.setData('text/plain', text);
			// Firefox drops `clipboardData` from the event constructor, so attach it directly.
			const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
			Object.defineProperty(event, 'clipboardData', { value: clipboardData });
			input.dispatchEvent(event);
		}, text);
	// Codes copied from an email often carry a space or dash; the boxes keep only the digits.
	const wrong = backend.code === '000000' ? '111111' : '000000';
	await paste(`${wrong.slice(0, 3)} ${wrong.slice(3)}`);
	// A rejected code empties the boxes so the next complete code submits itself.
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'invalid or has expired'
	);
	await expect(boxes).toHaveText(['', '', '', '', '', '']);
	await expect(code).toBeFocused();
	// A full code pasted after a stray digit replaces the boxes rather than splicing in.
	await page.keyboard.type('9');
	backend.dropNextAction();
	await paste(backend.code);
	// A dropped connection keeps the code for a retry instead of calling it invalid.
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'Check your connection'
	);
	await expect(boxes).toHaveText([...backend.code]);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
});

test('delivery failure stays on the email form and Ukrainian fits a narrow phone', async ({
	page,
	backend
}) => {
	backend.failDelivery();
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/uk');
	const email = page.getByLabel('Електронна пошта');
	await email.fill('leo@example.com');
	await email.press('Enter');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'Не вдалося надіслати код'
	);
	await expect(page.getByLabel('Електронна пошта')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a first sign-in offers installation once and the app menu keeps the guidance', async ({
	page,
	backend
}, testInfo) => {
	await blockNativeInstallPrompt(page);
	// Without a native prompt, each platform gets its own manual route or a mobile suggestion.
	const guidance =
		{
			chromium: 'choose Install',
			'iphone-auth': 'Add to Home Screen',
			'pixel-auth': 'Install app or Add to Home screen'
		}[testInfo.project.name] ?? 'open Yard Bridge on your phone';
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(page.getByText('Step 1 of 3', { exact: true })).toBeVisible();
	await page.getByLabel('Email address').fill('leo@example.com');
	await page.getByLabel('Email address').press('Enter');
	await expect(page.getByText('Step 2 of 3', { exact: true })).toBeVisible();
	await page.getByLabel('Sign-in code').fill(backend.code);
	await expect(page.getByText('Step 3 of 3', { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	await expect(page.getByText(guidance)).toBeVisible();
	await expect(page.getByRole('button', { name: 'New game', exact: true })).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByRole('button', { name: 'Continue to Games', exact: true }).click();
	await expect(page.getByRole('button', { name: 'New game', exact: true })).toBeVisible();

	const account = await openAccount(page);
	await expect(account.getByText(guidance)).toBeVisible();
	await page.keyboard.press('Escape');
	await signOut(page);
	await expect(page.getByText('Step 1 of 2', { exact: true })).toBeVisible();
	await page.getByLabel('Email address').fill('leo@example.com');
	await page.getByLabel('Email address').press('Enter');
	await expect(page.getByLabel('Sign-in code')).toBeVisible();
	await page.getByLabel('Sign-in code').fill(backend.code);
	await expect(page.getByRole('button', { name: 'New game', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Continue to Games', exact: true })).toHaveCount(0);
});

test('a declined native install prompt leads to Games and is not offered again in Ukrainian', async ({
	page,
	backend
}) => {
	await blockNativeInstallPrompt(page);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/uk');
	await page.getByLabel('Електронна пошта').fill('leo@example.com');
	await page.getByLabel('Електронна пошта').press('Enter');
	await expect(page.getByLabel('Код для входу')).toBeVisible();
	// Stand in for the browser's install prompt, once the app is running; the player declines it.
	await page.evaluate(() => {
		const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
			prompt: async () => {
				document.documentElement.dataset.installPrompted = 'true';
			},
			userChoice: Promise.resolve({ outcome: 'dismissed' })
		});
		window.dispatchEvent(event);
	});
	await page.getByLabel('Код для входу').fill(backend.code);
	await expect(page.getByText('Крок 3 з 3', { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Ви увійшли', exact: true })).toBeFocused();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByRole('button', { name: 'Встановити Yard Bridge', exact: true }).click();
	await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
	await expect(page.getByRole('button', { name: 'Нова гра', exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByRole('button', { name: 'Нова гра', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Обліковий запис і налаштування', exact: true }).click();
	await page.getByRole('button', { name: 'Вийти', exact: true }).click();
	await expect(page.getByText('Крок 1 з 2', { exact: true })).toBeVisible();
});

test('the installed app signs in straight to Games without install offers', async ({
	page,
	backend
}) => {
	// iOS marks a Home Screen launch this way; other browsers report a standalone display mode.
	await page.addInitScript(() =>
		Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true })
	);
	await page.goto('/');
	await expect(page.getByText('Step 1 of 2', { exact: true })).toBeVisible();
	await signInAs(page, backend, 'leo@example.com', { installOffer: false });
	await expect(page.getByRole('button', { name: 'New game', exact: true })).toBeVisible();
	const account = await openAccount(page);
	await expect(account.getByText('Install the app')).toHaveCount(0);
});

test('continuing past the install offer in one tab stops it in tabs already open', async ({
	page,
	context,
	backend
}) => {
	await page.goto('/');
	const other = await context.newPage();
	await other.goto('/');
	await expect(other.getByLabel('Email address')).toBeVisible();
	await signInAs(page, backend, 'leo@example.com');
	await signOut(page);
	await expect(other.getByLabel('Email address')).toBeVisible();
	await signInAs(other, backend, 'leo@example.com', { installOffer: false });
	await expect(other.getByRole('button', { name: 'New game', exact: true })).toBeVisible();
});

test('language and appearance apply immediately and survive a reload', async ({
	page,
	backend
}) => {
	// Requesting the fixture installs the mock backend; the test never signs in.
	void backend;
	await page.emulateMedia({ colorScheme: 'light' });
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/');
	// The app bar's wordmark; the startup screen's own may still be fading out above it.
	await expect(page.locator('header').getByText('Yard Bridge', { exact: true })).toBeVisible();
	const button = page.getByRole('button', { name: 'Account and settings', exact: true });
	const size = await button.boundingBox();
	expect(size!.width).toBeGreaterThanOrEqual(44);
	expect(size!.height).toBeGreaterThanOrEqual(44);
	let settings = await openAccount(page);
	await expect(settings.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
	await settings.getByRole('radio', { name: 'Dark', exact: true }).click();
	await expect(page.locator('html')).toHaveClass(/\bdark\b/);
	await settings.getByRole('radio', { name: 'Українська', exact: true }).click();
	await expect(page.getByLabel('Електронна пошта')).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Електронна пошта')).toBeVisible();
	await expect(page.locator('html')).toHaveClass(/\bdark\b/);
	await page.getByRole('button', { name: 'Обліковий запис і налаштування', exact: true }).click();
	settings = page.getByRole('dialog', { name: 'Обліковий запис і налаштування', exact: true });
	await expect(settings.getByRole('radio', { name: 'Темна', exact: true })).toBeChecked();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const box = await settings.boundingBox();
	expect(box!.x).toBeGreaterThanOrEqual(0);
	expect(box!.x + box!.width).toBeLessThanOrEqual(320);
	await settings.getByRole('radio', { name: 'Системна', exact: true }).click();
	await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
	await page.reload();
	await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveClass(/\bdark\b/);
});

test('a username reverted while its save is pending is still saved', async ({ page, backend }) => {
	await page.goto('/');
	await signInAs(page, backend, 'leo@example.com');
	await setUsername(page, 'Alpha');
	const account = await openAccount(page);
	const username = account.getByLabel('Username', { exact: true });
	const resume = backend.pauseNextMutation('players:setUsername');
	await username.fill('Bravo');
	await username.press('Enter');
	await username.fill('Alpha');
	await username.press('Enter');
	// Alpha matches the last confirmed name, but Bravo is still pending, so Alpha is sent too.
	await expect.poll(() => backend.mutationCalls('players:setUsername')).toBe(3);
	resume();
	await backend.settled();
	await page.reload();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	await expect((await openAccount(page)).getByLabel('Username', { exact: true })).toHaveValue(
		'Alpha'
	);
});

test('text typed while a username save is pending is kept and saved', async ({ page, backend }) => {
	await page.goto('/');
	await signInAs(page, backend, 'leo@example.com');
	const account = await openAccount(page);
	const username = account.getByLabel('Username', { exact: true });
	const resume = backend.pauseNextMutation('players:setUsername');
	await username.fill('Bravo');
	await username.press('Enter');
	await username.fill('Charlie');
	resume();
	await backend.settled();
	// The confirmed Bravo must not replace the newer text.
	await expect(username).toHaveValue('Charlie');
	await username.press('Enter');
	await backend.settled();
	await page.reload();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
	await expect((await openAccount(page)).getByLabel('Username', { exact: true })).toHaveValue(
		'Charlie'
	);
});

test('a player composes an avatar mid-Game and the lobby shows it live', async ({
	page,
	backend
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'leo@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Evening table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await expect(page.getByRole('heading', { name: 'Evening table' })).toBeVisible();
	const seatAvatar = page
		.getByRole('region', { name: 'Players', exact: true })
		.getByRole('listitem')
		.filter({ has: page.getByText('Host', { exact: true }) })
		.locator('img');
	// Every new account starts with a saved default avatar.
	await expect(seatAvatar).toHaveAttribute('src', /^data:image\/svg\+xml,/);
	const account = await openAccount(page);
	const colors = account.getByRole('group', { name: 'Background color', exact: true });
	const illustrations = account.getByRole('group', { name: 'Illustration', exact: true });
	await expect(colors.getByRole('radio')).toHaveCount(8);
	await expect(illustrations.getByRole('radio')).toHaveCount(18);
	await colors.getByRole('radio', { name: 'Teal', exact: true }).click();
	await illustrations.getByRole('radio', { name: 'Dealer visor', exact: true }).click();
	await expect(colors.getByRole('radio', { name: 'Teal', exact: true })).toBeChecked();
	const visor = illustrations.getByRole('radio', { name: 'Dealer visor', exact: true });
	await expect(visor).toBeChecked();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	// Tiles draw each illustration in the current color, so the chosen tile is the saved avatar.
	const chosen = await visor.locator('img').getAttribute('src');
	await page.keyboard.press('Escape');
	await expect(seatAvatar).toHaveAttribute('src', chosen!);
	await page.reload();
	await expect(seatAvatar).toHaveAttribute('src', chosen!);
	const reloaded = await openAccount(page);
	await expect(reloaded.getByRole('radio', { name: 'Teal', exact: true })).toBeChecked();
	await expect(reloaded.getByRole('radio', { name: 'Dealer visor', exact: true })).toBeChecked();
	await reloaded.getByRole('button', { name: 'Random avatar', exact: true }).click();
	await expect(seatAvatar).not.toHaveAttribute('src', chosen!);
});
