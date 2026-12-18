import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mswUtils.ts';
import {
  adminDepartmentsQueryOptions,
  type AdminDepartmentsPageData,
} from '@/queries/adminDepartments.ts';
import { routeTree } from '@/routeTree.gen.ts';
import type { AdminUser } from '@/shared/admin/adminData.ts';
import { DepartmentsPage } from '@/shared/settings/DepartmentsPage.tsx';

const facultyUser = (id: string, role: AdminUser['role']): AdminUser => ({
  active: true,
  departmentId: 'DEPT',
  departmentOverrideEndDate: '',
  departmentOverrideId: '',
  departmentOverrideStartDate: '',
  designation: role === 'faculty' ? 'fy' : role,
  email: '',
  employeeId: '',
  hasAppUser: false,
  iamId: id,
  id,
  isActiveInIam: true,
  name: `Faculty ${role}`,
  position: 'Professor',
  role,
});

const response = {
  caoUsers: [
    {
      active: true,
      designation: 'cao',
      email: '',
      id: 'current',
      name: 'Staff current CAO',
    },
    {
      active: true,
      designation: 'nfa',
      email: 'staff@example.test',
      id: 'candidate',
      name: 'Staff candidate',
    },
    {
      active: true,
      designation: 'faculty',
      email: '',
      id: 'split',
      name: 'Staff with faculty appointment',
    },
    {
      active: false,
      designation: 'nfa',
      email: '',
      id: 'inactive',
      name: 'Staff inactive',
    },
    {
      active: true,
      designation: 'admin',
      email: '',
      id: 'admin',
      name: 'Staff admin',
    },
    {
      active: true,
      designation: 'chair',
      email: '',
      id: 'chair',
      name: 'Staff chair',
    },
    {
      active: true,
      designation: 'faculty',
      email: '',
      id: 'unknown',
      name: 'Staff unknown',
    },
  ],
  clusters: [{ caoUserId: 'current', id: '1', name: 'Test cluster' }],
  departments: [
    {
      approvalMode: 'approval',
      chairUserId: null,
      clusterId: '1',
      code: 'DEPT',
      id: 'DEPT',
      name: 'Test department',
      routingEmails: [],
    },
  ],
  facultyUsers: [
    facultyUser('faculty', 'faculty'),
    facultyUser('facadmin', 'admin'),
    facultyUser('faccao', 'cao'),
  ],
};

// jsdom does not implement native dialog methods used by WarningModal.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

let queryClient: QueryClient;
afterEach(() => {
  cleanup();
  queryClient?.clear();
});

function renderDepartments(
  departments: Array<
    Omit<(typeof response.departments)[number], 'chairUserId'> & {
      chairName?: string;
      chairUserId: string | null;
    }
  > = response.departments,
  roles: string[] = ['Admin'],
  initialPath = roles.includes('Admin')
    ? '/admin/departments'
    : '/settings/departments'
) {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.test',
        id: 'admin',
        isEmulating: false,
        name: 'Test Admin',
        roles,
      })
    ),
    http.get('/api/approvalworkspace', () =>
      HttpResponse.json({
        faculty: [],
        leaves: [],
        pendingRequests: [],
        scope: 'cluster',
      })
    ),
    http.get('/api/admin/faculty', () =>
      HttpResponse.json({ departments, facultyUsers: response.facultyUsers })
    ),
    http.get('/api/admin/departments', () =>
      HttpResponse.json({
        ...response,
        caoUsers: response.caoUsers.filter((user) => user.id === 'current'),
        departments,
      })
    ),
    http.get('/api/admin/departments/cao-candidates', () =>
      HttpResponse.json(
        response.caoUsers.filter((user) =>
          ['candidate', 'split', 'unknown'].includes(user.id)
        )
      )
    )
  );
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    context: { queryClient },
    history: createMemoryHistory({
      initialEntries: [initialPath],
    }),
    routeTree,
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  return router;
}

test('department roster includes faculty admins and CAOs, and excludes directory staff', async () => {
  renderDepartments();
  expect(await screen.findByText('CAO: Staff current CAO')).toBeInTheDocument();
  expect(screen.getByText('3 active users')).toBeInTheDocument();
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'Edit Test department chair' })
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Linked users' }));
  const roster = await screen.findByRole('table');
  for (const role of ['faculty', 'admin', 'cao']) {
    expect(within(roster).getByText(`Faculty ${role}`)).toBeInTheDocument();
  }
  expect(within(roster).queryByText(/Staff/)).not.toBeInTheDocument();
});

test('assigned chair outside the accrual roster is displayed without joining the roster or picker', async () => {
  renderDepartments([
    {
      ...response.departments[0],
      chairName: 'Non-accruing Chair',
      chairUserId: 'nonaccruing',
    },
  ]);
  expect(
    await screen.findByText('Chair: Non-accruing Chair')
  ).toBeInTheDocument();
  expect(screen.getByText('3 active users')).toBeInTheDocument();
  expect(screen.getAllByRole('main')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Linked users' }));
  const roster = await screen.findByRole('table');
  expect(
    within(roster).queryByText('Non-accruing Chair')
  ).not.toBeInTheDocument();
});

test('inactive department code opens a support prompt when adding a department', async () => {
  server.use(
    http.post('/api/admin/departments', () =>
      HttpResponse.json(
        {
          code: 'inactive_department_code',
          message:
            'This code is associated with an inactive department. Contact support to request reactivation.',
        },
        { status: 409 }
      )
    )
  );
  renderDepartments();

  fireEvent.change(await screen.findByLabelText('Department code'), {
    target: { value: 'former' },
  });
  fireEvent.change(screen.getByLabelText('Department name'), {
    target: { value: 'Former department' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add department' }));

  const dialog = await screen.findByRole('dialog');
  expect(
    within(dialog).getByText('Department code is inactive')
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText('FORMER', { exact: false })
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole('link', { name: 'Contact Support' })
  ).toHaveAttribute('href', 'https://aggieservice.ucdavis.edu/s/');

  const close = vi.spyOn(HTMLDialogElement.prototype, 'close');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
  expect(close).toHaveBeenCalledOnce();
  close.mockRestore();
});

test.each([
  ['Staff candidate', 'candidate'],
  ['Staff with faculty appointment', 'split'],
  ['Staff unknown', 'unknown'],
])(
  'CAO picker accepts %s and preserves selection through refetch and confirmation',
  async (name, id) => {
    let saved: unknown;
    server.use(
      http.patch('/api/admin/departments/clusters/1', async ({ request }) => {
        saved = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    renderDepartments();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit CAO' }));
    const search = screen.getByPlaceholderText('Search people');
    fireEvent.change(search, { target: { value: 'Staff' } });
    const candidate = await screen.findByRole('button', {
      name: new RegExp(name),
    });
    for (const name of [
      'Staff inactive',
      'Staff admin',
      'Staff chair',
      'Staff current CAO',
    ]) {
      expect(
        screen.queryByRole('button', { name: new RegExp(name) })
      ).not.toBeInTheDocument();
    }
    fireEvent.click(candidate);
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminDepartmentsQueryOptions().queryKey,
      });
    });
    expect(search).toHaveValue(name);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(
      screen.getByText('Staff current CAO', { selector: 'strong' })
    ).toBeInTheDocument();
    expect(screen.getByText(name, { selector: 'strong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change CAO' }));
    await waitFor(() =>
      expect(saved).toEqual({ caoUserId: id, caoUserIdSet: true })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  }
);

test('CAO picker waits for two characters and clears a selection when the query changes', async () => {
  renderDepartments();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit CAO' }));
  const search = screen.getByPlaceholderText('Search people');
  await act(async () => {
    fireEvent.change(search, { target: { value: 'S' } });
  });
  expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
  expect(queryClient.isFetching({ queryKey: ['admin', 'caoCandidates'] })).toBe(
    0
  );
  expect(
    screen.queryByRole('button', { name: /Staff candidate/ })
  ).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'Staff' } });
  fireEvent.click(
    await screen.findByRole('button', { name: /Staff candidate/ })
  );
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  fireEvent.change(search, { target: { value: 'Someone else' } });
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
});

test('CAO picker keeps results from the current query when an older request finishes late', async () => {
  renderDepartments();
  let releaseOld!: () => void;
  let oldStarted!: () => void;
  const oldResponse = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const started = new Promise<void>((resolve) => {
    oldStarted = resolve;
  });
  server.use(
    http.get('/api/admin/departments/cao-candidates', async ({ request }) => {
      const query = new URL(request.url).searchParams.get('query');
      if (query === 'Old') {
        oldStarted();
        await oldResponse;
        return HttpResponse.json([
          {
            active: true,
            designation: 'faculty',
            email: '',
            id: 'old',
            name: 'Old match',
          },
        ]);
      }
      return HttpResponse.json([
        {
          active: true,
          designation: 'faculty',
          email: '',
          id: 'new',
          name: 'New match',
        },
      ]);
    })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit CAO' }));
  const search = screen.getByPlaceholderText('Search people');
  fireEvent.change(search, { target: { value: 'Old' } });
  await started;
  fireEvent.change(search, { target: { value: 'New' } });
  expect(
    await screen.findByRole('button', { name: /New match/ })
  ).toBeInTheDocument();
  await act(async () => {
    releaseOld();
    await oldResponse;
  });
  expect(
    screen.queryByRole('button', { name: /Old match/ })
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /New match/ })).toBeInTheDocument();
});

test('CAO sees settings and rosters with administrative controls hidden', async () => {
  renderDepartments(undefined, ['CAO']);
  expect(
    await screen.findByRole('heading', { name: 'Department settings' })
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/settings'
  );
  expect(screen.getByRole('link', { name: 'Faculty' })).toHaveAttribute(
    'href',
    '/settings/faculty'
  );
  expect(screen.getByRole('link', { name: 'Departments' })).toHaveAttribute(
    'href',
    '/settings/departments'
  );
  expect(screen.getByRole('link', { name: 'Faculty' })).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Status' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Manage Admin' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Edit CAO' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Cluster Settings/ })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Add department' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Add cluster' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Department settings',
  });
  expect(
    within(dialog).getByRole('combobox', { name: 'Approval mode' })
  ).toBeEnabled();
  expect(
    within(dialog).getByLabelText('Add request notification email')
  ).toBeEnabled();
  expect(
    within(dialog).queryByLabelText('Edit Department name')
  ).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText('Cluster')).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Deactivate department' })
  ).not.toBeInTheDocument();
});

test('CAO approval-mode save confirms pending requests and sends only permitted settings', async () => {
  let saved: unknown;
  server.use(
    http.get('/api/admin/departments/DEPT/pending-request-count', () =>
      HttpResponse.json({ pendingRequestCount: 2 })
    ),
    http.patch('/api/admin/departments/DEPT', async ({ request }) => {
      saved = await request.json();
      return new HttpResponse(null, { status: 204 });
    })
  );
  renderDepartments(undefined, ['CAO']);
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Approval mode' }), {
    target: { value: 'auto' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  const confirmation = await screen.findByRole('dialog', {
    name: 'Approve pending requests?',
  });
  expect(saved).toBeUndefined();
  fireEvent.click(
    within(confirmation).getByRole('button', { name: 'Switch to Auto-approve' })
  );
  await waitFor(() =>
    expect(saved).toEqual({
      approvalMode: 'auto',
      approvePendingRequests: true,
      chairUserIdSet: false,
      clusterId: null,
      clusterIdSet: false,
    })
  );
});

test('CAO can assign a department chair through the existing confirmation', async () => {
  let saved: unknown;
  server.use(
    http.patch('/api/admin/departments/DEPT', async ({ request }) => {
      saved = await request.json();
      return new HttpResponse(null, { status: 204 });
    })
  );
  renderDepartments(undefined, ['CAO']);
  fireEvent.click(await screen.findByRole('button', { name: 'Linked users' }));
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Set chair' }))[0]
  );
  const confirmation = await screen.findByRole('dialog', {
    name: 'Add department chair?',
  });
  fireEvent.click(
    within(confirmation).getByRole('button', { name: 'Add chair' })
  );
  await waitFor(() =>
    expect(saved).toMatchObject({
      chairUserId: 'faculty',
      chairUserIdSet: true,
    })
  );
});

test.each(['Admin', 'CAO'])(
  '%s confirms replacing an assigned chair who is absent from the roster',
  async (role) => {
    let saved: unknown;
    const data: AdminDepartmentsPageData = {
      caoUsers: [],
      clusters: [],
      departments: [
        {
          ...response.departments[0],
          approvalMode: 'approval',
          chairName: 'Transferred Chair',
          chairUserId: 'transferred-chair',
        },
      ],
      facultyUsers: response.facultyUsers,
    };
    server.use(
      http.get('/api/admin/departments', () => HttpResponse.json(data)),
      http.patch('/api/admin/departments/DEPT', async ({ request }) => {
        saved = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    queryClient.setQueryData(adminDepartmentsQueryOptions().queryKey, data);
    render(
      <QueryClientProvider client={queryClient}>
        <DepartmentsPage
          canManageStructure={role === 'Admin'}
          onCloseRoster={vi.fn()}
          onOpenRoster={vi.fn()}
          selectedDepartmentId="DEPT"
        />
      </QueryClientProvider>
    );
    const roster = screen.getByRole('table');
    expect(
      within(roster).queryByText('Transferred Chair')
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(roster).getAllByRole('button', { name: 'Set chair' })[0]
    );
    const confirmation = await screen.findByRole('dialog', {
      name: 'Change department chair?',
    });
    expect(
      within(confirmation).getByText('Transferred Chair', {
        selector: 'strong',
      })
    ).toBeInTheDocument();
    expect(
      within(confirmation).queryByRole('button', { name: 'Add chair' })
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(confirmation).getByRole('button', { name: 'Change chair' })
    );
    await waitFor(() =>
      expect(saved).toMatchObject({
        chairUserId: 'faculty',
        chairUserIdSet: true,
      })
    );
  }
);

test('CAO faculty page is read-only', async () => {
  renderDepartments(undefined, ['CAO'], '/settings/faculty');
  expect(
    await screen.findByRole('heading', { name: 'Faculty roster' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('cell', { name: 'Faculty faculty' })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('columnheader', { name: 'Actions' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('columnheader', { name: 'Exclude' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('checkbox', {
      name: 'Show Current Department Overrides',
    })
  ).not.toBeInTheDocument();
});

test('CAO landing page opens departments without loading global status', async () => {
  const router = renderDepartments(undefined, ['CAO'], '/settings');
  expect(
    await screen.findByRole('heading', { name: 'Department settings' })
  ).toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/settings/departments');
});

test.each([
  '/admin',
  '/admin/departments',
  '/admin/faculty',
  '/admin/manage-users',
])('CAO cannot navigate directly to %s', async (path) => {
  renderDepartments(undefined, ['CAO'], path);
  expect(await screen.findByText('403')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Assign Application Admins' })
  ).not.toBeInTheDocument();
});

test('a combined CAO and Admin retains cluster and administrator controls', async () => {
  renderDepartments(undefined, ['CAO', 'Admin']);
  expect(
    await screen.findByRole('button', { name: 'Edit CAO' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Manage Admin' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Cluster Settings/ })
  ).toBeInTheDocument();
});

test.each([
  ['Admin', '/admin/departments'],
  ['CAO', '/settings/departments'],
])(
  '%s roster deep links and back navigation stay in their workspace',
  async (role, path) => {
    const router = renderDepartments(
      undefined,
      [role],
      `${path}?peopleFor=DEPT`
    );
    const roster = await screen.findByRole('table');
    expect(within(roster).getByText('Faculty faculty')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to departments' })
    );
    await screen.findByRole('button', { name: 'Linked users' });
    expect(router.state.location.pathname).toBe(path);
    expect(router.state.location.search).toEqual({});
    fireEvent.click(screen.getByRole('button', { name: 'Linked users' }));
    await screen.findByRole('table');
    expect(router.state.location.pathname).toBe(path);
    expect(router.state.location.search).toEqual({ peopleFor: 'DEPT' });
  }
);

test.each([
  ['Faculty', '/settings'],
  ['Faculty', '/settings/departments'],
  ['Faculty', '/settings/faculty'],
  ['Chair', '/settings'],
  ['Chair', '/settings/departments'],
  ['Chair', '/settings/faculty'],
])('%s cannot access %s without a CAO or Admin role', async (role, path) => {
  const router = renderDepartments(undefined, [role], path);
  expect(await screen.findByText('403')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(path);
});

test('the settings workspace stays read-only for faculty even when an Admin visits it', async () => {
  renderDepartments(undefined, ['Admin'], '/settings/faculty');
  expect(
    await screen.findByRole('heading', { name: 'Faculty roster' })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('columnheader', { name: 'Exclude' })
  ).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Departments' })).toHaveAttribute(
    'href',
    '/settings/departments'
  );
});
