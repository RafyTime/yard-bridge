import { defineConfig, devices } from '@playwright/test';

// Chromium's speculative SW warm-up (`DidFindRegistrationForWarmUp`) only checks `kRunning`,
// not `kStopping`, so a warm-up arriving while `skipWaiting()` stops the old worker restarts it
// and wedges the waiting worker in `installed` (#113).
const chromiumLaunchOptions = {
	args: ['--disable-features=SpeculativeServiceWorkerWarmUp']
};

export default defineConfig({
	forbidOnly: !!process.env.CI,
	fullyParallel: true,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI
		? [['github'], ['list'], ['json', { outputFile: 'playwright-report.json' }]]
		: 'list',
	use: { trace: 'retain-on-failure' },
	// Expects a static build in build/ (via test:e2e locally or the build step in CI).
	webServer: { command: 'bun run preview --host 127.0.0.1 --port 4173 --strictPort', port: 4173 },
	testMatch: '**/*.e2e.{ts,js}',
	projects: [
		{ name: 'chromium', use: { browserName: 'chromium', launchOptions: chromiumLaunchOptions } },
		{
			name: 'pixel-auth',
			testMatch: '**/tests/auth.e2e.ts',
			use: { ...devices['Pixel 7'], launchOptions: chromiumLaunchOptions }
		},
		{ name: 'firefox-auth', testMatch: '**/tests/auth.e2e.ts', use: { browserName: 'firefox' } },
		{ name: 'iphone-auth', testMatch: '**/tests/auth.e2e.ts', use: { ...devices['iPhone 13'] } }
	]
});
