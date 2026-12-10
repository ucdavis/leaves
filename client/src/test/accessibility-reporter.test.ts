import type { AxeResults } from 'axe-core';
import { expect, it } from 'vitest';
import { summarize } from '../../e2e/accessibility-reporter.ts';

function rule(id: string, error?: { message: string }) {
  return {
    description: id,
    error,
    help: id,
    helpUrl: 'https://example.test/rule',
    id,
    nodes: [
      {
        all: [],
        any: [],
        html: '<button id=example></button>',
        none: [],
        target: ['#example'],
      },
    ],
    tags: [],
  } as AxeResults['violations'][number];
}

it('preserves partial findings and separates manual review from scanner errors', () => {
  const { summary, violations } = summarize(
    [
      {
        scans: [
          {
            incomplete: [
              rule('color-contrast'),
              rule('label', { message: 'Failed rule' }),
            ],
            state: 'dialog | open',
            violations: [rule('button-name')],
          },
        ],
        status: 'failed',
        title: 'Keyboard <journey>',
      },
    ],
    'failed'
  );
  expect(violations).toBe(1);
  expect(summary).toContain('button-name (1) | color-contrast (1) | label (1)');
  expect(summary).toContain('dialog &#124; open');
  expect(summary).toContain('Keyboard &#60;journey&#62; (failed)');
});

it('reports setup failure without claiming any scanned states', () => {
  const { summary } = summarize([], 'failed');
  expect(summary).toContain('Run outcome: **failed**');
  expect(summary).toContain('Scanned states: 0');
  expect(summary).toContain('No states captured');
});

it('keeps summaries below the Actions byte limit while linking to evidence', () => {
  const { summary, violations } = summarize(
    [
      {
        scans: [
          {
            incomplete: [],
            state: '界'.repeat(335_000),
            violations: [rule('label')],
          },
        ],
        status: 'passed',
        title: 'large report',
      },
    ],
    'passed'
  );
  expect(violations).toBe(1);
  expect(Buffer.byteLength(summary)).toBeLessThan(1_000_000);
  expect(summary).toContain('Full findings exceed');
  expect(summary).toContain('Playwright HTML report');
});
