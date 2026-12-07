import { expect, type Page } from '@playwright/test';
import { authBackend } from './fixtures/auth-backend';
import { nextBuildHtml, test as base } from './fixtures/next-build';
import {
	card,
	cards,
	choice,
	dealDeck,
	orderedDeck,
	shuffleValues
} from './fixtures/controlled-random';

const test = base.extend<{ backend: Backend }>({
	backend: async ({ context }, use) => {
		const backend = await authBackend(context);
		try {
			await use(backend);
		} finally {
			backend.restore();
		}
	}
});

// Saves a username from the account sheet, as a player would.
async function setUsername(page: Page, username: string) {
	const account = await openAccount(page);
	await account.getByLabel('Username', { exact: true }).fill(username);
	await account.getByLabel('Username', { exact: true }).press('Enter');
	await page.keyboard.press('Escape');
	await expect(account).toHaveCount(0);
}

// Reads the username on the Seat row that shows `label` (a badge or Seat number).
function seatIdentity(page: Page, label: string) {
	return page
		.getByRole('region', { name: 'Players', exact: true })
		.getByRole('listitem')
		.filter({ has: page.getByText(label, { exact: true }) })
		.getByRole('paragraph')
		.first();
}

// Account settings live behind the top bar's account button, not in the main layout.
async function openAccount(page: Page) {
	await page.getByRole('button', { name: 'Account and settings', exact: true }).click();
	return page.getByRole('dialog', { name: 'Account and settings', exact: true });
}

async function signOut(page: Page) {
	await (await openAccount(page)).getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByLabel('Email address')).toBeVisible();
}

async function reviewRules(page: Page) {
	const review = page.getByRole('button', { name: 'Review and start', exact: true });
	const ready = page.getByRole('button', { name: 'I have reviewed these rules', exact: true });
	await expect(review.or(ready).first()).toBeVisible();
	if (await review.isVisible()) await review.click();
	await ready.click();
	await expect(ready).toHaveCount(0);
	if (await page.getByRole('dialog').count())
		await page.getByRole('button', { name: 'Close', exact: true }).click();
}

type Backend = Awaited<ReturnType<typeof authBackend>>;

// Submits the email from its focused field: under CI load, Firefox has dropped a pointer click on
// a just-mounted sign-in form. A complete code submits itself. By default this is the browser's
// first sign-in, which ends on the install offer sharing the signed-in heading; pass
// `installOffer: false` where the offer is already declined or the app is installed.
async function signInAs(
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

// Holds back the browser's own install prompt so each test chooses the install route it sees.
async function blockNativeInstallPrompt(page: Page) {
	await page.addInitScript(() =>
		window.addEventListener('beforeinstallprompt', (event) => {
			if (event.isTrusted) event.stopImmediatePropagation();
		})
	);
}

// Hands the browser to another account at `url`, as a second player on the same device would.
async function switchAccount(page: Page, backend: Backend, url: string, email: string) {
	await signOut(page);
	await page.goto(url);
	await signInAs(page, backend, email, { installOffer: false });
}

// Opens the current Game's invitation sheet and returns its link.
async function invitationLink(page: Page) {
	await page.getByRole('button', { name: 'Get invitation link' }).click();
	const link = await page.getByLabel('Invitation link', { exact: true }).inputValue();
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	return link;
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
	await page.screenshot({ path: test.info().outputPath('sign-in.png') });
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
	await page.screenshot({ path: test.info().outputPath('sign-in-code.png') });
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
	await page.reload();
	await expect(page.getByRole('heading', { name: 'You are signed in', exact: true })).toBeVisible();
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
	await expect(page.getByText('Yard Bridge', { exact: true })).toBeVisible();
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

test('a player creates multiple games and reopens the same seat after reload', async ({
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
	await expect(page.getByText('You are the host.', { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Evening table' })).toBeVisible();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Weekend table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await expect(page.getByRole('heading', { name: 'Weekend table' })).toBeVisible();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	const weekend = page.getByRole('listitem').filter({ hasText: 'Weekend table' });
	const evening = page.getByRole('listitem').filter({ hasText: 'Evening table' });
	await expect(weekend).toContainText('Waiting for players');
	await expect(evening).toContainText('Waiting for players');
	// The seat count is mock data, so only its shape and stability are checked.
	const seats = evening.getByText(/^[1-4] of 4 seats$/);
	await expect(seats).toBeVisible();
	const seatText = await seats.textContent();
	await page.screenshot({ path: test.info().outputPath('games-home.png') });
	await page.reload();
	await expect(seats).toHaveText(seatText ?? '');
	await evening.getByRole('link').click();
	await expect(page.getByRole('heading', { name: 'Evening table' })).toBeVisible();
	await expect(page.getByText('You are the host.', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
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
	await page.screenshot({ path: test.info().outputPath('avatar-composer.png') });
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

test('host shares an invitation message and can copy the link without Web Share', async ({
	page,
	backend
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'share', {
			configurable: true,
			value: async (data: ShareData) => {
				document.documentElement.dataset.sharedInvitation = JSON.stringify(data);
			}
		});
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				writeText: async (url: string) => {
					document.documentElement.dataset.copiedInvitation = url;
				}
			}
		});
	});
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await setUsername(page, 'Lucky Otter');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Evening table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const getInvitation = page.getByRole('button', { name: 'Get invitation link' });
	const share = page.getByRole('button', { name: 'Share invitation', exact: true });
	const copy = page.getByRole('button', { name: 'Copy invitation link' });
	await getInvitation.click();
	const url = await page.getByLabel('Invitation link', { exact: true }).inputValue();
	await share.click();
	await expect
		.poll(() =>
			page.evaluate((): unknown =>
				JSON.parse(document.documentElement.dataset.sharedInvitation ?? 'null')
			)
		)
		.toEqual({
			title: 'Yard Bridge invitation',
			text: 'Lucky Otter invited you to play Yard Bridge: Evening table',
			url
		});
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
	await getInvitation.click();
	const copyUrl = await page.getByLabel('Invitation link', { exact: true }).inputValue();
	await expect(share).toHaveCount(0);
	await copy.click();
	await expect(page.locator('html')).toHaveAttribute('data-copied-invitation', copyUrl);
});

test('invitation waits for approval and an approved player returns without another request', async ({
	page,
	backend
}) => {
	// Eight sign-ins across three accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Private invitation table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await expect(page.getByRole('button', { name: 'Request a seat', exact: true })).toBeVisible();
	await setUsername(page, 'Sly Fox');
	await expect(page.getByText('Score cutoff', { exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await expect(
		page.getByRole('status').filter({ hasText: 'waiting for host approval' })
	).toBeVisible();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	// Host approvals name the player by username and never show their sign-in email.
	await expect(page.getByText('Sly Fox', { exact: true })).toBeVisible();
	await expect(page.getByText('guest@example.com')).toHaveCount(0);
	await page.screenshot({ path: test.info().outputPath('seat-approval.png') });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('350');
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Configuration name', { exact: true }).fill('Unfinished table');
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	const hostName = await seatIdentity(page, 'Host').textContent();
	expect(hostName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	await expect(
		page.getByRole('region', { name: 'Players', exact: true }).getByRole('img')
	).toHaveCount(0);
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('350');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue(
		'Unfinished table'
	);
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	await expect(page.getByText('2 of 4 seats occupied', { exact: true })).toBeVisible();
	await expect(seatIdentity(page, 'Host')).toHaveText(hostName!);
	const guestName = 'Sly Fox';
	await expect(seatIdentity(page, 'Seat 2')).toHaveText(guestName);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await expect(page.getByText('Your seat is saved.', { exact: true })).toBeVisible();
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	await expect(page.getByText('2 of 4 seats occupied', { exact: true })).toBeVisible();
	await expect(seatIdentity(page, 'You')).toHaveText(guestName);
	await expect(seatIdentity(page, 'Host')).toHaveText(hostName!);
	await page.reload();
	await expect(page.getByText('Your seat is saved.', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Request a seat', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toHaveCount(0);
	await reviewRules(page);
	await expect(
		page.getByText('You have reviewed the current rules.', { exact: true })
	).toBeVisible();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByRole('button', { name: 'How to play', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Saved configurations' })).toHaveCount(0);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await reviewRules(page);
	await expect(
		page.getByText('Everyone has reviewed the rules. The table is ready to start.', { exact: true })
	).toBeVisible();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('300');
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Review and start', exact: true })).toBeVisible();
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	await expect(page.getByText('Review needed', { exact: false })).toHaveCount(2);
	await expect(seatIdentity(page, 'Host')).toHaveText(hostName!);
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Round 1', exact: true })).toBeVisible();
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	const cards = await hand.getByRole('listitem').allTextContents();
	expect(await hand.getByRole('listitem').count()).toBeGreaterThanOrEqual(4);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Round 1', exact: true })).toBeVisible();
	await expect(hand.getByRole('listitem')).toHaveText(cards);
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({
		path: test.info().outputPath('opening-round-phone.png'),
		fullPage: true
	});
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(page.getByRole('heading', { name: 'Раунд 1', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({
		path: test.info().outputPath('opening-round-uk-phone.png'),
		fullPage: true
	});
});

test('Host reviews changed rules in a phone drawer and starts the Round', async ({
	page,
	backend
}) => {
	// Five sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 360, height: 640 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Drawer table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('300');
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');

	const trigger = page.getByRole('button', { name: 'Review and start', exact: true });
	// Keyboard activation gives the drawer a focused trigger to restore on close.
	await trigger.press('Enter');
	const drawer = page.getByRole('dialog');
	await expect(drawer).toBeVisible();
	// A bottom drawer spans the phone width and rests on the bottom edge.
	await expect
		.poll(async () => {
			const box = (await drawer.boundingBox())!;
			return [box.width >= 340, Math.round(box.y + box.height)];
		})
		.toEqual([true, 640]);
	expect(await drawer.evaluate((node) => node.contains(document.activeElement))).toBe(true);
	await expect(drawer.getByText('Changed', { exact: true })).toHaveCount(1);
	const start = drawer.getByRole('button', { name: 'Start first round', exact: true });
	const close = drawer.getByRole('button', { name: 'Close', exact: true });
	await drawer.getByText('Later-round starter', { exact: true }).scrollIntoViewIfNeeded();
	await expect(drawer.getByText('Later-round starter', { exact: true })).toBeInViewport();
	await expect(start).toBeInViewport();
	await expect(close).toBeInViewport();
	await page.screenshot({ path: test.info().outputPath('review-drawer-phone.png') });
	await close.click();
	await expect(drawer).toHaveCount(0);
	await expect(trigger).toBeFocused();

	// Wider screens keep a centred dialog.
	await page.setViewportSize({ width: 1024, height: 768 });
	await expect(trigger).toHaveAttribute('data-slot', 'dialog-trigger');
	await trigger.press('Enter');
	await expect(drawer).toBeVisible();
	await expect
		.poll(async () => {
			const box = (await drawer.boundingBox())!;
			return box.y > 0 && box.y + box.height < 768;
		})
		.toBe(true);
	await close.click();
	await expect(trigger).toBeFocused();

	await page.setViewportSize({ width: 360, height: 640 });
	await expect(trigger).toHaveAttribute('data-slot', 'drawer-trigger');
	await trigger.click();
	await start.click();
	await expect(page.getByRole('heading', { name: 'Round 1', exact: true })).toBeVisible();
});

test('Host edits advanced rules and copies a saved configuration into a later Game on phones', async ({
	page,
	backend
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Our rules');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByRole('button', { name: 'About Score cutoff', exact: true }).click();
	const explanation = page.getByText('Reaching this total exactly resets your score to zero.', {
		exact: false
	});
	await expect(explanation).toBeVisible();
	// The explanation sits apart from its control rather than crowding it.
	const control = await page.getByLabel('Score cutoff', { exact: true }).boundingBox();
	const help = await explanation.boundingBox();
	expect(help!.y - (control!.y + control!.height)).toBeGreaterThanOrEqual(12);
	await expect(page.getByRole('heading', { name: 'Saved configurations' })).toBeVisible();
	await page.getByLabel('Score cutoff', { exact: true }).fill('0');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await expect(page.getByText('Enter a positive whole number.', { exact: true })).toBeVisible();
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('200');
	await page.getByLabel('Score cutoff', { exact: true }).fill('300');
	await page.getByRole('switch', { name: 'Special King of Spades', exact: true }).click();
	await page.getByRole('radio', { name: 'Cancel incoming effect', exact: true }).click();
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(
		page.getByRole('radio', { name: 'Cancel incoming effect', exact: true })
	).toBeChecked();
	await reviewRules(page);
	await expect(
		page.getByText('Invite at least one more player before starting.', { exact: true })
	).toBeVisible();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Configuration name', { exact: true }).fill('Weekend rules');
	await page.getByRole('button', { name: 'Save configuration', exact: true }).click();
	await expect(page.getByLabel('Use a saved configuration', { exact: true })).toContainText(
		'Weekend rules'
	);
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Next table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await reviewRules(page);
	await page.getByLabel('Use a saved configuration', { exact: true }).selectOption('Weekend rules');
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeEnabled();
	await expect(
		page.getByText('You have reviewed the current rules.', { exact: true })
	).toBeVisible();
	await page.getByLabel('Configuration name', { exact: true }).fill('Next rules');
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Save configuration', exact: true })).toBeEnabled();
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await reviewRules(page);
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(
		page.getByText('This only changes your draft. Apply rules to save it.', { exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'Reset draft to defaults', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('200');
	await expect(
		page.getByText('You have reviewed the current rules.', { exact: true })
	).toBeVisible();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('200');
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await page.reload();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('');
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('500');
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('link', { name: /^Our rules/ }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('link', { name: /^Next table/ }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await expect(
		page.getByRole('switch', { name: 'Special King of Spades', exact: true })
	).toBeChecked();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByRole('button', { name: 'How to play', exact: true }).click();
	await expect(
		page.getByRole('listitem').filter({ hasText: 'An Ace skips the next player by default.' })
	).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: test.info().outputPath('rules-phone.png'), fullPage: true });
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.getByRole('radio', { name: 'Правила столу', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Правила столу', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({ path: test.info().outputPath('rules-uk-phone.png'), fullPage: true });
});

test('Rules drafts follow clean updates, require explicit conflict reload, and survive stale Apply', async ({
	page,
	context,
	backend
}) => {
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Shared table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	await expect(page.getByRole('heading', { name: 'Shared table', exact: true })).toBeVisible();
	const other = await context.newPage();
	await other.goto(page.url());
	await other.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await other.getByLabel('Score cutoff', { exact: true }).fill('250');
	await other.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('250');
	await expect(other.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('300');
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Configuration name', { exact: true }).fill('My draft');
	await other.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await other.getByLabel('Score cutoff', { exact: true }).fill('275');
	await other.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'Applied rules changed elsewhere'
	);
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('My draft');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await page.getByRole('button', { name: 'Load latest rules', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('275');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Save configuration', exact: true })).toBeEnabled();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('350');
	const resume = backend.pauseNextMutation('gameRules:update');
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toBeDisabled();
	await other.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await other.getByLabel('Score cutoff', { exact: true }).fill('400');
	await other.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(other.getByLabel('Score cutoff', { exact: true })).toHaveValue('400');
	resume();
	await expect(
		page.getByRole('alert').filter({ hasText: /\S/ }).filter({ hasText: 'Could not complete' })
	).toBeVisible();
	await expect(
		page
			.getByRole('alert')
			.filter({ hasText: /\S/ })
			.filter({ hasText: 'Applied rules changed elsewhere' })
	).toBeVisible();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('350');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('My draft');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await page.reload();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('400');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
});

test('players draw once on ordinary turns and play a drawn card only when it can be played', async ({
	page,
	backend
}) => {
	// Eight sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Turn table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	// The Host opens 9♥. The guest has no match and draws 10♥; then the Host has no match on it
	// and draws 7♣, which cannot be played.
	const deck = dealDeck(
		[cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')],
		card('9h'),
		cards('10h 7c')
	);
	backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await expect(page.getByText('Current player: seat 2.', { exact: true })).toBeVisible();
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(0);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await expect(page.getByRole('status').filter({ hasText: 'Your turn.' })).toBeVisible();
	await page.getByRole('button', { name: 'Draw', exact: true }).click();
	await expect(
		page.getByRole('status').filter({ hasText: 'You drew the 10 of hearts. Play it now.' })
	).toBeVisible();
	await expect(page.getByText('Seat 2: 6 cards', { exact: false })).toBeVisible();
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(1);
	await page.reload();
	// The feed survives the reload and shows how many cards moved, never which.
	const recent = page.getByRole('list', { name: 'Recent moves', exact: true });
	await expect(recent.getByRole('listitem')).toHaveText([
		'Seat 2 drew 1.',
		'Seat 1 started the round with the 9 of hearts on top.'
	]);

	// The Host learns that the drawn card must be played, but not which card it is.
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await expect(
		page.getByText('Seat 2 drew a playable card and must play it.', { exact: true })
	).toBeVisible();
	await expect(page.getByText('10 of hearts', { exact: false })).toHaveCount(0);
	await expect(page.getByLabel('10 of hearts', { exact: false })).toHaveCount(0);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await page.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await expect(page.getByText('Current player: seat 1.', { exact: true })).toBeVisible();
	await expect(page.getByRole('img', { name: '10 of hearts', exact: true })).toBeVisible();
	await expect(page.getByText('Seat 2: 5 cards', { exact: false })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Draw', exact: true }).click();
	await expect(page.getByText('Current player: seat 2.', { exact: true })).toBeVisible();
	await expect(page.getByText('Seat 1: 5 cards', { exact: false })).toBeVisible();
	await expect(hand.getByRole('button', { name: '7 of clubs', exact: true })).toBeDisabled();
	await expect(recent.getByRole('listitem').first()).toHaveText('Seat 1 drew 1 and passed.');
	await expect(recent.getByRole('listitem')).toHaveCount(4);
	await page.screenshot({
		path: test.info().outputPath('ordinary-turn-phone.png'),
		fullPage: true
	});
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(page.getByText('Зараз ходить гравець на місці 2.', { exact: true })).toBeVisible();
	await expect(
		page.getByRole('list', { name: 'Останні ходи', exact: true }).getByRole('listitem').first()
	).toHaveText('Місце 1: узято з колоди 1 шт., хід передано.');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({
		path: test.info().outputPath('ordinary-turn-uk-phone.png'),
		fullPage: true
	});
});

test('players arrange a same-rank group, cover a 6, and choose a Jack suit', async ({
	page,
	backend
}) => {
	// Six sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Wild table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	// The Host opens 9♥ and holds 6♠ and K♠; the guest holds 10♥ 10♠ and J♣.
	const deck = dealDeck([cards('6s Ks Kd 8c'), cards('10h 10s Jc 7d Qd')], card('9h'));
	backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await expect(page.getByText('Current player: seat 2.', { exact: true })).toBeVisible();

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(hand.getByRole('button', { name: '10 of spades', exact: true })).toBeDisabled();
	await hand.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
	await hand.getByRole('button', { name: 'Select 10 of spades', exact: true }).click();
	const group = page.getByRole('list', { name: 'Your play, first to last', exact: true });
	await expect(group.getByRole('listitem')).toHaveText(['10 of hearts', '10 of spades']);
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await expect(page.getByRole('img', { name: '10 of spades', exact: true })).toBeVisible();
	await expect(page.getByText('Active suit: spades.', { exact: true })).toBeVisible();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await hand.getByRole('button', { name: 'Select 6 of spades', exact: true }).click();
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await expect(
		page.getByRole('status').filter({ hasText: 'Cover the 6 with a spades card or another 6' })
	).toBeVisible();
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(1);
	await hand.getByRole('button', { name: 'Select K of spades', exact: true }).click();
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await expect(page.getByText('Current player: seat 2.', { exact: true })).toBeVisible();

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await hand.getByRole('button', { name: 'Select J of clubs', exact: true }).click();
	const picker = page.getByRole('group', { name: 'Choose the active suit', exact: true });
	await page.screenshot({ path: test.info().outputPath('jack-suit-phone.png'), fullPage: true });
	await picker.getByRole('button', { name: 'hearts', exact: true }).click();
	await expect(page.getByText('Active suit: hearts.', { exact: true })).toBeVisible();
	await expect(page.getByRole('img', { name: 'J of clubs', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(page.getByText('Активна масть: черви.', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({
		path: test.info().outputPath('wild-turn-uk-phone.png'),
		fullPage: true
	});
});

test('a stacked 8 effect waits on its target, who accepts the draw and is skipped', async ({
	page,
	backend
}) => {
	// Six sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Draw effect table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	// The Host opens 9♥; the guest stacks 8♥ 8♦, so the Host draws four and is skipped.
	const deck = dealDeck([cards('10c 10d Ks Kd'), cards('8h 8d Qc Ac 7s')], card('9h'));
	backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await expect(page.getByText('Current player: seat 2.', { exact: true })).toBeVisible();

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await hand.getByRole('button', { name: 'Select 8 of hearts', exact: true }).click();
	await hand.getByRole('button', { name: 'Select 8 of diamonds', exact: true }).click();
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await expect(
		page.getByText('Seat 1 must draw 4 and miss this turn.', { exact: true })
	).toBeVisible();
	await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0);

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await expect(
		page.getByRole('status').filter({ hasText: 'Draw 4 and miss this turn.' })
	).toBeVisible();
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
	await page.screenshot({ path: test.info().outputPath('draw-effect-phone.png'), fullPage: true });
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(
		page.getByRole('status').filter({ hasText: 'Візьміть з колоди 4 шт. і пропустіть хід.' })
	).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.screenshot({
		path: test.info().outputPath('draw-effect-uk-phone.png'),
		fullPage: true
	});
	await page.getByRole('button', { name: 'Прийняти й узяти 4 шт.', exact: true }).click();
	await expect(page.getByText('Зараз ходить гравець на місці 2.', { exact: true })).toBeVisible();
	await expect(page.getByText('Місце 1: 8 карт', { exact: false })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Візьміть з колоди' })).toHaveCount(0);
});

test('the Host is warned before removing a player, and the sole remaining player wins by forfeit', async ({
	page,
	backend
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Interrupted table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	const controls = page.getByRole('region', { name: 'Table controls', exact: true });
	await controls.getByRole('button', { name: 'Remove seat 2', exact: true }).click();
	await expect(
		controls.getByRole('status').filter({ hasText: 'they win by forfeit and the game ends' })
	).toBeVisible();
	await controls.getByRole('button', { name: 'Confirm', exact: true }).click();
	await expect(page.getByText('Seat 1 wins by forfeit.', { exact: true })).toBeVisible();
	await expect(
		page.getByText('Seat 2 · removed in round 1, unranked', { exact: true })
	).toBeVisible();
	await expect(page.getByText('This round was stopped, so it scores no points.')).toBeVisible();
});

test('an update waits while any tab has a live Round or an unresolved move', async ({
	page,
	context,
	backend,
	deployment
}) => {
	test.skip(test.info().project.name !== 'chromium', 'Updates are verified in desktop Chromium.');
	test.slow();
	await page.goto(deployment.url('/'));
	await signInAs(page, backend, 'host@example.com');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill('Update table');
	await page.getByRole('button', { name: 'Create private game' }).click();
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	// The guest opens with no match for the 9♥ and draws the 10♥.
	const deck = dealDeck([cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')], card('9h'), cards('10h'));
	backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	// While a tab hands off an update it holds the play gate exclusively; a command waits for it.
	await page.evaluate(
		() =>
			new Promise<void>((taken) => {
				void navigator.locks.request('yard-bridge:play', () => {
					taken();
					return new Promise<void>((release) => Object.assign(window, { releaseGate: release }));
				});
			})
	);
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await expect
		.poll(() =>
			page.evaluate(async () =>
				(await navigator.locks.query()).pending?.some((lock) => lock.name === 'yard-bridge:play')
			)
		)
		.toBe(true);
	await backend.settled();
	expect(backend.mutationCalls('rounds:start')).toBe(0);
	await page.evaluate(() => (window as Window & { releaseGate?: () => void }).releaseGate?.());
	await expect(page.getByRole('button', { name: 'Please wait…', exact: true })).toHaveCount(0);
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await expect(page.getByRole('status').filter({ hasText: 'Your turn.' })).toBeVisible();

	deployment.release();
	// A tab launched now finds the new build; the Round table keeps its notice out of the way.
	const other = await context.newPage();
	await other.goto(deployment.url('/'));
	const reload = other.getByRole('button', { name: 'Reload to update', exact: true });
	await expect(reload).toBeVisible();
	await expect(page.getByRole('button', { name: 'Reload to update', exact: true })).toHaveCount(0);

	const resume = backend.pauseNextMutation('rounds:draw');
	await page.getByRole('button', { name: 'Draw', exact: true }).click();
	await reload.click();
	await expect(other.getByRole('alert')).toHaveText(
		'A move is still waiting for confirmation. Try again once it goes through.'
	);
	resume();
	await expect(
		page.getByRole('status').filter({ hasText: 'You drew the 10 of hearts. Play it now.' })
	).toBeVisible();
	await reload.click();
	await expect(other.getByRole('alert')).toHaveText(
		'A round is in play in an open Yard Bridge tab. Try again once it ends or that tab leaves the table.'
	);
	await expect(nextBuildHtml(page)).toHaveCount(0);
	await expect(nextBuildHtml(other)).toHaveCount(0);

	// A move sent before leaving the table still blocks the update until it goes through.
	const resumePlay = backend.pauseNextMutation('rounds:play');
	await page.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
	await page.getByRole('button', { name: 'Play selected cards', exact: true }).click();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Update table' })).toHaveCount(0);
	await reload.click();
	await expect(other.getByRole('alert')).toHaveText(
		'A move is still waiting for confirmation. Try again once it goes through.'
	);
	await expect(nextBuildHtml(page)).toHaveCount(0);
	resumePlay();
	// The resolved move hands this tab its update notice back.
	await expect(page.getByRole('button', { name: 'Reload to update', exact: true })).toBeVisible();

	// Once the table is closed and the move resolved, a fresh tap updates both tabs where they are.
	const gamesURL = page.url();
	// The lock manager frees the released hold asynchronously, after the notice reappears.
	await expect
		.poll(() => other.evaluate(async () => (await navigator.locks.query()).held?.length ?? 0))
		.toBe(0);
	await reload.click();
	// Under full-suite load the takeover can outlast the default timeout; the app allows it 10s.
	await expect(nextBuildHtml(other)).toHaveCount(1, { timeout: 15_000 });
	await expect(nextBuildHtml(page)).toHaveCount(1);
	expect(page.url()).toBe(gamesURL);
	await expect(page.getByRole('link', { name: /Update table/ })).toBeVisible();
});
