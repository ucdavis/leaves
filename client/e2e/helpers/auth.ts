import { expect, type Page } from '@playwright/test';

const personas = {
  admin: { iamId: 'devadmin', roles: ['Admin'] },
  cao: { iamId: 'devcao', roles: ['CAO'] },
  chair: { iamId: 'devchair', roles: ['Faculty', 'Chair'] },
  faculty: { iamId: 'devfaculty', roles: ['Faculty'] },
} as const;

export type Persona = keyof typeof personas;

export async function signInAs(page: Page, persona: Persona, path: string) {
  const response = await page.goto(
    `/login?as=${persona}&returnUrl=${encodeURIComponent(path)}`
  );
  expect(
    response?.ok(),
    'Start the seeded sandbox with ./dev/sandbox up.'
  ).toBe(true);
  await expect(page).toHaveURL(path);
  const me = await page.request.get('/api/user/me');
  expect(
    me.ok(),
    'Local persona sign-in requires the Local backend and loopback access.'
  ).toBe(true);
  const user = await me.json();
  expect(user.iamId).toBe(personas[persona].iamId);
  expect([...user.roles].sort()).toEqual([...personas[persona].roles].sort());
}
