import { createFileRoute } from '@tanstack/react-router';
import { adminRolesQueryOptions } from '@/queries/adminRoles.ts';
import { ManageRolesPage } from '@/shared/settings/ManageRolesPage.tsx';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';

export const Route = createFileRoute('/(authenticated)/settings/manage-roles')({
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
