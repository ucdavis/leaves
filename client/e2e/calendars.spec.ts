import { checkAccessibility, checkReflow } from './helpers/accessibility.ts';
import { createRequest } from './helpers/requests.ts';
import { expect, test } from './helpers/test.ts';

test('faculty calendar opens dates and request details with the keyboard', async ({
  page,
}) => {
  const request = await createRequest(page);
  await page.goto(`/dashboard?calendarDate=${request.startDate}`);
  const calendar = page.getByRole('region', { name: 'Monthly leave calendar' });
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${request.startDate}T12:00:00`));
  const detail = calendar.getByRole('button', {
    exact: true,
    name: `View Vacation request from ${dateLabel}`,
  });
  await expect(detail).toHaveCount(1);
  await detail.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Request Detail' });
  await expect(dialog).toContainText(request.note);
  await checkAccessibility(page, 'calendar-request-detail');
  await page.keyboard.press('Escape');
  await expect(detail).toBeFocused();
  await page.setViewportSize({ height: 800, width: 320 });
  await checkReflow(page);
  await checkAccessibility(page, 'calendar-narrow');
  const date = detail.locator('..').locator('..');
  await date.focus();
  await page.keyboard.press('Enter');
  // Selecting a date changes the toolbar before a request dialog is opened.
  await expect(
    page.getByRole('button', { name: /Report Leave/ }).last()
  ).toBeEnabled();
  await checkAccessibility(page, 'calendar-date-selected');
});
