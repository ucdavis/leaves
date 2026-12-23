import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { http, HttpResponse } from 'msw';
import { userEvent } from '@testing-library/user-event';
import { server } from '@/test/mswUtils.ts';
import { Route } from '@/routes/(authenticated)/admin.manage-users.tsx';
import {
  adminRolesQueryOptions,
  type AdminRolesResponse,
} from '@/queries/adminRoles.ts';
import { UserProvider } from '@/shared/auth/UserContext.tsx';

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

function renderRoute(cachedRoles?: AdminRolesResponse) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (cachedRoles) {
    queryClient.setQueryData(adminRolesQueryOptions().queryKey, cachedRoles);
    // Both route loaders start a fresh scope check, even when cached data is present.
    void queryClient.fetchQuery({ ...adminRolesQueryOptions(), staleTime: 0 });
  }
  const Component = Route.options.component!;
  return render(
    <QueryClientProvider client={queryClient}>
      <UserProvider>
        <Component />
      </UserProvider>
    </QueryClientProvider>
  );
}

test('admin picker searches on demand and retains the selected identity across a roles refetch', async () => {
  const queries: string[] = [];
  let saved: unknown;
  server.use(
    http.get('/api/admin/roles', () =>
      HttpResponse.json({
        assignments: [],
        clusters: [],
        departments: [],
        users: [],
      })
    ),
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.test',
        iamId: 'admin00001',
        id: 'admin-id',
        isEmulating: false,
        name: 'Admin User',
        roles: ['Admin'],
      })
    ),
    http.get('/api/admin/roles/candidates', ({ request }) => {
      queries.push(new URL(request.url).searchParams.get('query')!);
      return HttpResponse.json([
        {
          departmentId: null,
          departmentName: null,
          departmentOptions: [],
          email: 'split@example.test',
          employeeId: '12345678',
          iamId: 'split00001',
          name: 'Split Appointment',
        },
      ]);
    }),
    http.post('/api/admin/roles/admins', async ({ request }) => {
      saved = await request.json();
      return new HttpResponse(null, { status: 204 });
    })
  );
  renderRoute();
  const input = await screen.findByRole('combobox', { name: 'Person' });
  expect(queries).toEqual([]);
  await act(async () => {
    fireEvent.change(input, { target: { value: 's' } });
  });
  expect(queries).toEqual([]);
  fireEvent.change(input, { target: { value: '12345678' } });
  fireEvent.click(
    await screen.findByRole('option', { name: /Split Appointment/ })
  );
  expect(queries).toEqual(['12345678']);
  await act(async () => {
    await queryClient.invalidateQueries({
      queryKey: adminRolesQueryOptions().queryKey,
    });
  });
  expect(await screen.findByRole('combobox', { name: 'Person' })).toHaveValue(
    'Split Appointment'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add admin' }));
  expect(
    screen.getByText('Split Appointment', { selector: 'strong' })
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add role' }));
  await waitFor(() => expect(saved).toEqual({ iamId: 'split00001' }));
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Person' })).toHaveValue('')
  );
});

test('prevents removal of the final active application admin', async () => {
  server.use(
    http.get('/api/admin/roles', () =>
      HttpResponse.json({
        assignments: [
          {
            active: true,
            effectiveEndDate: null,
            effectiveStartDate: null,
            email: 'admin@example.test',
            iamId: 'admin00001',
            id: '1',
            name: 'Admin User',
            targetId: null,
            targetName: null,
            type: 'admin',
          },
        ],
        clusters: [],
        departments: [],
        users: [],
      })
    ),
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.test',
        iamId: 'admin00001',
        id: 'admin-id',
        isEmulating: false,
        name: 'Admin User',
        roles: ['Admin'],
      })
    )
  );

  renderRoute();

  const removeButton = await screen.findByRole('button', { name: 'Remove' });
  expect(removeButton).toBeDisabled();
  const user = userEvent.setup();
  await user.hover(removeButton.parentElement!);
  expect(await screen.findByRole('tooltip')).toHaveTextContent(
    'You cannot remove the last active application administrator. At least one administrator is required.'
  );
});

test('shows inactive application admins so they can be removed', async () => {
  server.use(
    http.get('/api/admin/roles', () =>
      HttpResponse.json({
        assignments: [
          {
            active: false,
            effectiveEndDate: null,
            effectiveStartDate: null,
            email: 'former@example.test',
            employeeId: '12345678',
            iamId: 'former0001',
            id: '1',
            name: 'Former Admin',
            targetId: null,
            targetName: null,
            type: 'admin',
          },
        ],
        clusters: [],
        departments: [],
        users: [],
      })
    ),
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.test',
        iamId: 'admin00001',
        id: 'admin-id',
        isEmulating: false,
        name: 'Admin User',
        roles: ['Admin'],
      })
    )
  );

  renderRoute();

  const status = await screen.findByRole('combobox', {
    name: 'Assignment status',
  });
  expect(status).toHaveTextContent('Active');
  expect(screen.queryByText('Former Admin')).not.toBeInTheDocument();
  fireEvent.click(status);
  fireEvent.click(await screen.findByRole('option', { name: 'All' }));
  expect(await screen.findByText('Former Admin')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
});

test('warns an administrator before removing their own admin access', async () => {
  server.use(
    http.get('/api/admin/roles', () =>
      HttpResponse.json({
        assignments: [
          {
            active: true,
            effectiveEndDate: null,
            effectiveStartDate: null,
            email: 'admin@example.test',
            iamId: 'admin00001',
            id: '1',
            name: 'Admin User',
            targetId: null,
            targetName: null,
            type: 'admin',
          },
          {
            active: true,
            effectiveEndDate: null,
            effectiveStartDate: null,
            email: 'other@example.test',
            iamId: 'other00001',
            id: '2',
            name: 'Other Admin',
            targetId: null,
            targetName: null,
            type: 'admin',
          },
        ],
        clusters: [],
        departments: [],
        users: [],
      })
    ),
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.test',
        iamId: 'admin00001',
        id: 'admin-id',
        isEmulating: false,
        name: 'Admin User',
        roles: ['Admin'],
      })
    )
  );

  renderRoute();

  fireEvent.click(
    await screen
      .findAllByRole('button', { name: 'Remove' })
      .then((buttons) => buttons[0])
  );
  expect(
    await screen.findByText(
      /You are removing your own application admin access/
    )
  ).toBeInTheDocument();
});

const facultyCandidate = {
  departmentId: 'OTHER',
  departmentName: 'Another department',
  departmentOptions: [],
  email: 'faculty@example.test',
  employeeId: '12345678',
  iamId: 'faculty01',
  name: 'Faculty Candidate',
};

const chairAssignment = {
  active: true,
  closed: false,
  effectiveEndDate: null,
  effectiveStartDate: '2026-01-01',
  email: 'old@example.test',
  employeeId: '87654321',
  iamId: 'oldchair',
  id: '10',
  name: 'Previous Chair',
  targetId: 'DEPT',
  targetName: 'Assigned department',
  type: 'chair',
};

function mockRoleWorkspace(roles: string[], assignments: unknown[] = []) {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: '',
        iamId: 'actor',
        id: 'actor',
        isEmulating: false,
        name: 'Role Manager',
        roles,
      })
    ),
    http.get('/api/admin/roles', () =>
      HttpResponse.json({
        assignments,
        clusters: [{ active: true, id: '1', name: 'Assigned cluster' }],
        departments: [
          { active: true, id: 'DEPT', name: 'Assigned department' },
        ],
        users: [],
      })
    ),
    http.get('/api/admin/roles/candidates', () =>
      HttpResponse.json([facultyCandidate])
    )
  );
}

test.each(['Admin', 'CAO'])(
  '%s adds another chair from another department without replacing the current chair',
  async (role) => {
    mockRoleWorkspace([role], [chairAssignment]);
    let saved: unknown;
    let requestedRole: string | null = null;
    server.use(
      http.get('/api/admin/roles/candidates', ({ request }) => {
        requestedRole = new URL(request.url).searchParams.get('role');
        return HttpResponse.json([facultyCandidate]);
      }),
      http.post('/api/admin/roles/chairs', async ({ request }) => {
        saved = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    renderRoute();
    await screen.findByRole('heading', { name: 'Manage Roles' });
    if (role === 'Admin') {
      fireEvent.click(screen.getByRole('combobox', { name: 'Role' }));
      fireEvent.click(
        await screen.findByRole('option', { name: 'Department chair' })
      );
    } else {
      expect(
        screen.queryByRole('combobox', { name: 'Role' })
      ).not.toBeInTheDocument();
    }
    // A single active admin must never prevent chair removal.
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Replace' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: 'Department' }));
    fireEvent.click(
      await screen.findByRole('option', { name: 'Assigned department' })
    );
    expect(
      screen.getByRole('combobox', { name: 'Department' })
    ).toHaveTextContent('Assigned department');
    fireEvent.change(screen.getByRole('combobox', { name: 'Person' }), {
      target: { value: 'Faculty' },
    });
    fireEvent.click(
      await screen.findByRole('option', { name: /Faculty Candidate/ })
    );
    expect(requestedRole).toBe('chair');
    fireEvent.click(screen.getByRole('button', { name: 'Assign role' }));
    expect(
      screen.queryByText('Previous Chair', { selector: 'strong' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Faculty Candidate', { selector: 'strong' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add role' }));
    await waitFor(() =>
      expect(saved).toEqual({ departmentCode: 'DEPT', iamId: 'faculty01' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  }
);

test('admin assigns a CAO to a selected cluster and changing role clears the person', async () => {
  mockRoleWorkspace(['Admin']);
  let saved: unknown;
  server.use(
    http.post('/api/admin/roles/caos', async ({ request }) => {
      saved = await request.json();
      return new HttpResponse(null, { status: 204 });
    })
  );
  renderRoute();
  const person = await screen.findByRole('combobox', { name: 'Person' });
  fireEvent.change(person, { target: { value: 'Faculty' } });
  fireEvent.click(
    await screen.findByRole('option', { name: /Faculty Candidate/ })
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: 'Role' }));
  expect(
    screen.queryByRole('combobox', { name: 'Search Role' })
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('listbox', { name: 'Role choices' })).toHaveFocus()
  );
  await user.keyboard('{ArrowDown}{Enter}');
  expect(person).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Assign role' })).toBeDisabled();
  fireEvent.change(person, { target: { value: 'Faculty' } });
  fireEvent.click(
    await screen.findByRole('option', { name: /Faculty Candidate/ })
  );
  expect(screen.getByRole('button', { name: 'Assign role' })).toBeDisabled();
  fireEvent.click(screen.getByRole('combobox', { name: 'Cluster' }));
  fireEvent.click(
    await screen.findByRole('option', { name: 'Assigned cluster' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Assign role' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add role' }));
  await waitFor(() =>
    expect(saved).toEqual({ clusterId: 1, iamId: 'faculty01' })
  );
});

test('editing a selected person requires selecting a new search result', async () => {
  mockRoleWorkspace(['Admin']);
  renderRoute();
  const person = await screen.findByRole('combobox', { name: 'Person' });
  fireEvent.change(person, { target: { value: 'Faculty' } });
  fireEvent.click(
    await screen.findByRole('option', { name: /Faculty Candidate/ })
  );
  expect(screen.getByRole('button', { name: 'Add admin' })).toBeEnabled();
  fireEvent.change(person, { target: { value: 'Another' } });
  expect(screen.getByRole('button', { name: 'Add admin' })).toBeDisabled();
});

test('search results stay with the latest query when an older request completes late', async () => {
  mockRoleWorkspace(['Admin']);
  let releaseOld!: () => void;
  let notifyStarted!: () => void;
  const oldResponse = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const oldStarted = new Promise<void>((resolve) => {
    notifyStarted = resolve;
  });
  server.use(
    http.get('/api/admin/roles/candidates', async ({ request }) => {
      if (new URL(request.url).searchParams.get('query') === 'Old') {
        notifyStarted();
        await oldResponse;
        return HttpResponse.json([
          { ...facultyCandidate, iamId: 'old', name: 'Old Match' },
        ]);
      }
      return HttpResponse.json([facultyCandidate]);
    })
  );
  renderRoute();
  const person = await screen.findByRole('combobox', { name: 'Person' });
  fireEvent.change(person, { target: { value: 'Old' } });
  await oldStarted;
  fireEvent.change(person, { target: { value: 'Faculty' } });
  expect(
    await screen.findByRole('option', { name: /Faculty Candidate/ })
  ).toBeInTheDocument();
  await act(async () => {
    releaseOld();
    await oldResponse;
  });
  expect(
    screen.queryByRole('option', { name: /Old Match/ })
  ).not.toBeInTheDocument();
});

test('cached assignments from a previous scope stay hidden until roles are revalidated', async () => {
  mockRoleWorkspace(['CAO']);
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get('/api/admin/roles', async () => {
      await ready;
      return HttpResponse.json({
        assignments: [],
        clusters: [],
        departments: [
          { active: true, id: 'DEPT', name: 'Assigned department' },
        ],
        users: [],
      });
    })
  );
  renderRoute({
    assignments: [{ ...chairAssignment, name: 'Foreign Chair', type: 'chair' }],
    clusters: [],
    departments: [{ active: true, id: 'FOREIGN', name: 'Foreign department' }],
    users: [],
  });
  expect(await screen.findByText('Loading role data')).toBeInTheDocument();
  expect(screen.queryByText('Foreign Chair')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('option', { name: 'Foreign department' })
  ).not.toBeInTheDocument();
  await act(async () => {
    release();
    await ready;
  });
  fireEvent.click(await screen.findByRole('combobox', { name: 'Department' }));
  expect(
    await screen.findByRole('option', { name: 'Assigned department' })
  ).toBeInTheDocument();
  expect(screen.queryByText('Foreign Chair')).not.toBeInTheDocument();
});

test('assignment status defaults to active and filters open assignments and closed history', async () => {
  mockRoleWorkspace(
    ['Admin'],
    [
      { ...chairAssignment, id: '9', name: 'Active Chair' },
      { ...chairAssignment, active: false },
      {
        ...chairAssignment,
        active: false,
        closed: true,
        id: '11',
        name: 'Closed Chair',
      },
    ]
  );
  renderRoute();
  const status = await screen.findByRole('combobox', {
    name: 'Assignment status',
  });
  expect(status).toHaveTextContent('Active');
  expect(screen.getByText('Active Chair')).toBeInTheDocument();
  expect(screen.queryByText('Previous Chair')).not.toBeInTheDocument();
  expect(screen.queryByText('Closed Chair')).not.toBeInTheDocument();
  fireEvent.click(status);
  fireEvent.click(await screen.findByRole('option', { name: 'All' }));
  const buttons = screen.getAllByRole('button', { name: 'Remove' });
  expect(buttons).toHaveLength(3);
  expect(buttons[0]).toBeEnabled();
  expect(buttons[1]).toBeEnabled();
  expect(buttons[2]).toBeDisabled();
  fireEvent.click(status);
  fireEvent.click(await screen.findByRole('option', { name: 'Closed' }));
  expect(screen.getByText('Closed Chair')).toBeInTheDocument();
  expect(screen.queryByText('Active Chair')).not.toBeInTheDocument();
  expect(screen.queryByText('Previous Chair')).not.toBeInTheDocument();
});

test('role email search, sorting and pagination survive a removal and scope revalidation', async () => {
  let assignments = Array.from({ length: 22 }, (_, index) => ({
    ...chairAssignment,
    email: `candidate${index}@directory.test`,
    iamId: `candidate${index}`,
    id: String(index),
    name: `Candidate ${String(index).padStart(2, '0')}`,
  }));
  mockRoleWorkspace(['Admin']);
  let holdRefresh = false;
  let releaseRefresh!: () => void;
  let notifyRefreshStarted!: () => void;
  const refreshReady = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  const refreshStarted = new Promise<void>((resolve) => {
    notifyRefreshStarted = resolve;
  });
  server.use(
    http.get('/api/admin/roles', async () => {
      if (holdRefresh) {
        notifyRefreshStarted();
        await refreshReady;
      }
      return HttpResponse.json({
        assignments,
        clusters: [],
        departments: [],
        users: [],
      });
    }),
    http.delete('/api/admin/roles/chairs/:id', ({ params }) => {
      assignments = assignments.filter(({ id }) => id !== params.id);
      holdRefresh = true;
      return new HttpResponse(null, { status: 204 });
    })
  );
  renderRoute();
  const search = await screen.findByPlaceholderText(
    'Search name, email, or employee ID...'
  );
  const user = userEvent.setup();
  await user.type(search, 'candidate11@directory.test');
  expect(screen.getByText('Candidate 11')).toBeInTheDocument();
  expect(screen.queryByText('Candidate 01')).not.toBeInTheDocument();
  expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  await user.clear(search);
  await user.type(search, '@directory.test');
  await user.click(screen.getByRole('columnheader', { name: 'Person' }));
  await user.click(screen.getByRole('columnheader', { name: /Person/ }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const firstRow = screen.getAllByRole('row')[1];
  expect(firstRow).toHaveTextContent('Candidate 11');
  await user.click(within(firstRow).getByRole('button', { name: 'Remove' }));
  await user.click(
    screen.getByRole('button', { name: 'Close out assignment' })
  );
  await refreshStarted;
  expect(await screen.findByText('Loading role data')).toBeInTheDocument();
  expect(screen.queryByText('Candidate 11')).not.toBeInTheDocument();
  await act(async () => {
    releaseRefresh();
    await refreshReady;
  });
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  );
  expect(
    screen.getByPlaceholderText('Search name, email, or employee ID...')
  ).toHaveValue('@directory.test');
  expect(
    screen.getByRole('columnheader', { name: /Person/ })
  ).toHaveTextContent('🔽');
  expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Candidate 10');
});
