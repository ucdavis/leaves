import { randomUUID } from 'node:crypto';
import { checkAccessibility } from './helpers/accessibility.ts';
import { signInAs } from './helpers/auth.ts';
import { expect, test } from './helpers/test.ts';

test('admin table reports populated, filtered and sorted states', async ({
  page,
}) => {
  await signInAs(page, 'admin', '/admin/faculty');
  const table = page.getByRole('table');
  await expect(table.getByRole('cell').first()).toBeVisible();
  await checkAccessibility(page, 'admin-faculty-populated');
  // Locate the existing control without changing its accessibility semantics.
  const search = page.getByPlaceholder(
    'Search name, email, employee ID, or department...'
  );
  await search.fill(randomUUID());
  await expect(table.getByRole('cell')).toHaveCount(0);
  await checkAccessibility(page, 'admin-faculty-empty-results');
  await search.locator('..').getByRole('button').click();
  await expect(search).toHaveValue('');
  await expect(table.getByRole('cell').first()).toBeVisible();
  await table.getByRole('columnheader', { exact: true, name: 'Name' }).click();
  await checkAccessibility(page, 'admin-faculty-sorted');
});

test('admin department dialog associates validation and restores focus', async ({
  page,
}) => {
  await signInAs(page, 'admin', '/admin/departments');
  const settings = page
    .getByRole('button', { exact: true, name: 'Settings' })
    .first();
  await settings.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Department settings' });
  const name = dialog.getByRole('textbox', { name: 'Edit Department name' });
  await expect(name).toBeFocused();
  await checkAccessibility(page, 'admin-department-settings');
  await name.fill('');
  await name.press('Tab');
  await expect(name).toHaveAccessibleDescription(/Department name is required/);
  await checkAccessibility(page, 'admin-department-validation');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(settings).toBeFocused();
});
