import { checkAccessibility, checkReflow } from './helpers/accessibility.ts';
import { signInAs } from './helpers/auth.ts';
import { expect, test } from './helpers/test.ts';

const workspaces = {
  admin: { links: ['Admin', 'Help'], path: '/admin' },
  cao: {
    links: ['CAO Calendar', 'Approvals', 'Settings', 'Help'],
    path: '/team-calendar',
  },
  chair: {
    links: ['Dashboard', 'History', 'Team Calendar', 'Approvals', 'Help'],
    path: '/dashboard',
  },
  faculty: { links: ['Dashboard', 'History', 'Help'], path: '/dashboard' },
} as const;

for (const persona of ['faculty', 'chair', 'cao', 'admin'] as const) {
  test(`${persona} navigation works at a narrow viewport`, async ({ page }) => {
    await page.setViewportSize({ height: 800, width: 320 });
    await signInAs(page, persona, workspaces[persona].path);
    const navigation = page.getByRole('navigation').first();
    for (const name of workspaces[persona].links) {
      await expect(
        navigation.getByRole('link', {
          exact: true,
          name: name === 'Approvals' ? /^Approvals/ : name,
        })
      ).toBeVisible();
    }
    if (persona !== 'admin') {
      await expect(
        navigation.getByRole('link', { exact: true, name: 'Admin' })
      ).toHaveCount(0);
    }
    await checkReflow(page);
    const help = navigation.getByRole('link', { exact: true, name: 'Help' });
    await help.focus();
    await expect(help).toBeFocused();
    await checkAccessibility(page, `${persona}-navigation-narrow`);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/help');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await checkAccessibility(page, `${persona}-help-narrow`);
  });
}
