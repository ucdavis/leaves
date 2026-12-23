import { useState } from 'react';
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {
  adminDepartmentsQueryOptions,
  createAdminCluster,
  createAdminDepartment,
  deleteAdminCluster,
  deleteAdminDepartment,
  getAdminDepartmentPendingApprovalCount,
  removeAdminDepartmentRoutingEmail,
  updateAdminCluster,
  updateAdminDepartment,
  upsertAdminDepartmentRoutingEmail,
} from '@/queries/adminDepartments.ts';
import { ClusterSettingsModal } from '@/shared/admin/ClusterSettingsModal.tsx';
import { AdminDepartmentCreationPanel } from '@/shared/admin/AdminDepartmentCreationPanel.tsx';
import { DepartmentRow } from '@/shared/admin/DepartmentRow.tsx';
import { DepartmentSettingsModal } from '@/shared/admin/DepartmentSettingsModal.tsx';
import { getAdminMutationErrorMessage } from '@/shared/admin/adminErrors.ts';
import { ArrowLeftIcon, Cog6ToothIcon } from '@heroicons/react/24/outline';
import { statusTextColors } from '@/shared/statusColors.ts';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';

export function DepartmentsPage({
  canManageStructure,
  onCloseRoster: closeRoster,
  onOpenRoster: openRoster,
  selectedDepartmentId,
}: {
  canManageStructure: boolean;
  onCloseRoster: () => void;
  onOpenRoster: (departmentId: string) => void;
  selectedDepartmentId?: string;
}) {
  const queryClient = useQueryClient();
  const { data, error, fetchStatus } = useSuspenseQuery(
    adminDepartmentsQueryOptions()
  );
  const { caoUsers, clusters, departments, facultyUsers } = data;
  const [editingDepartmentId, setEditingDepartmentId] = useState<string | null>(
    null
  );
  const [editingClusterSettingsId, setEditingClusterSettingsId] = useState<
    string | null
  >(null);
  const viewDepartmentId = selectedDepartmentId ?? null;

  const invalidateDepartments = async () => {
    await queryClient.invalidateQueries({
      queryKey: adminDepartmentsQueryOptions().queryKey,
    });
  };

  const createClusterMutation = useMutation({
    mutationFn: createAdminCluster,
    onSuccess: invalidateDepartments,
  });
  const createDepartmentMutation = useMutation({
    mutationFn: createAdminDepartment,
    onSuccess: invalidateDepartments,
  });
  const updateDepartmentMutation = useMutation({
    mutationFn: updateAdminDepartment,
    onSuccess: invalidateDepartments,
  });
  const deleteDepartmentMutation = useMutation({
    mutationFn: deleteAdminDepartment,
    onSuccess: invalidateDepartments,
  });
  const updateClusterMutation = useMutation({
    mutationFn: updateAdminCluster,
    onSuccess: invalidateDepartments,
  });
  const deleteClusterMutation = useMutation({
    mutationFn: deleteAdminCluster,
    onSuccess: invalidateDepartments,
  });
  const upsertRoutingEmailMutation = useMutation({
    mutationFn: upsertAdminDepartmentRoutingEmail,
    onSuccess: invalidateDepartments,
  });
  const removeRoutingEmailMutation = useMutation({
    mutationFn: removeAdminDepartmentRoutingEmail,
    onSuccess: invalidateDepartments,
  });

  // Cached rows must stay hidden until the current scope has been revalidated.
  if (fetchStatus !== 'idle') {
    return <ManagementPagePending subject="department" />;
  }
  if (error) {
    throw error;
  }

  const clusterGroups = clusters.map((cluster) => ({
    ...cluster,
    departments: departments.filter(
      (department) => department.clusterId === cluster.id
    ),
  }));
  const unassignedDepartments = departments.filter(
    (department) => !department.clusterId
  );

  if (viewDepartmentId) {
    const selectedDepartment = departments.find(
      (department) => department.id === viewDepartmentId
    );

    if (selectedDepartment) {
      const departmentUsers = facultyUsers.filter(
        (user) => user.departmentId === selectedDepartment.id
      );

      return (
        <div className="space-y-5">
          <button className="btn btn-ghost" onClick={closeRoster} type="button">
            <ArrowLeftIcon aria-hidden="true" className="h-5 w-5 shrink-0" />
            Back to departments
          </button>

          <section className="card border border-main-border bg-base-100">
            <div className="card-body p-6">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-2xl font-semibold text-primary">
                    {selectedDepartment.name}
                  </h2>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departmentUsers.map((user) => (
                      <tr key={user.id}>
                        <td className="font-semibold">{user.name}</td>
                        <td>
                          {user.email ? (
                            user.email
                          ) : (
                            <span
                              className={`italic ${statusTextColors.danger}`}
                            >
                              Missing
                            </span>
                          )}
                        </td>
                        <td>
                          {selectedDepartment.chairs?.some(
                            (chair) => chair.iamId === user.iamId
                          )
                            ? 'Chair'
                            : 'Faculty'}
                        </td>
                      </tr>
                    ))}
                    {departmentUsers.length === 0 ? (
                      <tr>
                        <td
                          className="py-6 text-sm text-base-content/70"
                          colSpan={3}
                        >
                          There are currently no faculty members assigned to
                          this department.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      );
    }
  }

  const editingDepartment =
    editingDepartmentId === null
      ? null
      : (departments.find(
          (department) => department.id === editingDepartmentId
        ) ?? null);
  const editingClusterSettings =
    editingClusterSettingsId === null
      ? null
      : (clusters.find((cluster) => cluster.id === editingClusterSettingsId) ??
        null);

  return (
    <div className="space-y-6">
      {canManageStructure ? (
        <AdminDepartmentCreationPanel
          clusters={clusters}
          formatError={getAdminMutationErrorMessage}
          onCreateCluster={(name) =>
            createClusterMutation.mutateAsync({ name })
          }
          onCreateDepartment={(input) =>
            createDepartmentMutation.mutateAsync({ input })
          }
        />
      ) : null}

      <h2 className="text-2xl font-semibold text-primary">
        {canManageStructure
          ? 'Department and cluster management'
          : 'Department settings'}
      </h2>

      {clusterGroups.map((cluster) => (
        <section
          className="card border border-main-border bg-base-100"
          key={cluster.id}
        >
          <div className="card-body p-6">
            <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="text-lg font-semibold">{cluster.name}</div>
                <p className="mt-2 text-sm text-base-content/70">
                  CAO:{' '}
                  {(
                    cluster.caoUserIds ??
                    (cluster.caoUserId ? [cluster.caoUserId] : [])
                  )
                    .map(
                      (id) =>
                        caoUsers.find((user) => user.id === id)?.name ?? id
                    )
                    .join(', ') || 'Not assigned'}
                </p>
              </div>

              {canManageStructure ? (
                <div className="flex justify-end">
                  <button
                    aria-label={`Cluster Settings for ${cluster.name}`}
                    className="btn btn-outline self-stretch shrink-0 px-4"
                    onClick={() => setEditingClusterSettingsId(cluster.id)}
                    type="button"
                  >
                    <Cog6ToothIcon
                      aria-hidden="true"
                      className="h-5 w-5 shrink-0"
                    />
                    Cluster Settings
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-3">
              {cluster.departments.map((department) => {
                const linkedUserCount = facultyUsers.filter(
                  (user) => user.departmentId === department.id
                ).length;

                return (
                  <DepartmentRow
                    chairName={
                      department.chairName ??
                      facultyUsers.find(
                        (user) => user.id === department.chairUserId
                      )?.name ??
                      null
                    }
                    department={department}
                    key={department.id}
                    linkedUserCount={linkedUserCount}
                    onOpenRoster={() => openRoster(department.id)}
                    onOpenSettings={() => setEditingDepartmentId(department.id)}
                  />
                );
              })}
            </div>
          </div>
        </section>
      ))}

      {unassignedDepartments.length > 0 ? (
        <section className="card border border-dashed border-main-border bg-base-100">
          <div className="card-body p-6">
            <h2 className="text-lg font-semibold text-base-content/70">
              Unassigned to cluster
            </h2>
            <div className="mt-4 space-y-3">
              {unassignedDepartments.map((department) => (
                <DepartmentRow
                  chairName={
                    department.chairName ??
                    facultyUsers.find(
                      (user) => user.id === department.chairUserId
                    )?.name ??
                    null
                  }
                  department={department}
                  key={department.id}
                  linkedUserCount={
                    facultyUsers.filter(
                      (user) =>
                        user.departmentId === department.id && user.active
                    ).length
                  }
                  onOpenRoster={() => openRoster(department.id)}
                  onOpenSettings={() => setEditingDepartmentId(department.id)}
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {editingDepartment ? (
        <DepartmentSettingsModal
          canManageStructure={canManageStructure}
          clusters={clusters}
          department={editingDepartment}
          formatError={getAdminMutationErrorMessage}
          isDeleting={deleteDepartmentMutation.isPending}
          onClose={() => setEditingDepartmentId(null)}
          onDelete={() =>
            deleteDepartmentMutation
              .mutateAsync({
                departmentId: editingDepartment.id,
              })
              .then(() => {
                setEditingDepartmentId(null);
                if (viewDepartmentId === editingDepartment.id) {
                  closeRoster();
                }
              })
          }
          onGetPendingRequestCount={() =>
            getAdminDepartmentPendingApprovalCount({
              departmentId: editingDepartment.id,
            }).then((response) => response.pendingRequestCount)
          }
          onRemoveRoutingEmail={(emailId) =>
            removeRoutingEmailMutation.mutateAsync({
              departmentId: editingDepartment.id,
              emailId,
            })
          }
          onSave={(updates) =>
            updateDepartmentMutation
              .mutateAsync({
                departmentId: editingDepartment.id,
                updates,
              })
              .then(() => {
                setEditingDepartmentId(null);
              })
          }
          onUpsertRoutingEmail={(email) =>
            upsertRoutingEmailMutation.mutateAsync({
              departmentId: editingDepartment.id,
              email,
            })
          }
        />
      ) : null}

      {canManageStructure && editingClusterSettings ? (
        <ClusterSettingsModal
          cluster={editingClusterSettings}
          departmentCount={
            departments.filter(
              (department) => department.clusterId === editingClusterSettings.id
            ).length
          }
          formatError={getAdminMutationErrorMessage}
          isDeleting={deleteClusterMutation.isPending}
          onClose={() => setEditingClusterSettingsId(null)}
          onDelete={() =>
            deleteClusterMutation
              .mutateAsync({
                clusterId: editingClusterSettings.id,
              })
              .then(() => {
                setEditingClusterSettingsId(null);
              })
          }
          onSave={(updates) =>
            updateClusterMutation
              .mutateAsync({
                clusterId: editingClusterSettings.id,
                updates,
              })
              .then(() => {
                setEditingClusterSettingsId(null);
              })
          }
        />
      ) : null}
    </div>
  );
}
