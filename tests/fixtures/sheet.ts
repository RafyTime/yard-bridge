import { expect, type Locator, type Page } from '@playwright/test';

export const sheetHeight = async (sheet: Locator) =>
	Math.round((await sheet.boundingBox())!.height);

/** The sheet's height once it has stopped moving, whether it was growing or rising into place. */
export async function restingSheetHeight(sheet: Locator) {
	let last = { y: NaN, height: NaN };
	await expect
		.poll(async () => {
			const before = last;
			last = (await sheet.boundingBox())!;
			return last.y === before.y && last.height === before.height;
		})
		.toBe(true);
	return Math.round(last.height);
}

/** Drags from the top of `target`. Events carry their own times, so a flick is one however slow the
 * machine running this is. Chromium only. */
export async function dragFrom(page: Page, target: Locator, by: number, { slow = false } = {}) {
	const box = (await target.boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + 10];
	const start = Date.now() / 1000;
	const session = await page.context().newCDPSession(page);
	const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', dy: number, ms: number) =>
		session.send('Input.dispatchMouseEvent', {
			type,
			x,
			y: y + dy,
			timestamp: start + ms / 1000,
			button: 'left',
			buttons: type === 'mouseReleased' ? 0 : 1,
			clickCount: 1
		});
	await send('mousePressed', 0, 0);
	await send('mouseMoved', by / 2, 16);
	await send('mouseMoved', by, 32);
	// A finger that rests before lifting is no flick.
	await send('mouseReleased', by, slow ? 200 : 40);
	await session.detach();
}
