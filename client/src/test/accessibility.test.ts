import type { Page } from '@playwright/test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkAccessibility } from '../../e2e/helpers/accessibility.ts';

const { analyze, attach } = vi.hoisted(() => ({
  analyze: vi.fn(),
  attach: vi.fn(),
}));
vi.mock('@axe-core/playwright', () => ({
  AxeBuilder: class {
    withTags() {
      return { analyze };
    }
  },
}));
vi.mock('@playwright/test', () => ({
  expect: { soft: expect },
  test: { info: () => ({ attach }) },
}));
const screenshot = vi.fn<Page['screenshot']>();
const page = { screenshot } as unknown as Page;
const violations = [{ id: 'button-name', nodes: [{ target: ['#save'] }] }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('A11Y_REPORT_ONLY', 'true');
  analyze.mockResolvedValue({ incomplete: [], violations });
  screenshot.mockResolvedValue(Buffer.from('screenshot'));
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('retains advisory findings even when the screenshot fails', async () => {
  screenshot.mockRejectedValue(new Error('Capture unavailable'));
  await checkAccessibility(page, 'advisory');
  expect(attach).toHaveBeenCalledWith(
    'advisory.axe.json',
    expect.objectContaining({
      body: expect.stringContaining('button-name'),
    })
  );
  expect(attach).toHaveBeenCalledBefore(screenshot);
});

it('fails locally on axe violations', async () => {
  vi.stubEnv('A11Y_REPORT_ONLY', 'false');
  await expect(checkAccessibility(page, 'strict')).rejects.toThrow(
    'button-name'
  );
});

it('fails advisory runs on axe rule exceptions and retains their evidence', async () => {
  analyze.mockResolvedValue({
    incomplete: [{ error: { message: 'Rule failed' }, id: 'label' }],
    violations: [],
  });
  await expect(checkAccessibility(page, 'rule-error')).rejects.toThrow(
    'axe rule errors'
  );
  expect(attach).toHaveBeenCalledWith(
    'rule-error.axe.json',
    expect.objectContaining({
      body: expect.stringContaining('Rule failed'),
    })
  );
});

it('propagates scanner failures even in advisory mode', async () => {
  analyze.mockRejectedValue(new Error('Browser disconnected'));
  await expect(checkAccessibility(page, 'scan-error')).rejects.toThrow(
    'Browser disconnected'
  );
});
