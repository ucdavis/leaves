import { createFileRoute } from '@tanstack/react-router';
import { adminDepartmentsQueryOptions } from '@/queries/adminDepartments.ts';
import { DepartmentsPage } from '@/shared/settings/DepartmentsPage.tsx';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';
import { departmentRouteSearchOptions } from '@/shared/settings/departmentSearch.ts';

export const Route = createFileRoute('/(authenticated)/settings/departments')({
  ...departmentRouteSearchOptions,
  component: DepartmentsRoute,
  loader: ({ context }) =>
    context.queryClient.fetchQuery({
      ...adminDepartmentsQueryOptions(),
      staleTime: 0,
    }),
  pendingComponent: () => <ManagementPagePending subject="department" />,
  pendingMs: 0,
  shouldReload: true,
});

function DepartmentsRoute() {
  const { peopleFor } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <DepartmentsPage
      canManageStructure={false}
      onCloseRoster={() => {
        void navigate({ replace: true, search: {} });
      }}
      onOpenRoster={(departmentId) => {
        void navigate({ search: { peopleFor: departmentId } });
      }}
      selectedDepartmentId={peopleFor}
    />
  );
}
