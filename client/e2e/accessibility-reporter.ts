import type { AxeResults } from 'axe-core';
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

type Scan = Pick<AxeResults, 'violations' | 'incomplete'> & { state: string };
type Journey = { scans: Scan[]; status: string; title: string };

function markdown(value: string) {
  return value
    .replaceAll(/\s+/g, ' ')
    .replaceAll(
      /[&*<>[\\\]_`|~]/g,
      (character) => `&#${character.charCodeAt(0)};`
    );
}

function ruleList(rules: Scan['incomplete']) {
  return (
    rules
      .map((rule) => `${markdown(rule.id)} (${rule.nodes.length})`)
      .join(', ') || '—'
  );
}

export function summarize(journeys: Journey[], status: string) {
  const scans = journeys.flatMap((journey) => journey.scans);
  const violations = scans.reduce(
    (total, scan) => total + scan.violations.length,
    0
  );
  const failures = journeys.filter(
    (journey) => !['passed', 'skipped'].includes(journey.status)
  );
  const header = [
    '## Accessibility',
    '',
    `Run outcome: **${status}** · Journeys: ${journeys.length} · Scanned states: ${scans.length} · Violated rule occurrences: ${violations} · Failed journeys: ${failures.length}`,
    '',
  ];
  const details = scans.length
    ? [
        'Journey / state | Violations (elements) | Needs manual review (elements) | Rule errors',
        '--- | --- | --- | ---',
        ...journeys.flatMap((journey) =>
          journey.scans.map((scan) =>
            [
              `${markdown(journey.title)} / ${markdown(scan.state)}`,
              ruleList(scan.violations),
              ruleList(scan.incomplete.filter((rule) => !rule.error)),
              ruleList(scan.incomplete.filter((rule) => rule.error)),
            ].join(' | ')
          )
        ),
      ]
    : ['No states captured. Inspect setup and scan logs.'];
  if (failures.length) {
    details.push(
      '',
      '### Failed journeys',
      '',
      ...failures.map(
        (journey) => `- ${markdown(journey.title)} (${journey.status})`
      )
    );
  }
  const footer = [
    '',
    'See the Playwright HTML report and attached axe JSON for selectors and evidence.',
    '',
  ];
  let summary = [...header, ...details, ...footer].join('\n');
  if (Buffer.byteLength(summary) > 1_000_000) {
    summary = [
      ...header,
      'Full findings exceed the summary size limit.',
      ...footer,
    ].join('\n');
  }
  return { summary, violations };
}

export default class AccessibilityReporter implements Reporter {
  private readonly journeys: Journey[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    const scans = result.attachments.flatMap((attachment) => {
      if (!attachment.name.endsWith('.axe.json') || !attachment.body) {
        return [];
      }
      return [JSON.parse(attachment.body.toString('utf8')) as Scan];
    });
    this.journeys.push({
      scans,
      status: result.status,
      title: test.titlePath().filter(Boolean).join(' / '),
    });
  }

  async onEnd(result: FullResult) {
    const missingScans = !this.journeys.some((journey) => journey.scans.length);
    const status =
      result.status === 'passed' && missingScans ? 'failed' : result.status;
    const { summary, violations } = summarize(this.journeys, status);
    const directory = fileURLToPath(
      new URL('../../output/playwright/', import.meta.url)
    );
    await mkdir(directory, { recursive: true });
    await writeFile(`${directory}/summary.md`, summary);
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
    }
    if (violations && process.env.A11Y_REPORT_ONLY === 'true') {
      process.stdout.write(
        process.env.GITHUB_ACTIONS === 'true'
          ? '::warning::Accessibility findings detected. See the run summary and Playwright report.\n'
          : 'Accessibility findings detected. See output/playwright/summary.md.\n'
      );
    }
    // A suite that silently stops scanning must never report success.
    if (result.status === 'passed' && missingScans) {
      process.stderr.write('No accessibility scans were captured.\n');
      return { status: 'failed' as const };
    }
  }
}
