import { checkAccessibility } from './helpers/accessibility.ts';
import { createRequest, prepareRequest } from './helpers/requests.ts';
import { expect, test } from './helpers/test.ts';

test('faculty validates and submits leave using the keyboard', async ({
  page,
}) => {
  const request = await prepareRequest(page);
  await page.goto('/dashboard');
  const report = page
    .getByRole('button', {
      exact: true,
      name: 'Report Leave',
    })
    .first();
  await expect(report).toBeVisible();
  await checkAccessibility(page, 'faculty-dashboard');
  await report.focus();
  await page.keyboard.press('Enter');
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { exact: true, name: 'Close' }) });
  await expect(
    dialog.getByRole('button', { exact: true, name: 'Close' })
  ).toBeFocused();
  await checkAccessibility(page, 'request-initial');
  await page.keyboard.press('Tab');
  const leaveType = dialog.getByRole('combobox', { name: 'Type of Leave' });
  await expect(leaveType).toBeFocused();
  await leaveType.press('Enter');
  const leaveTypes = dialog.getByRole('listbox', {
    name: 'Type of Leave choices',
  });
  await expect(leaveTypes).toBeFocused();
  const vacationIndex = (
    await leaveTypes.getByRole('option').allTextContents()
  ).findIndex((label) => label.includes('Vacation'));
  expect(vacationIndex).toBeGreaterThanOrEqual(0);
  await leaveTypes.press('Home');
  for (let index = 0; index < vacationIndex; index++) {
    await leaveTypes.press('ArrowDown');
  }
  await leaveTypes.press('Enter');
  await expect(leaveType).toContainText('Vacation');
  await dialog.getByLabel('Leave Date').fill(request.startDate);
  const hours = dialog.getByRole('textbox', { exact: false, name: 'Hours' });
  await hours.fill('25');
  await hours.press('Tab');
  await expect(hours).toHaveAttribute('aria-invalid', 'true');
  await expect(hours).toHaveAccessibleDescription(/24 or fewer/);
  await checkAccessibility(page, 'request-validation-error');
  await page.keyboard.press('Shift+Tab');
  await expect(hours).toBeFocused();
  await hours.fill('8');
  await hours.press('Tab');
  await expect(hours).toHaveAttribute('aria-invalid', 'false');
  await dialog
    .getByRole('textbox', { name: 'Submission Comment' })
    .fill(request.note);
  const submit = dialog.getByRole('button', { name: /Submit|Record/ });
  await submit.focus();
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/faculty/requests') &&
      response.request().method() === 'POST'
  );
  await page.keyboard.press('Enter');
  expect((await created).status()).toBe(201);
  await expect(dialog).toHaveCount(0);
  await expect(report).toBeFocused();
  await page.goto('/history');
  await expect(
    page
      .getByRole('table')
      .getByRole('cell', { exact: true, name: 'PendingApproval' })
      .first()
  ).toBeVisible();
  await checkAccessibility(page, 'faculty-submitted-history');
});

test('faculty history reports request details', async ({ page }) => {
  const request = await createRequest(page);
  await page.goto('/history');
  const row = page.getByRole('row').filter({ hasText: 'Vacation' }).first();
  const details = row.getByRole('button').first();
  await details.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Request Detail' });
  await expect(dialog).toContainText(request.note);
  await checkAccessibility(page, 'history-request-detail');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
