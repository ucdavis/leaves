import type { ReactNode } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import {
  adminDepartmentsQueryOptions,
  type AdminDepartmentsPageData,
} from '@/queries/adminDepartments.ts';
import { adminFacultyQueryOptions } from '@/queries/adminFaculty.ts';
import { routeTree } from '@/routeTree.gen.ts';
import { server } from '@/test/mswUtils.ts';

// Exercise the real settings routes and consumers without the unrelated shell UI.
vi.mock('@/shared/auth/AuthenticatedShell.tsx', () => ({
  AuthenticatedShell: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));

function scopedData(ids: string[]): AdminDepartmentsPageData {
  return {
    caoUsers: [],
    clusters: [],
    departments: ids.map((id) => ({
      approvalMode: 'approval',
      chairName: null,
      chairUserId: null,
      clusterId: null,
      code: id,
      id,
      name: `Department ${id}`,
      routingEmails: [],
    })),
    facultyUsers: ids.map((id) => ({
      active: true,
      departmentId: id,
      departmentOverrideEndDate: '',
      departmentOverrideId: '',
      departmentOverrideStartDate: '',
      designation: 'fy',
      email: `${id}@example.test`,
      employeeId: id,
      hasAppUser: true,
      iamId: id,
      id,
      isActiveInIam: true,
      name: `Faculty ${id}`,
      position: 'Professor',
      role: 'faculty',
    })),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.restoreAllMocks();
});

function renderSettings(path: string) {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'cao@example.test',
        id: 'cao',
        isEmulating: false,
        name: 'Test CAO',
        roles: ['CAO'],
      })
    )
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(queryClient);
  // Both endpoints have cached rows from the CAO's former scope.
  queryClient.setQueryData(
    adminDepartmentsQueryOptions().queryKey,
    scopedData(['A', 'B'])
  );
  queryClient.setQueryData(
    adminFacultyQueryOptions().queryKey,
    scopedData(['A', 'B'])
  );
  const router = createRouter({
    context: { queryClient },
    defaultPendingMinMs: 0,
    defaultStaleTime: Infinity,
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  return { queryClient, router };
}

const pages = [
  {
    endpoint: '/api/admin/departments',
    kind: 'departments',
    queryKey: adminDepartmentsQueryOptions().queryKey,
    rowA: 'Department A',
    rowB: 'Department B',
    subject: 'department',
  },
  {
    endpoint: '/api/admin/faculty',
    kind: 'faculty',
    queryKey: adminFacultyQueryOptions().queryKey,
    rowA: 'Faculty A',
    rowB: 'Faculty B',
    subject: 'faculty',
  },
] as const;

for (const page of pages) {
  test(`${page.kind} revalidates cached scope on entry before showing any rows`, async () => {
    const started = deferred<void>();
    const response = deferred<Response>();
    server.use(
      http.get(page.endpoint, async () => {
        started.resolve();
        return response.promise;
      })
    );
    renderSettings(`/settings/${page.kind}`);
    await started.promise;
    await screen.findByRole('heading', {
      name: `Loading ${page.subject} data`,
    });
    expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
    expect(screen.queryByText(page.rowB)).not.toBeInTheDocument();
    response.resolve(HttpResponse.json(scopedData(['B'])));
    await screen.findByText(page.rowB);
    expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
  });

  test.each([403, 500])(
    `${page.kind} does not reveal cached rows when entry refresh fails with %s`,
    async (status) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      server.use(
        http.get(page.endpoint, () => new HttpResponse(null, { status }))
      );
      renderSettings(`/settings/${page.kind}`);
      await screen.findByRole('heading', {
        name:
          status === 403
            ? 'This area is restricted'
            : 'This page is temporarily unavailable',
      });
      expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
      expect(screen.queryByText(page.rowB)).not.toBeInTheDocument();
    }
  );

  test(`${page.kind} checks scope again when returning to an already visited route`, async () => {
    let refreshing = false;
    const started = deferred<void>();
    const response = deferred<Response>();
    server.use(
      http.get(page.endpoint, () => {
        if (refreshing) {
          started.resolve();
          return response.promise;
        }
        return HttpResponse.json(scopedData(['A', 'B']));
      })
    );
    const { router } = renderSettings(`/settings/${page.kind}`);
    await screen.findByText(page.rowA);
    await act(() => router.navigate({ to: '/about' }));
    refreshing = true;
    let navigation!: Promise<void>;
    act(() => {
      navigation = router.navigate({ to: `/settings/${page.kind}` });
    });
    await started.promise;
    await screen.findByRole('heading', {
      name: `Loading ${page.subject} data`,
    });
    expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
    response.resolve(HttpResponse.json(scopedData(['B'])));
    await act(() => navigation);
    await screen.findByText(page.rowB);
    expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
  });

  test.each(['success', '403', '500', 'paused'])(
    `${page.kind} hides mounted rows during a scope refresh ending in %s`,
    async (outcome) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      let refreshing = false;
      const started = deferred<void>();
      const response = deferred<Response>();
      server.use(
        http.get(page.endpoint, () => {
          if (refreshing) {
            started.resolve();
            return response.promise;
          }
          return HttpResponse.json(scopedData(['A', 'B']));
        })
      );
      const { queryClient } = renderSettings(`/settings/${page.kind}`);
      await screen.findByText(page.rowA);
      refreshing = true;
      if (outcome === 'paused') {
        onlineManager.setOnline(false);
      }
      let refresh!: Promise<void>;
      act(() => {
        refresh = queryClient.invalidateQueries({ queryKey: page.queryKey });
      });
      if (outcome === 'paused') {
        await screen.findByRole('heading', {
          name: `Loading ${page.subject} data`,
        });
        expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
        onlineManager.setOnline(true);
      }
      await started.promise;
      await screen.findByRole('heading', {
        name: `Loading ${page.subject} data`,
      });
      expect(screen.queryByText(page.rowA)).not.toBeInTheDocument();
      expect(screen.queryByText(page.rowB)).not.toBeInTheDocument();
      response.resolve(
        outcome === 'success' || outcome === 'paused'
          ? HttpResponse.json(scopedData(['B']))
          : new HttpResponse(null, { status: Number(outcome) })
      );
      await act(() => refresh);
      if (outcome === 'success' || outcome === 'paused') {
        await screen.findByText(page.rowB);
      } else {
        await screen.findByRole('heading', {
          name:
            outcome === '403'
              ? 'This area is restricted'
              : 'This page is temporarily unavailable',
        });
        expect(screen.queryByText(page.rowB)).not.toBeInTheDocument();
        // The cache still contains the old successful response: consumers must gate it.
        expect(queryClient.getQueryData(page.queryKey)).toMatchObject({
          departments: scopedData(['A', 'B']).departments,
        });
      }
      await waitFor(() =>
        expect(screen.queryByText(page.rowA)).not.toBeInTheDocument()
      );
    }
  );
}
