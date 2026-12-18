import { createFileRoute } from '@tanstack/react-router';
import { HttpError } from '@/lib/api.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { AdminLayout } from '@/shared/admin/adminLayout.tsx';
import { hasAdminRole } from '@/shared/auth/roleAccess.ts';
import { type RouterContext } from '@/main.tsx';

export const Route = createFileRoute('/(authenticated)/admin')({
  beforeLoad: async ({ context }: { context: RouterContext }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    if (!hasAdminRole(user.roles)) {
      throw new HttpError(403, '/admin');
    }
  },
  component: AdminRoute,
});

function AdminRoute() {
  return <AdminLayout />;
}
