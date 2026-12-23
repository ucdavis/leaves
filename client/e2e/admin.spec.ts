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

test('role selects focus the listbox and highlight the active keyboard option', async ({
  page,
}) => {
  await signInAs(page, 'admin', '/admin/manage-users');
  const role = page.getByRole('combobox', { exact: true, name: 'Role' });
  await role.focus();
  await page.keyboard.press('Enter');
  const listbox = page.getByRole('listbox', { name: 'Role choices' });
  await expect(listbox).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const active = listbox.getByRole('option', { exact: true, name: 'CAO' });
  await expect(active).toHaveAttribute('data-selected', 'true');
  await expect(listbox).toHaveAttribute(
    'aria-activedescendant',
    (await active.getAttribute('id')) as string
  );
  const inactive = listbox.getByRole('option', { exact: true, name: 'Admin' });
  await expect(async () => {
    const activeBackground = await active.evaluate(
      (element) => getComputedStyle(element).backgroundColor
    );
    const inactiveBackground = await inactive.evaluate(
      (element) => getComputedStyle(element).backgroundColor
    );
    expect(activeBackground).not.toBe(inactiveBackground);
  }).toPass();
  await checkAccessibility(page, 'admin-role-select-keyboard');
  await page.keyboard.press('Enter');
  await expect(role).toContainText('CAO');
  await expect(role).toBeFocused();
  await expect(listbox).toHaveCount(0);
});
