import { createFileRoute } from '@tanstack/react-router';
import { HttpError } from '@/lib/api.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { canAccessDepartmentSettings } from '@/shared/auth/roleAccess.ts';
import { SettingsLayout } from '@/shared/settings/SettingsLayout.tsx';

export const Route = createFileRoute('/(authenticated)/settings')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    if (!canAccessDepartmentSettings(user.roles)) {
      throw new HttpError(403, '/settings');
    }
  },
  component: SettingsLayout,
});
