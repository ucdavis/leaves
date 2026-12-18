import { createFileRoute } from '@tanstack/react-router';
import { adminFacultyQueryOptions } from '@/queries/adminFaculty.ts';
import { FacultyPage } from '@/shared/settings/FacultyPage.tsx';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';

export const Route = createFileRoute('/(authenticated)/settings/faculty')({
  component: FacultyRoute,
  loader: ({ context }) =>
    context.queryClient.fetchQuery({
      ...adminFacultyQueryOptions(),
      staleTime: 0,
    }),
  pendingComponent: () => <ManagementPagePending subject="faculty" />,
  pendingMs: 0,
  shouldReload: true,
});

function FacultyRoute() {
  return <FacultyPage canManageFaculty={false} />;
}
