import { test as base, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { preview, type Plugin } from 'vite';

// Playwright can't route a service worker's own script, and the browser sends no cookies with it,
// so each update test previews the build on a server of its own. After `release()`, that server
// deploys the next build: a service worker with a new version, and pages that `nextBuildPage` finds.
async function deploy() {
	let released = false;
	const nextBuild: Plugin = {
		name: 'yard-bridge-next-build',
		enforce: 'pre',
		configurePreviewServer(server) {
			server.middlewares.use((request, response, next) => {
				if (!released) return next();
				const { pathname } = new URL(request.url ?? '/', 'http://preview');
				nextBuildFile(pathname).then((file) => {
					if (!file) return next();
					response.setHeader('content-type', file.type);
					response.setHeader('cache-control', 'no-cache');
					response.end(file.body);
				}, next);
			});
		}
	};
	const server = await preview({
		plugins: [nextBuild],
		preview: { host: '127.0.0.1', port: 0 },
		logLevel: 'warn'
	});
	const url = server.resolvedUrls?.local[0];
	if (!url) throw new Error('The update test preview server has no local URL.');
	return {
		url: (path: string) => new URL(path, url).href,
		release() {
			released = true;
		},
		close: () => server.close()
	};
}

const marker = '<meta name="yard-bridge-test-build" content="next">';

async function nextBuildFile(pathname: string) {
	if (pathname === '/service-worker.js') {
		const { version }: { version: string } = JSON.parse(
			await readFile('build/_app/version.json', 'utf8')
		);
		const script = await readFile('build/service-worker.js', 'utf8');
		return { type: 'text/javascript', body: script.replaceAll(version, `${version}-next`) };
	}
	// Prerendered pages are served without their extension.
	if (/\.\w+$/.test(pathname)) return null;
	const page = pathname === '/' ? 'index' : pathname.slice(1);
	const html = await readFile(`build/${page}.html`, 'utf8').catch((error: unknown) => {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
		throw error;
	});
	return html && { type: 'text/html', body: html.replace('</head>', `${marker}</head>`) };
}

/** Gives the test its own preview server, closed when the test ends. */
export const test = base.extend<{ deployment: Awaited<ReturnType<typeof deploy>> }>({
	// Playwright reads fixture dependencies from the destructuring pattern, so it must be present.
	// eslint-disable-next-line no-empty-pattern
	deployment: async ({}, use) => {
		const deployment = await deploy();
		try {
			await use(deployment);
		} finally {
			await deployment.close();
		}
	}
});

/**
 * Matches once the page's HTML came from the next build. It checks the served marker only, not
 * which bundles the page loaded.
 */
export function nextBuildHtml(page: Page) {
	return page.locator('meta[name="yard-bridge-test-build"]');
}

// Resolves once the service worker controls the page, which happens on a first visit too.
export async function serviceWorkerControls(page: Page) {
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
		if (navigator.serviceWorker.controller) return;
		await new Promise<void>((resolve) => {
			navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
				once: true
			});
		});
	});
}
