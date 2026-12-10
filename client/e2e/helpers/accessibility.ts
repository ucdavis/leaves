import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

export async function checkAccessibility(page: Page, state: string) {
  const { incomplete, testEngine, timestamp, url, violations } =
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
  await test.info().attach(`${state}.axe.json`, {
    body: JSON.stringify(
      { incomplete, state, testEngine, timestamp, url, violations },
      null,
      2
    ),
    contentType: 'application/json',
  });
  const ruleErrors = incomplete.filter((rule) => rule.error);
  expect.soft(ruleErrors, `axe rule errors in ${state}`).toEqual([]);
  if (violations.length) {
    try {
      await test.info().attach(`${state}.png`, {
        body: await page.screenshot({ timeout: 3000 }),
        contentType: 'image/png',
      });
    } catch {
      // Findings are already attached; a screenshot failure must not discard them.
      process.stderr.write(`Screenshot unavailable for ${state}.\n`);
    }
  }
  if (process.env.A11Y_REPORT_ONLY !== 'true') {
    expect
      .soft(
        violations.map(({ id, nodes }) => ({
          rule: id,
          targets: nodes.map((node) => node.target),
        })),
        `WCAG 2.1 A/AA violations in ${state}`
      )
      .toEqual([]);
  }
}

export async function checkReflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    width: document.documentElement.scrollWidth,
  }));
  expect(
    dimensions.width,
    'Horizontal scrolling should stay within table/calendar regions.'
  ).toBeLessThanOrEqual(dimensions.viewport);
}
