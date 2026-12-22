import { HttpError } from '@/lib/api.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { hasAdminRole } from '@/shared/auth/roleAccess.ts';
import { adminRolesQueryOptions } from '@/queries/adminRoles.ts';
import { ManageRolesPage } from '@/shared/settings/ManageRolesPage.tsx';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/(authenticated)/admin/manage-users')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    if (!hasAdminRole(user.roles)) {
      throw new HttpError(403, '/admin/manage-users');
    }
  },
  component: ManageRolesPage,
  loader: ({ context }) =>
    context.queryClient.fetchQuery({
      ...adminRolesQueryOptions(),
      staleTime: 0,
    }),
  pendingComponent: () => <ManagementPagePending subject="role" />,
  pendingMs: 0,
  shouldReload: true,
});
