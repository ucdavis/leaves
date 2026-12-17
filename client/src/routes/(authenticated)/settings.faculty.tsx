import { createFileRoute } from '@tanstack/react-router';
import { adminFacultyQueryOptions } from '@/queries/adminFaculty.ts';
import { FacultyPage } from '@/shared/settings/FacultyPage.tsx';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';

export const Route = createFileRoute('/(authenticated)/settings/faculty')({
  component: FacultyRoute,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(adminFacultyQueryOptions()),
  pendingComponent: () => <ManagementPagePending subject="faculty" />,
});

function FacultyRoute() {
  return <FacultyPage canManageFaculty={false} />;
}
