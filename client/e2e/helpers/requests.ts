import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { FacultyDashboardResponse } from '../../src/queries/faculty.ts';
import { signInAs } from './auth.ts';

export async function prepareRequest(page: Page) {
  await signInAs(page, 'faculty', '/history');
  const response = await page.request.get('/api/faculty/history');
  expect(response.ok()).toBe(true);
  const history: FacultyDashboardResponse = await response.json();
  const leaveType = history.leaveTypes.find(
    (type) => type.displayName === 'Vacation'
  );
  expect(
    leaveType,
    'Seeded faculty must have a Vacation leave type.'
  ).toBeDefined();
  // Allocate explicit dates from the sandbox's history so reruns cannot overlap.
  let date: string | undefined;
  for (let day = 1; day <= 365; day++) {
    const candidate = new Date(Date.UTC(2026, 9, day))
      .toISOString()
      .slice(0, 10);
    if (
      !history.recentRequests.some(
        (request) =>
          request.status !== 'Denied' &&
          request.startDate <= candidate &&
          request.endDate >= candidate
      )
    ) {
      date = candidate;
      break;
    }
  }
  expect(
    date,
    'No unused fixture date remains; recreate the disposable sandbox.'
  ).toBeDefined();
  return {
    endDate: date!,
    excludeUniversityHolidays: false,
    excludeWeekends: false,
    leaveTypeId: leaveType!.id,
    note: `Accessibility ${randomUUID()}`,
    startDate: date!,
    totalHours: 8,
  };
}

export async function createRequest(page: Page) {
  const request = await prepareRequest(page);
  const response = await page.request.post('/api/faculty/requests', {
    data: request,
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { id }: { id: number } = await response.json();
  return { ...request, id };
}
