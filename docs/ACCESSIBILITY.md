# Accessibility checks

Leaves uses Playwright and axe to scan rendered states against WCAG 2.1 A and AA
rules. Automated checks complement manual review; a clean scan is not a claim of
full accessibility conformance.

## Run in a disposable sandbox

Install the client dependencies and Chromium from the repository root:

```bash
npm ci --prefix client
(cd client && npx playwright install chromium)
npm run check:a11y
```

Docker must be running. `dev/check-accessibility` starts a uniquely named seeded
sandbox, obtains its dynamically assigned app URL, runs the suite, and removes
the sandbox containers, volumes and network on completion or failure. It does
not use a developer database or require changes to `.env` files.

Pass Playwright arguments after `--`, for example:

```bash
./dev/check-accessibility -- --grep 'chair'
```

An explicit `--name` must be unused. The runner rejects existing containers,
volumes or networks before enabling automatic teardown, preserving saved sandbox data.

To use an already running disposable sandbox:

```bash
./dev/sandbox up --name accessibility --json
# Use appUrl from the output:
A11Y_BASE_URL=http://127.0.0.1:<port> npm run test:a11y
./dev/sandbox down --name accessibility
```

The direct `test:a11y` command leaves sandbox lifecycle management to the caller.
Tests create leave requests and decisions, so use a disposable seeded sandbox.
For Linux hosts, install Chromium's system dependencies with
`npx playwright install --with-deps chromium` from `client/`.

## Roles and test data

Each test has a separate browser context. Sign-in helpers use Leaves' existing
local personas and verify the IAM ID and complete role set through
`/api/user/me`:

| Persona | IAM ID     | Roles          |
| ------- | ---------- | -------------- |
| Faculty | devfaculty | Faculty        |
| Chair   | devchair   | Faculty, Chair |
| CAO     | devcao     | CAO            |
| Admin   | devadmin   | Admin          |

Local sign-in is restricted to the `Local` backend environment and loopback
access. It uses real authentication cookies and API authorization. Tests do not
mock `/api/user/me` or replace backend permissions.

Request fixtures use the existing local Faculty, department and cluster
assignments. They allocate unused explicit dates from that Faculty's history,
create unique comments, and target their own records. They do not depend on the
current calendar month or hardcoded database IDs. One worker and no retries keep
mutating journeys independent of execution races. The sandbox is the cleanup
boundary; resetting it removes all test-created data.

## Coverage

- Faculty dashboard, leave dialog, invalid hours and keyboard recovery, actual
  submission, populated history and request-detail dialogs.
- Chair and CAO approval queues, required denial comments, completed decisions
  and status messages.
- Calendar date selection and request details, including a 320 CSS-pixel view.
- Admin faculty table filtering, empty results, clearing search,
  sorted results, department settings and validation.
- Role-specific navigation and Help at 320 CSS pixels. Tables and calendars may
  scroll inside their labeled regions; the page itself must not overflow.

The suite scans the existing UI without remediating findings. Table sorting and
clearing use the current controls; keyboard sorting and return focus from history
details remain part of manual review. Axe rules are not disabled to accommodate
existing violations.

Every scan follows an assertion that the intended state is ready. Keyboard
checks use native controls and focus assertions. Exceptions in the browser and
server responses of 500 or greater fail journeys. External holiday availability
is still exercised through the real app; fixture requests use single days
without holiday exclusions to avoid depending on the current holiday calendar.

## Outcomes and evidence

| Condition                                                   | Local default | CI advisory mode |
| ----------------------------------------------------------- | ------------- | ---------------- |
| Axe violations                                              | Fail          | Warn and report  |
| Axe rule exceptions, scan/setup errors, broken interactions | Fail          | Fail             |
| No tests or no scans                                        | Fail          | Fail             |
| Findings that need manual review                            | Report        | Report           |

Set `A11Y_REPORT_ONLY=true` to reproduce CI behavior locally. A scan saves its
JSON evidence before checking violations, so earlier results survive a later
journey failure. Screenshots of violations are best effort; screenshots and
traces are also retained for failed tests.

Open the HTML report with:

```bash
(cd client && npx playwright show-report ../output/playwright/report)
```

`output/playwright/summary.md` lists findings by journey and state. HTML report
attachments include rule IDs, affected elements, selectors, incomplete checks,
axe version and URL. CI publishes the summary to Actions and keeps an
`accessibility-*` artifact for 14 days; open the downloaded `report` directory
with `playwright show-report`.

The separate Accessibility workflow runs on relevant PRs targeting `main` and
merge-queue checks. It has read-only repository permissions and no deployment
credentials. Deployments run independently. Repository rules are managed
separately; this implementation does not change required checks.

## Manual review and maintenance

For changed UI, complete the task using only the keyboard. Check focus order,
visible focus, modal containment and return focus, labels, error descriptions,
and announcement of status changes. Check text at 200% browser zoom and reflow
at 320 CSS pixels. For critical workflows, ask a practiced screen-reader user to
complete the task and record their browser, reader and findings in the PR.
Screen-reader announcements and 200% browser zoom are not automated by this suite.

When changing a workflow, update its journey and scan the newly exposed states.
Do not hide findings through broad axe exclusions or arbitrary delays. Wait on
the rendered state or a completed request. Keep generic scan/reporting helpers
separate from Leaves role/data fixtures so the approach remains compatible
with Walter's Playwright and axe sandbox checks.
