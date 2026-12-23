import { randomUUID } from 'node:crypto';
import { checkAccessibility, checkReflow } from './helpers/accessibility.ts';
import { signInAs } from './helpers/auth.ts';
import { expect, test } from './helpers/test.ts';

test('CAO settings enforce department scope and keep administrative actions restricted', async ({
  page,
}) => {
  await signInAs(page, 'admin', '/admin/departments');
  const code = `T${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  const clusterName = `Other cluster ${code}`;
  expect(
    (
      await page.request.post('/api/admin/departments/clusters', {
        data: { name: clusterName },
      })
    ).status()
  ).toBe(204);
  const all = await (await page.request.get('/api/admin/departments')).json();
  const cluster = all.clusters.find(
    (item: { name: string }) => item.name === clusterName
  );
  expect(
    (
      await page.request.post('/api/admin/departments', {
        data: {
          approvalMode: 'approval',
          clusterId: Number(cluster.id),
          code,
          name: `Other department ${code}`,
        },
      })
    ).status()
  ).toBe(204);

  await signInAs(page, 'cao', '/settings/departments');
  await expect(
    page.getByRole('heading', { name: 'Department settings' })
  ).toBeVisible();
  await expect(page.getByText(clusterName, { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /Cluster Settings/ })
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit CAO' })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Add department' })
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Manage Roles' })
  ).toHaveAttribute('href', '/settings/manage-roles');
  const scoped = await (
    await page.request.get('/api/admin/departments')
  ).json();
  expect(scoped.departments.length).toBeGreaterThan(0);
  expect(
    scoped.departments.some((item: { id: string }) => item.id === code)
  ).toBe(false);
  const ownCode = scoped.departments[0].code;
  const denied = [
    await page.request.patch(`/api/admin/departments/${code}`, {
      data: { approvalMode: 'auto' },
    }),
    await page.request.get(
      `/api/admin/departments/${code}/pending-request-count`
    ),
    await page.request.post(`/api/admin/departments/${code}/routing-emails`, {
      data: { address: 'test@example.test' },
    }),
    await page.request.delete(
      `/api/admin/departments/${code}/routing-emails/1`
    ),
    await page.request.patch(`/api/admin/departments/${ownCode}`, {
      data: { approvalMode: 'auto', name: 'Forbidden' },
    }),
    await page.request.patch(`/api/admin/departments/${ownCode}`, {
      data: { clusterId: Number(cluster.id), clusterIdSet: true },
    }),
    await page.request.post('/api/admin/departments/clusters', {
      data: { name: 'Forbidden' },
    }),
    await page.request.patch(`/api/admin/departments/clusters/${cluster.id}`, {
      data: { name: 'Forbidden' },
    }),
    await page.request.delete(`/api/admin/departments/clusters/${cluster.id}`),
    await page.request.post('/api/admin/departments', {
      data: { code: 'NO', name: 'Forbidden' },
    }),
    await page.request.delete(`/api/admin/departments/${code}`),
    await page.request.get('/api/admin/departments/cao-candidates?query=test'),
    await page.request.get('/api/admin/status'),
    await page.request.get('/api/admin/faculty/with-overrides'),
    await page.request.patch('/api/admin/users/by-iam/nonexistent', {
      data: { active: false },
    }),
  ];
  expect(denied.map((response) => response.status())).toEqual(
    denied.map(() => 403)
  );
  await expect(page).toHaveURL('/settings/departments');
  await expect(
    page.getByRole('link', { exact: true, name: 'Settings' })
  ).toHaveAttribute('href', '/settings');
  await checkAccessibility(page, 'cao-departments');
  await page.getByRole('link', { exact: true, name: 'Faculty' }).click();
  await expect(
    page.getByRole('heading', { name: 'Faculty roster' })
  ).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Exclude' })).toHaveCount(
    0
  );
  await expect(page.getByRole('columnheader', { name: 'Actions' })).toHaveCount(
    0
  );
  await expect(page).toHaveURL('/settings/faculty');
  await checkAccessibility(page, 'cao-faculty-roster');
});

test('CAO can manage routing emails and open department approval and role controls', async ({
  page,
}) => {
  await signInAs(page, 'cao', '/settings/departments');
  await page
    .getByRole('button', { exact: true, name: 'Settings' })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Department settings' });
  await expect(dialog.getByLabel('Approval mode')).toBeEnabled();
  await expect(dialog.getByLabel('Edit Department name')).toHaveCount(0);
  await expect(dialog.getByLabel('Cluster', { exact: true })).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Deactivate department' })
  ).toHaveCount(0);
  await checkAccessibility(page, 'cao-department-settings');
  const email = `cao-${randomUUID()}@example.test`;
  await dialog.getByLabel('Add request notification email').fill(email);
  await dialog.getByRole('button', { name: 'Add email' }).click();
  const row = dialog.getByText(email, { exact: true }).locator('..');
  await expect(row).toBeVisible();
  await row.getByRole('button', { exact: true, name: 'Remove' }).click();
  await expect(dialog.getByText(email, { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Linked users' }).first().click();
  await expect(page.getByRole('table')).toBeVisible();
  const rosterUrl = page.url();
  expect(new URL(rosterUrl).pathname).toBe('/settings/departments');
  expect(new URL(rosterUrl).searchParams.get('peopleFor')).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page).toHaveURL(rosterUrl);
  await expect(page.getByRole('button', { name: 'Set chair' })).toHaveCount(0);
  await page.getByRole('link', { exact: true, name: 'Manage Roles' }).click();
  await expect(page).toHaveURL('/settings/manage-roles');
  await expect(
    page.getByRole('heading', { exact: true, name: 'Manage Roles' })
  ).toBeVisible();
  await expect(
    page.getByRole('combobox', { exact: true, name: 'Role' })
  ).toHaveCount(0);
  await expect(
    page.getByRole('combobox', { exact: true, name: 'Cluster' })
  ).toHaveCount(0);
  await checkAccessibility(page, 'cao-manage-roles');
  await page.getByRole('combobox', { name: 'Person' }).fill('Test Faculty');
  await page.getByRole('option', { name: /Test Faculty/ }).click();
  const departmentPicker = page.getByRole('combobox', { name: 'Department' });
  await departmentPicker.click();
  const departmentOptions = page.getByRole('listbox', {
    name: 'Department choices',
  });
  await expect(departmentOptions).toBeVisible();
  await expect(async () => {
    const triggerBox = await departmentPicker.boundingBox();
    const optionsBox = await departmentOptions.boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(optionsBox).not.toBeNull();
    expect(optionsBox!.y).toBeGreaterThanOrEqual(
      triggerBox!.y + triggerBox!.height
    );
  }).toPass();
  await departmentOptions
    .getByRole('option', { exact: true, name: 'TEST DEPARTMENT' })
    .click();
  await page.getByRole('button', { name: 'Assign role' }).click();
  const confirmation = page.getByRole('dialog', {
    name: 'Add Department chair assignment?',
  });
  await expect(confirmation).toBeVisible();
  await expect(
    confirmation.getByRole('button', { name: 'Add role' })
  ).toBeEnabled();
  await expect(confirmation).toContainText('Test Faculty');
  await expect(confirmation).not.toContainText(/replace/i);
  await checkAccessibility(page, 'cao-chair-confirmation');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirmation).toHaveCount(0);
});

test('CAO settings landing and navigation use settings URLs and admin pages stay restricted', async ({
  page,
}) => {
  await signInAs(page, 'cao', '/team-calendar');
  await page.getByRole('link', { exact: true, name: 'Settings' }).click();
  await expect(page).toHaveURL('/settings/departments');
  await expect(
    page.getByRole('heading', { name: 'Department settings' })
  ).toBeVisible();
  await page.getByRole('link', { exact: true, name: 'Faculty' }).click();
  await expect(page).toHaveURL('/settings/faculty');
  await expect(
    page.getByRole('heading', { name: 'Faculty roster' })
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/settings/departments');
  await page.setViewportSize({ height: 800, width: 320 });
  await checkReflow(page);
  await checkAccessibility(page, 'cao-settings-navigation-narrow');
  for (const path of [
    '/admin',
    '/admin/departments',
    '/admin/faculty',
    '/admin/manage-users',
  ]) {
    await page.goto(path);
    await expect(page.getByText('403', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Cluster Settings/ })
    ).toHaveCount(0);
  }
});
