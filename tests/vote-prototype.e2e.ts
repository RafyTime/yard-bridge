// PROTOTYPE (#110), throwaway: measures each version of the vote panel, and leaves screenshots and a
// table in test-results. CI keeps them as the `playwright-results-chromium` artifact.
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { choices } from '../src/routes/prototype/vote/mock-vote';

// Screen height left by the mobile browser where Playwright's device list gives one.
const sizes = [
	[320, 568],
	[360, 640],
	[375, 667],
	[390, 664],
	[412, 839]
] as const;

for (const locale of ['en', 'uk'] as const)
	for (const viewer of choices.viewer)
		test(`vote panel, ${locale}, ${viewer}`, async ({ page }, info) => {
			test.setTimeout(60_000);
			await page.emulateMedia({ reducedMotion: 'reduce' });
			const rows: string[] = [];
			for (const panel of choices.panel) {
				await page.setViewportSize({ width: 320, height: 568 });
				await page.goto(
					`${locale === 'en' ? '' : `/${locale}`}/prototype/vote?panel=${panel}&viewer=${viewer}`
				);
				await expect(page.locator('[data-probe]')).toBeVisible();
				await page.evaluate(() => document.fonts.ready);
				for (const [width, height] of sizes) {
					await page.setViewportSize({ width, height });
					// Reduced motion applies the layout at once; the page measures itself every 200ms.
					await page.waitForTimeout(300);
					const probe: unknown = JSON.parse(
						(await page.locator('[data-probe]').getAttribute('data-probe')) ?? ''
					);
					const seen = await page.evaluate(() => {
						const button = document.querySelector('[data-winner-card] button');
						if (!button) return 'no card';
						const hit = () => {
							const { left, right, top, bottom } = button.getBoundingClientRect();
							const x = (left + right) / 2;
							return [top + 2, bottom - 2].every((y) =>
								button.contains(document.elementFromPoint(x, y))
							);
						};
						const atRest = hit();
						const area = button.closest<HTMLElement>('.overflow-y-auto')!;
						let scrolled = false;
						for (let y = 0; y <= area.scrollHeight && !scrolled; y += 4) {
							area.scrollTop = y;
							scrolled = hit();
						}
						area.scrollTop = 0;
						return atRest ? 'yes' : scrolled ? 'after scrolling' : 'no';
					});
					rows.push(
						`| ${locale} | ${viewer} | ${panel} | ${width}×${height} | ${Object.values(probe as object).join(' | ')} | ${seen} |`
					);
					if (width === 320 || width === 390)
						await page.screenshot({
							path: info.outputPath(`${locale}-${viewer}-${panel}-${width}.png`)
						});
				}
			}
			writeFileSync(info.outputPath('measurements.md'), `${rows.join('\n')}\n`);
			console.log(rows.join('\n'));
		});

for (const panel of ['breakdown', 'both', 'named'] as const)
	test(`opens the Breakdown before voting and returns to the vote: ${panel}`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await page.goto(`/uk/prototype/vote?panel=${panel}`);
		await page.locator('[data-panel-breakdown]').click();
		await expect(page.getByRole('dialog', { name: 'Підсумки раунду 6' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.getByRole('button', { name: 'Грати далі' }).click();
		await expect(page).toHaveURL(/viewer=voted/);
	});
