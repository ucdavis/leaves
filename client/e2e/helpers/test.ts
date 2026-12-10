import { expect, test as base } from '@playwright/test';

export const test = base.extend<{ browserErrors: void }>({
  browserErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('response', (response) => {
        if (
          new URL(response.url()).origin === new URL(page.url()).origin &&
          response.status() >= 500
        ) {
          errors.push(`${response.status()} ${response.url()}`);
        }
      });
      await use();
      expect.soft(errors, 'Browser exceptions and server failures').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
