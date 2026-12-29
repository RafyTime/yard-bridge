import { expect, type Page } from '@playwright/test';
import { nextBuildHtml } from './fixtures/next-build';
import { openAccount, signInAs, signOut, switchAccount, test } from './fixtures/session';
import {
	card,
	cards,
	choice,
	dealDeck,
	orderedDeck,
	shuffleValues
} from './fixtures/controlled-random';
import {
	invitationLink,
	reviewRules,
	roundStatus,
	seatGuest,
	setUsername,
	startRound
} from './fixtures/game';

// Reads the username on the Seat row that shows `label` (a badge or Seat number).
function seatIdentity(page: Page, label: string) {
	return page
		.getByRole('region', { name: 'Players', exact: true })
		.getByRole('listitem')
		.filter({ has: page.getByText(label, { exact: true }) })
		.getByRole('paragraph')
		.first();
}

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
	const seats = evening.getByText('1 of 4 seats', { exact: true });
	await expect(seats).toBeVisible();
	await page.reload();
	await expect(seats).toBeVisible();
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
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await page.getByLabel('Score cutoff', { exact: true }).fill('350');
	await page.getByLabel('Configuration name', { exact: true }).fill('Unfinished table');
	await page.getByRole('radio', { name: 'Players', exact: true }).click();
	const hostName = await seatIdentity(page, 'Host').textContent();
	expect(hostName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
	await expect(
		page.getByRole('region', { name: 'Players', exact: true }).getByRole('img')
	).toHaveCount(0);
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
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
	await expect(page.getByText('Round 1 · Score cutoff 300', { exact: true })).toBeVisible();
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	const cards = await hand.getByRole('listitem').allTextContents();
	expect(await hand.getByRole('listitem').count()).toBeGreaterThanOrEqual(4);
	await page.reload();
	await expect(page.getByText('Round 1 · Score cutoff 300', { exact: true })).toBeVisible();
	await expect(hand.getByRole('listitem')).toHaveText(cards);
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(page.getByText('Раунд 1 · Межа рахунку 300', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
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
	await expect(page.getByText('Round 1 · Score cutoff 300', { exact: true })).toBeVisible();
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
	await expect(
		page.getByText('This only changes your draft. Apply rules to save it.', { exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'Reset draft to defaults', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('200');
	await expect(
		page.getByText('You have reviewed the current rules.', { exact: true })
	).toBeVisible();
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await page.reload();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('');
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
	await page.getByRole('button', { name: 'How to play', exact: true }).click();
	await expect(
		page.getByRole('listitem').filter({ hasText: 'An Ace skips the next player by default.' })
	).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.getByRole('radio', { name: 'Правила столу', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Правила столу', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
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
	await page.getByLabel('Score cutoff', { exact: true }).fill('300');
	await page.getByLabel('Configuration name', { exact: true }).fill('My draft');
	await other.getByLabel('Score cutoff', { exact: true }).fill('275');
	await other.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
		'Applied rules changed elsewhere'
	);
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('300');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('My draft');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await expect(
		page.getByRole('button', { name: 'Save configuration', exact: true })
	).toBeDisabled();
	await page.getByRole('button', { name: 'Load latest rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('275');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Save configuration', exact: true })).toBeEnabled();
	await page.getByLabel('Score cutoff', { exact: true }).fill('350');
	const resume = backend.pauseNextMutation('gameRules:update');
	await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toBeDisabled();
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
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('350');
	await expect(page.getByLabel('Configuration name', { exact: true })).toHaveValue('My draft');
	await expect(page.getByRole('button', { name: 'Apply rules', exact: true })).toBeDisabled();
	await page.reload();
	await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
	await expect(page.getByLabel('Score cutoff', { exact: true })).toHaveValue('400');
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
});

// Opens the recent-moves sheet from the last-move pill on a phone and returns its lines.
async function recentMoves(page: Page, name = 'Recent moves') {
	const pill = page.getByRole('button', { name: new RegExp(`^${name}: `) });
	// The previous move's pill fades out beside the new one first.
	await expect(pill).toHaveCount(1);
	await pill.click();
	const sheet = page.getByRole('dialog', { name, exact: true });
	await expect(sheet).toBeVisible();
	// Each line's text, without the avatar beside it.
	return sheet
		.getByRole('list', { name, exact: true })
		.getByRole('listitem')
		.getByRole('paragraph');
}

const fitsWidth = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Whether the last-move pill sits fully above the hand panel, which overlays the table. */
async function pillClearOfPanel(page: Page, recent = 'Recent moves', hand = 'Your hand') {
	const pill = await page.getByRole('button', { name: new RegExp(`^${recent}: `) }).boundingBox();
	const panel = await page.getByRole('region', { name: hand, exact: true }).boundingBox();
	return !!pill && !!panel && pill.y + pill.height <= panel.y;
}

/** Where the discard pile's top card sits, to show the table holding still. */
async function pileTop(page: Page, card: string) {
	const box = await page.getByRole('img', { name: card, exact: true }).boundingBox();
	return box && Math.round(box.y);
}

test('players draw once on ordinary turns and play a drawn card only when it can be played', async ({
	page,
	backend
}) => {
	// Nine sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Turn table');
	// Rafy opens 9♥. Mila has no match and draws 10♥; then Rafy has no match on it and draws 7♣,
	// which cannot be played.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')], card('9h'), cards('10h 7c'))
	);
	await expect(roundStatus(page)).toHaveText('Waiting for Mila');
	await expect(page.getByText('Round 1 · Score cutoff 200', { exact: true })).toBeVisible();
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(0);
	// The drawn-card note reaches screen readers only through the drawn card it describes.
	const drawnNote = page.getByText('You just drew this card. Play it now.', { exact: true });
	await expect(drawnNote).toBeHidden();
	const players = page.getByRole('list', { name: 'Players', exact: true });
	const mila = players.getByRole('listitem').filter({ hasText: 'Mila' });
	await expect(mila).toHaveAttribute('aria-current', 'true');

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await expect(roundStatus(page)).toContainText('Your turn.');
	// The table holds still while the bottom panel changes with the turn.
	const pile = await pileTop(page, '9 of hearts');
	// With nothing to play, Draw takes the main slot instead of a disabled Play.
	await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Draw', exact: true }).click();
	await expect(roundStatus(page)).toContainText('Play the 10 of hearts you drew.');
	// The drawn card is marked in the hand until it is played (#59).
	const drawn = hand.getByRole('button', { name: 'Select 10 of hearts', exact: true });
	await expect(drawn).toHaveAccessibleDescription('You just drew this card. Play it now.');
	await expect(drawnNote).toBeHidden();
	await expect(hand.getByText('New', { exact: true })).toBeVisible();
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(1);
	await page.reload();
	// The feed survives the reload and shows how many cards moved, never which.
	await expect(await recentMoves(page)).toHaveText([
		'Mila drew 1 card.',
		'Rafy started the round with the 9 of hearts on top.'
	]);
	await page.keyboard.press('Escape');

	// Rafy learns that the drawn card must be played, but not which card it is (#59).
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await expect(roundStatus(page)).toHaveText(
		'Waiting for Mila Mila drew a playable card and must play it.'
	);
	await expect(page.getByText('10 of hearts', { exact: false })).toHaveCount(0);
	await expect(page.getByLabel('10 of hearts', { exact: false })).toHaveCount(0);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await drawn.click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect(roundStatus(page)).toHaveText('Waiting for Rafy');
	await expect(
		page.getByRole('button', { name: 'Waiting for your turn', exact: true })
	).toBeDisabled();
	await expect.poll(() => pileTop(page, '10 of hearts')).toBe(pile);
	await expect(hand.getByText('New', { exact: true })).toHaveCount(0);
	expect(await fitsWidth(page)).toBe(true);

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Draw', exact: true }).click();
	await expect(roundStatus(page)).toHaveText('Waiting for Mila');
	await expect(mila.getByText('5 cards', { exact: true })).toBeAttached();
	await expect(hand.getByRole('button', { name: '7 of clubs', exact: true })).toBeDisabled();
	// A username change reaches the table without a reload (#55).
	await setUsername(page, 'Rafael');
	const recent = await recentMoves(page);
	await expect(recent.first()).toHaveText('Rafael drew 1 card and passed.');
	await expect(recent).toHaveCount(4);
	await page.keyboard.press('Escape');
	// Short phones tighten the table, so the panel never covers the last move.
	await page.setViewportSize({ width: 375, height: 667 });
	await expect.poll(() => pillClearOfPanel(page)).toBe(true);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(roundStatus(page)).toHaveText('Чекаємо на Mila');
	await expect(
		page
			.getByRole('list', { name: 'Гравці', exact: true })
			.getByRole('listitem')
			.filter({ hasText: 'Mila' })
			.getByText('5 карт', { exact: true })
	).toBeAttached();
	await expect((await recentMoves(page, 'Останні ходи')).first()).toHaveText(
		'Rafael: узято 1 карту, хід передано.'
	);
	await page.keyboard.press('Escape');
	expect(await fitsWidth(page)).toBe(true);
	await expect.poll(() => pillClearOfPanel(page, 'Останні ходи', 'Ваші карти')).toBe(true);
});

test('a small phone keeps the hand, Play and Draw in reach and the rules folded away', async ({
	page,
	backend
}) => {
	test.slow();
	await page.setViewportSize({ width: 360, height: 740 });
	const gameURL = await seatGuest(page, backend, 'Reach table');
	// Mila has no match for the 9♥ and draws the 10♥; Rafy then has no match for it.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')], card('9h'), cards('10h 7c'))
	);
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	const draw = page.getByRole('button', { name: 'Draw', exact: true });
	await expect(draw).toBeInViewport({ ratio: 1 });
	await expect(hand).toBeInViewport({ ratio: 1 });
	// The rules stay folded during a Round and open from the top bar (#58).
	await expect(page.getByRole('heading', { name: 'Table rules', exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Table rules', exact: true }).click();
	const rules = page.getByRole('dialog', { name: 'Table rules', exact: true });
	await expect(rules.getByText('Score cutoff', { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(rules).toHaveCount(0);

	await draw.click();
	await hand.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
	const play = page.getByRole('button', { name: 'Play', exact: true });
	await expect(play).toBeEnabled();
	await expect(play).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: 'Clear', exact: true })).toBeInViewport({
		ratio: 1
	});
	await expect(hand).toBeInViewport({ ratio: 1 });
	expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight)).toBe(
		true
	);

	await page.goto(`/uk${new URL(page.url()).search}`);
	const ukHand = page.getByRole('list', { name: 'Ваші карти', exact: true });
	const drawn = ukHand.getByRole('button', { name: 'Вибрати: 10, черви', exact: true });
	await expect(drawn).toHaveAccessibleDescription('Ви щойно взяли цю карту. Покладіть її зараз.');
	await expect(ukHand.getByText('Нова', { exact: true })).toBeVisible();
	await expect(roundStatus(page)).toContainText('Покладіть взяту карту: 10, черви.');
	await drawn.click();
	await expect(page.getByRole('button', { name: 'Покласти', exact: true })).toBeInViewport({
		ratio: 1
	});
	await expect(page.getByRole('button', { name: 'Скинути вибір', exact: true })).toBeInViewport({
		ratio: 1
	});
	expect(await fitsWidth(page)).toBe(true);

	// Rafy's next turn has nothing to play, so Ukrainian Draw must fit as well.
	await page.getByRole('button', { name: 'Покласти', exact: true }).click();
	await expect(roundStatus(page)).toHaveText('Чекаємо на Rafy');
	await page.goto(gameURL);
	// The table renders once the client is live, so the account menu below takes its click.
	await expect(roundStatus(page)).toBeVisible();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.goto(`/uk${new URL(gameURL).search}`);
	await expect(page.getByRole('button', { name: 'Взяти карту', exact: true })).toBeInViewport({
		ratio: 1
	});
	expect(await fitsWidth(page)).toBe(true);
});

test('players arrange a same-rank group, cover a 6, and confirm a Jack suit', async ({
	page,
	backend
}) => {
	// Eight sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Wild table');
	// Rafy opens 9♥ and holds 6♠ and K♠; Mila holds 10♥ 10♠ and J♣.
	await startRound(
		page,
		backend,
		dealDeck([cards('6s Ks Kd 8c'), cards('10h 10s Jc 7d Qd')], card('9h'))
	);
	await expect(roundStatus(page)).toHaveText('Waiting for Mila');

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(hand.getByRole('button', { name: '10 of spades', exact: true })).toBeDisabled();
	await hand.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
	await hand.getByRole('button', { name: 'Select 10 of spades', exact: true }).click();
	await expect(roundStatus(page)).toHaveText(
		'Ready to play. 10 of hearts → 10 of spades · the last card goes on top'
	);
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect(page.getByRole('img', { name: '10 of spades', exact: true })).toBeVisible();
	await expect(page.getByText('Active suit: spades.', { exact: true })).toBeAttached();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await hand.getByRole('button', { name: 'Select 6 of spades', exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	// Rafy holds a spade, so drawing is not on offer (#56).
	await expect(roundStatus(page)).toHaveText('Cover the 6 with a spades card or another 6.');
	await expect(page.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(1);

	// While Rafy owes the cover, Mila sees whom the table waits for (#59).
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await expect(roundStatus(page)).toHaveText('Waiting for Rafy Rafy must cover the 6.');

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await hand.getByRole('button', { name: 'Select K of spades', exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect(roundStatus(page)).toHaveText('Waiting for Mila');

	// A Jack's suit is chosen, can change, and commits only with Play (#57).
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await hand.getByRole('button', { name: 'Select J of clubs', exact: true }).click();
	const play = page.getByRole('button', { name: 'Play', exact: true });
	await expect(play).toBeDisabled();
	await expect(roundStatus(page)).toContainText('Pick a suit for the Jack.');
	const picker = page.getByRole('radiogroup', { name: 'Choose the active suit', exact: true });
	await picker.getByRole('radio', { name: 'spades', exact: true }).click();
	await expect(picker.getByRole('radio', { name: 'spades', exact: true })).toBeChecked();
	await expect(page.getByRole('img', { name: '10 of spades', exact: true })).toHaveCount(0);
	await picker.getByRole('radio', { name: 'diamonds', exact: true }).click();
	// Arrow keys move the choice, as in any radio group.
	await page.keyboard.press('ArrowRight');
	const hearts = picker.getByRole('radio', { name: 'hearts', exact: true });
	await expect(hearts).toBeChecked();
	await expect(hearts).toBeFocused();
	await expect(picker.getByRole('radio', { checked: true })).toHaveCount(1);
	await play.click();
	await expect(page.getByText('Active suit: hearts.', { exact: true })).toBeAttached();
	await expect(page.getByRole('img', { name: 'J of clubs', exact: true })).toBeVisible();
	expect(await fitsWidth(page)).toBe(true);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(page.getByText('Активна масть: черви.', { exact: true })).toBeAttached();
	await expect(roundStatus(page)).toHaveText('Чекаємо на Rafy');
	expect(await fitsWidth(page)).toBe(true);
});

test('a stacked 8 effect waits on its target, who accepts the draw and is skipped', async ({
	page,
	backend
}) => {
	// Seven sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Draw effect table');
	// Rafy opens 9♥; Mila stacks 8♥ 8♦, so Rafy draws four and is skipped.
	await startRound(
		page,
		backend,
		dealDeck([cards('10c 10d Ks Kd'), cards('8h 8d Qc Ac 7s')], card('9h'))
	);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await hand.getByRole('button', { name: 'Select 8 of hearts', exact: true }).click();
	await hand.getByRole('button', { name: 'Select 8 of diamonds', exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	// The table waits on the Pending effect's target (#59).
	await expect(roundStatus(page)).toHaveText(
		'Waiting for Rafy Rafy must draw 4 cards and miss this turn.'
	);
	await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await expect(roundStatus(page)).toHaveText('Чекаємо на Rafy Rafy бере 4 карти і пропускає хід.');
	await page.goto(gameURL);
	// The table renders once the client is live, so the account menu below takes its click.
	await expect(roundStatus(page)).toBeVisible();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await expect(roundStatus(page)).toHaveText('Draw 4 cards and miss this turn.');
	await expect(hand.getByRole('button', { disabled: false })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
	await page.goto(`/uk${new URL(page.url()).search}`);
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(roundStatus(page)).toHaveText('Візьміть 4 карти і пропустіть хід.');
	expect(await fitsWidth(page)).toBe(true);
	await page.getByRole('button', { name: 'Прийняти й узяти 4 карти', exact: true }).click();
	await expect(roundStatus(page)).toHaveText('Чекаємо на Mila');
	const mila = page
		.getByRole('list', { name: 'Гравці', exact: true })
		.getByRole('listitem')
		.filter({ hasText: 'Mila' });
	await expect(mila.getByText('3 карти', { exact: true })).toBeAttached();
	await expect(page.getByText('8 карт', { exact: true })).toHaveCount(0);
});

test('an Ace cancels an incoming 7 when the Table rules allow it', async ({ page, backend }) => {
	// Five sign-ins across two accounts; Firefox needs more than the default budget.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Ace table', {
		configure: (page) =>
			page.getByRole('radio', { name: 'Cancel incoming effect', exact: true }).click()
	});
	// Rafy opens 9♥ and Mila answers with 7♥, which Rafy's A♣ can cancel.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ac 10d Ks Kd'), cards('7h 8d Qc 6c 7s')], card('9h'))
	);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await hand.getByRole('button', { name: 'Select 7 of hearts', exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await expect(roundStatus(page)).toHaveText(
		'Draw 1 card, then take your turn. Or cancel the whole effect with an Ace.'
	);
	const cancel = page.getByRole('button', { name: 'Cancel with the A of clubs', exact: true });
	await expect(cancel).toHaveCount(0);
	await hand.getByRole('button', { name: 'Select A of clubs', exact: true }).click();
	await cancel.click();
	await expect(page.getByRole('img', { name: 'A of clubs', exact: true })).toBeVisible();
	await expect((await recentMoves(page)).first()).toHaveText(
		'Rafy played the A of clubs and cancelled the pending effect.'
	);
	await page.keyboard.press('Escape');

	// A phone held sideways covers the table with a prompt to turn it upright.
	const rotate = page.getByText('Turn your phone upright', { exact: true });
	await expect(rotate).toBeHidden();
	await page.setViewportSize({ width: 844, height: 390 });
	await expect(rotate).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(rotate).toBeHidden();
});

test('a player who goes out on an effect card sees they are out until it lands', async ({
	page,
	backend
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Out table');
	// Mila plays three Kings on the opening 9♥, Rafy answers on diamonds, and Mila goes out on two 8s.
	await startRound(
		page,
		backend,
		dealDeck([cards('Qd 10c 9c Qs'), cards('Kh Kc Kd 8d 8s')], card('9h'))
	);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	for (const suit of ['hearts', 'clubs', 'diamonds'])
		await hand.getByRole('button', { name: `Select K of ${suit}`, exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await hand.getByRole('button', { name: 'Select Q of diamonds', exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	for (const suit of ['diamonds', 'spades'])
		await hand.getByRole('button', { name: `Select 8 of ${suit}`, exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	// The Round ends only once Rafy takes the 8s, but Mila already knows she is out.
	await expect(roundStatus(page)).toContainText("You're out!");
	await expect(
		page.getByRole('button', { name: 'Waiting for the round to end', exact: true })
	).toBeDisabled();

	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: /^Accept and draw/ }).click();
	await expect(roundStatus(page)).toHaveText('Mila emptied their hand. Round 1 is over.');
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	await expect(roundStatus(page)).toHaveText('You emptied your hand. Round 1 is over.');
});

test('a Bridge ends the round on the table, with the full breakdown in a sheet', async ({
	page,
	backend
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Bridge table');
	// Mila holds all four 10s over the opening 9♥ and keeps the Q♦.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ks Kd Qs 9c'), cards('10h 10c 10d 10s Qd')], card('9h'))
	);

	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	const pile = await pileTop(page, '9 of hearts');
	for (const suit of ['hearts', 'clubs', 'diamonds', 'spades'])
		await hand.getByRole('button', { name: `Select 10 of ${suit}`, exact: true }).click();
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	// The winner reads about their own win in the second person.
	await expect(roundStatus(page)).toHaveText('You declared Bridge. Round 1 is over.');
	await expect(page.getByText('You win round 1', { exact: true })).toBeVisible();
	await expect(page.getByText('Waiting for the host to start the next round.')).toBeVisible();
	await expect(hand).toHaveCount(0);
	// The outcome rises over the table without moving it.
	await expect.poll(() => pileTop(page, '10 of spades')).toBe(pile);
	await page.getByRole('button', { name: 'Full breakdown', exact: true }).click();
	const breakdown = page.getByRole('dialog', { name: 'Round 1 breakdown', exact: true });
	const rows = breakdown
		.getByRole('list', { name: 'Full breakdown', exact: true })
		.locator(':scope > li');
	// The winner comes first, then the others by points.
	await expect(rows).toHaveCount(2);
	await expect(rows.first()).toContainText('Mila · You');
	await expect(rows.first().getByLabel('Won the round', { exact: true })).toBeVisible();
	await expect(rows.nth(1)).toContainText('Rafy');
	await expect(breakdown).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Escape');
	// Other players see the winner's name, and the longest allowed one wraps inside the winner
	// card on a narrow phone.
	await setUsername(page, 'W'.repeat(24));
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.setViewportSize({ width: 320, height: 640 });
	await expect(roundStatus(page)).toHaveText(`${'W'.repeat(24)} declared Bridge. Round 1 is over.`);
	const announcement = page.getByText(`${'W'.repeat(24)} wins round 1`, { exact: true });
	await expect(announcement).toBeInViewport({ ratio: 1 });
	expect(await fitsWidth(page)).toBe(true);

	// Desktop keeps players, the table and recent moves in three columns.
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole('heading', { name: 'Recent moves', exact: true })).toBeVisible();
	await expect(
		page.getByRole('list', { name: 'Recent moves', exact: true }).getByRole('listitem')
	).toHaveCount(2);
	await expect(page.getByRole('region', { name: 'Table controls', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Table rules', exact: true })).toHaveCount(0);
	expect(await fitsWidth(page)).toBe(true);
	await page.getByRole('button', { name: 'Start next round', exact: true }).click();
	await expect(page.getByText('Round 2 · Score cutoff 200', { exact: true })).toBeVisible();
});

test('the Host is warned before removing a player, and the sole remaining player wins by forfeit', async ({
	page,
	backend
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await seatGuest(page, backend, 'Interrupted table');
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
	await page.getByRole('button', { name: 'Game menu', exact: true }).click();
	const controls = page.getByRole('region', { name: 'Table controls', exact: true });
	await controls.getByRole('button', { name: 'Remove Mila', exact: true }).click();
	await expect(
		controls.getByRole('status').filter({ hasText: 'they win by forfeit and the game ends' })
	).toBeVisible();
	await controls.getByRole('button', { name: 'Confirm', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(roundStatus(page)).toHaveText('Final ranking The game is over.');
	await expect(page.getByText('Rafy wins by forfeit.', { exact: true })).toBeVisible();
	await expect(
		page.getByText('Mila · removed in round 1, unranked', { exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'Full breakdown', exact: true }).click();
	await expect(
		page.getByRole('dialog', { name: 'Round 1 breakdown', exact: true }).getByRole('listitem')
	).not.toHaveCount(0);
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
	const debugLogs: string[] = [];
	for (const [label, tab] of [
		['page', page],
		['other', other]
	] as const) {
		tab.on('console', (msg) => {
			const text = msg.text();
			if (text.includes('[DEBUG-sw113]') || text.includes('Update did not take over')) {
				debugLogs.push(`[${label}] ${text}`);
			}
		});
	}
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
		page.getByRole('status').filter({ hasText: 'Play the 10 of hearts you drew.' })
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
	await page.getByRole('button', { name: 'Play', exact: true }).click();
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
	try {
		await expect(nextBuildHtml(other)).toHaveCount(1, { timeout: 15_000 });
	} catch (error) {
		const alert = await other
			.getByRole('alert')
			.textContent({ timeout: 1_000 })
			.catch(() => null);
		if (debugLogs.length) console.log(debugLogs.join('\n'));
		if (alert) {
			throw new Error(`Update did not apply (other tab alert: ${alert.trim()})`, { cause: error });
		}
		throw error;
	}
	await expect(nextBuildHtml(page)).toHaveCount(1);
	expect(page.url()).toBe(gamesURL);
	await expect(page.getByRole('link', { name: /Update table/ })).toBeVisible();
});

test.describe('[DEBUG-sw113] takeover repeats', () => {
	test.describe.configure({ retries: 0 });
	for (let repeat = 1; repeat <= 20; repeat++) {
		test(`[DEBUG-sw113] repeat ${repeat}: an update waits while any tab has a live Round or an unresolved move`, async ({
			page,
			context,
			backend,
			deployment
		}) => {
			test.skip(test.info().project.name !== 'chromium', 'Chromium-only temporary repro');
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
			const deck = dealDeck(
				[cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')],
				card('9h'),
				cards('10h')
			);
			backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
			await page.getByRole('button', { name: 'Review and start', exact: true }).click();
			await page.getByRole('button', { name: 'Start first round', exact: true }).click();
			await expect(page.getByRole('button', { name: 'Please wait…', exact: true })).toHaveCount(0);
			await switchAccount(page, backend, gameURL, 'guest@example.com');
			await expect(page.getByRole('status').filter({ hasText: 'Your turn.' })).toBeVisible();

			deployment.release();
			const other = await context.newPage();
			const debugLogs: string[] = [];
			const t0 = Date.now();
			const cdp = await context.newCDPSession(other);
			await cdp.send('ServiceWorker.enable');
			const swVersions = new Map<string, { status: string; runningStatus: string }>();
			cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
				for (const v of versions) {
					swVersions.set(v.versionId, { status: v.status, runningStatus: v.runningStatus });
					debugLogs.push(
						`[+${Date.now() - t0}ms][cdp] sw v=${v.versionId} status=${v.status} running=${v.runningStatus} clients=${v.controlledClients?.length ?? 0}`
					);
				}
			});
			for (const [label, tab] of [
				['page', page],
				['other', other]
			] as const) {
				tab.on('console', (msg) => {
					const text = msg.text();
					if (text.includes('[DEBUG-sw113]') || text.includes('Update did not take over')) {
						debugLogs.push(`[+${Date.now() - t0}ms][${label}] ${text}`);
					}
				});
			}
			await other.goto(deployment.url('/'));
			const reload = other.getByRole('button', { name: 'Reload to update', exact: true });
			await expect(reload).toBeVisible();

			const resumeDraw = backend.pauseNextMutation('rounds:draw');
			await page.getByRole('button', { name: 'Draw', exact: true }).click();
			await reload.click();
			await expect(other.getByRole('alert')).toHaveText(
				'A move is still waiting for confirmation. Try again once it goes through.'
			);
			resumeDraw();
			await expect(
				page.getByRole('status').filter({ hasText: 'Play the 10 of hearts you drew.' })
			).toBeVisible();
			const resumePlay = backend.pauseNextMutation('rounds:play');
			await page.getByRole('button', { name: 'Select 10 of hearts', exact: true }).click();
			await page.getByRole('button', { name: 'Play', exact: true }).click();
			await page.getByRole('link', { name: 'Your games', exact: true }).click();
			await expect(page.getByRole('heading', { name: 'Update table' })).toHaveCount(0);
			await reload.click();
			await expect(other.getByRole('alert')).toHaveText(
				'A move is still waiting for confirmation. Try again once it goes through.'
			);
			resumePlay();
			await expect(
				page.getByRole('button', { name: 'Reload to update', exact: true })
			).toBeVisible();
			await expect
				.poll(() => other.evaluate(async () => (await navigator.locks.query()).held?.length ?? 0))
				.toBe(0);
			await reload.click();
			try {
				await expect(nextBuildHtml(other)).toHaveCount(1, { timeout: 15_000 });
			} catch (error) {
				const alert = await other
					.getByRole('alert')
					.textContent({ timeout: 1_000 })
					.catch(() => null);
				// Post-failure probe: check whether closing `page` or stopping the active worker unblocks takeover.
				await page.close();
				await other.waitForTimeout(1_000);
				const afterClose = await other
					.evaluate(async () => {
						const reg = await navigator.serviceWorker.getRegistration();
						return {
							active: reg?.active?.state,
							waiting: reg?.waiting?.state,
							controller: navigator.serviceWorker.controller?.state
						};
					})
					.catch((e) => `reloaded-or-closed: ${String(e)}`);
				debugLogs.push(
					`[+${Date.now() - t0}ms][probe] after page.close(): ${JSON.stringify(afterClose)}`
				);
				const activeVersionId = [...swVersions.entries()].find(
					([, v]) => v.status === 'activated'
				)?.[0];
				if (activeVersionId) {
					await cdp
						.send('ServiceWorker.stopWorker', { versionId: activeVersionId })
						.catch(() => {});
					await other.waitForTimeout(1_000);
					const afterStop = await other
						.evaluate(async () => {
							const reg = await navigator.serviceWorker.getRegistration();
							return {
								active: reg?.active?.state,
								waiting: reg?.waiting?.state,
								controller: navigator.serviceWorker.controller?.state
							};
						})
						.catch((e) => `reloaded-or-closed: ${String(e)}`);
					debugLogs.push(
						`[+${Date.now() - t0}ms][probe] after stopWorker(${activeVersionId}): ${JSON.stringify(afterStop)}`
					);
				}
				console.log(`[DEBUG-sw113] repeat ${repeat} FAILED logs:\n` + debugLogs.join('\n'));
				if (alert) {
					throw new Error(`Update did not apply (other tab alert: ${alert.trim()})`, {
						cause: error
					});
				}
				throw error;
			}
			await expect(nextBuildHtml(page)).toHaveCount(1);
		});
	}
});
