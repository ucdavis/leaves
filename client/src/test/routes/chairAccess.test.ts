import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { expect, test } from 'vitest';
import { routeTree } from '@/routeTree.gen.ts';
import { meQueryOptions } from '@/queries/user.ts';
import {
  canAccessApprovalWorkspace,
  canAccessFacultyWorkspace,
} from '@/shared/auth/roleAccess.ts';

test.each([
  { faculty: false, roles: ['Chair'], target: '/team-calendar' },
  { faculty: true, roles: ['Faculty', 'Chair'], target: '/dashboard' },
  { faculty: true, roles: ['Faculty'], target: '/dashboard' },
])(
  'routes $roles to $target with the appropriate workspaces',
  async ({ faculty, roles, target }) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(meQueryOptions().queryKey, {
      email: 'chair@example.test',
      id: 'chair',
      isEmulating: false,
      name: 'Chair',
      roles,
    });
    const router = createRouter({
      context: { queryClient },
      history: createMemoryHistory({ initialEntries: ['/'] }),
      routeTree,
    });
    await router.load();
    expect(router.state.location.pathname).toBe(target);
    expect(canAccessFacultyWorkspace(roles)).toBe(faculty);
    expect(canAccessApprovalWorkspace(roles)).toBe(roles.includes('Chair'));
    queryClient.clear();
  }
);
