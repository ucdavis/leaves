import { checkAccessibility } from './helpers/accessibility.ts';
import { signInAs } from './helpers/auth.ts';
import { createRequest } from './helpers/requests.ts';
import { expect, test } from './helpers/test.ts';

for (const persona of ['chair', 'cao'] as const) {
  test(`${persona} validates a denial comment and completes a decision`, async ({
    page,
  }) => {
    const request = await createRequest(page);
    await signInAs(page, persona, '/approvals');
    const card = page.getByRole('article').filter({ hasText: request.note });
    await expect(card).toBeVisible();
    await checkAccessibility(page, `${persona}-queue-populated`);
    const deny = card.getByRole('button', { exact: true, name: 'Deny' });
    await deny.focus();
    await page.keyboard.press('Enter');
    const comment = card.getByRole('textbox', { name: 'Decision Comment' });
    await expect(comment).toHaveAttribute('aria-invalid', 'true');
    await expect(comment).toHaveAccessibleDescription(/required when denying/);
    await checkAccessibility(page, `${persona}-denial-validation`);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(comment).toBeFocused();
    await comment.fill('Accessibility review decision');
    await expect(comment).toHaveAttribute('aria-invalid', 'false');
    const decision = persona === 'chair' ? 'Deny' : 'Approve';
    await card.getByRole('button', { exact: true, name: decision }).focus();
    const completed = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/requests/${request.id}/decision`) &&
        response.request().method() === 'POST'
    );
    await page.keyboard.press('Enter');
    expect((await completed).ok()).toBe(true);
    await expect(page.getByRole('status')).toContainText(
      persona === 'chair' ? 'denied' : 'approved'
    );
    await expect(card).toHaveCount(0);
    await checkAccessibility(page, `${persona}-queue-after-decision`);
  });
}
