import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { HttpError } from '@/lib/api.ts';
import { facultyWithOverridesQueryOptions } from '@/queries/adminFaculty.ts';
import { AdminUserModal } from '@/shared/admin/AdminUserModal.tsx';
import type { AdminUser } from '@/shared/admin/adminData.ts';
import {
  AdminFacultyDataProvider,
  useAdminFacultyData,
} from '@/shared/admin/adminFacultyData.tsx';
import { DataTable } from '@/shared/dataTable.tsx';
import { statusTextColors } from '@/shared/statusColors.ts';
import { Tooltip } from '@/shared/Tooltip.tsx';

type UserRow = AdminUser & {
  departmentName: string;
};

export function FacultyPage({
  canManageFaculty,
}: {
  canManageFaculty: boolean;
}) {
  return (
    <AdminFacultyDataProvider>
      <FacultyPageContent canManageFaculty={canManageFaculty} />
    </AdminFacultyDataProvider>
  );
}

function FacultyPageContent({
  canManageFaculty,
}: {
  canManageFaculty: boolean;
}) {
  const { departments, facultyUsers, updateUser } = useAdminFacultyData();
  const [filterDepartmentId, setFilterDepartmentId] = useState('');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [pendingExcludeChange, setPendingExcludeChange] = useState<{
    nextActive: boolean;
    userId: string;
  } | null>(null);
  const [showFacultyWithOverrides, setShowFacultyWithOverrides] =
    useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const { data: facultyWithOverrides = [] } = useQuery({
    ...facultyWithOverridesQueryOptions(),
    enabled: canManageFaculty && showFacultyWithOverrides,
  });

  const departmentNames = Object.fromEntries(
    departments.map((department) => [department.id, department.name])
  );

  const displayedFacultyUsers = showFacultyWithOverrides
    ? facultyWithOverrides
    : facultyUsers;

  const rows: UserRow[] = displayedFacultyUsers
    .filter((user) => {
      const effectiveActive =
        pendingExcludeChange?.userId === user.id
          ? pendingExcludeChange.nextActive
          : user.active;
      const isPendingExcluded =
        pendingExcludeChange?.userId === user.id && effectiveActive === false;

      return showFacultyWithOverrides || showExcluded
        ? true
        : effectiveActive || isPendingExcluded;
    })
    .filter((user) =>
      filterDepartmentId ? user.departmentId === filterDepartmentId : true
    )
    .map((user) => ({
      ...user,
      departmentName: departmentNames[user.departmentId] ?? 'Not mapped',
    }));

  const columns: ColumnDef<UserRow>[] = [
    {
      accessorKey: 'name',
      cell: ({ row }) => (
        <span className="font-semibold text-base-content">
          {row.original.name}
        </span>
      ),
      header: 'Name',
    },
    {
      accessorKey: 'email',
      cell: ({ row }) =>
        row.original.email ? (
          <span>{row.original.email}</span>
        ) : (
          <span className={`italic ${statusTextColors.danger}`}>Missing</span>
        ),
      header: 'Email',
    },
    {
      accessorKey: 'employeeId',
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.employeeId}</span>
      ),
      header: 'Emp ID',
    },
    {
      accessorKey: 'departmentName',
      cell: ({ row }) =>
        row.original.departmentName === 'Not mapped' ? (
          <Tooltip content="Department is not configured in Leaves.">
            <span>Not mapped</span>
          </Tooltip>
        ) : (
          row.original.departmentName
        ),
      header: 'Department',
    },
    {
      accessorKey: 'role',
      cell: ({ row }) => (
        <div className="flex justify-center">
          <span className="inline-flex rounded-full bg-base-200 px-3 py-1 text-xs font-semibold text-primary">
            {getRoleLabel(row.original.role)}
          </span>
        </div>
      ),
      header: () => <div className="text-center">Role</div>,
    },
    {
      cell: ({ row }) => (
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setEditingUserId(row.original.id)}
          type="button"
        >
          Edit
        </button>
      ),
      header: 'Actions',
      id: 'actions',
    },
    {
      cell: ({ row }) => {
        const isSaving = pendingExcludeChange?.userId === row.original.id;
        const effectiveActive =
          pendingExcludeChange?.userId === row.original.id
            ? pendingExcludeChange.nextActive
            : row.original.active;
        const inputId = `exclude-${row.original.id}`;

        return (
          <div className="flex w-full justify-center">
            <label
              className={isSaving ? 'cursor-progress' : 'cursor-pointer'}
              htmlFor={inputId}
              onClick={(event) => event.stopPropagation()}
            >
              <input
                aria-label={`Exclude ${row.original.name}`}
                checked={!effectiveActive}
                className="checkbox checkbox-sm"
                disabled={pendingExcludeChange !== null}
                id={inputId}
                onChange={async (event) => {
                  if (pendingExcludeChange !== null) {
                    return;
                  }

                  const nextActive = !event.target.checked;
                  setPendingExcludeChange({
                    nextActive,
                    userId: row.original.id,
                  });

                  try {
                    await updateUser(row.original.id, {
                      active: nextActive,
                    });
                  } finally {
                    setPendingExcludeChange((currentChange) =>
                      currentChange?.userId === row.original.id
                        ? null
                        : currentChange
                    );
                  }
                }}
                onClick={(event) => event.stopPropagation()}
                type="checkbox"
              />
            </label>
          </div>
        );
      },
      header: () => <div className="text-center">Exclude</div>,
      id: 'exclude',
    },
  ];

  const editingUser =
    editingUserId === null
      ? null
      : (displayedFacultyUsers.find((user) => user.id === editingUserId) ??
        null);

  return (
    <div className="space-y-6">
      <section className="card border border-main-border bg-base-100">
        <div className="card-body p-6">
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2 max-w-3xl">
              <h2 className="text-lg font-semibold text-primary">
                {canManageFaculty ? 'Faculty management' : 'Faculty roster'}
              </h2>
            </div>
          </div>

          <DataTable
            columns={
              canManageFaculty
                ? columns
                : columns.filter(
                    (column) =>
                      column.id !== 'actions' && column.id !== 'exclude'
                  )
            }
            data={rows}
            filterPlaceholder="Search name, email, employee ID, or department..."
            globalFilter="left"
            initialState={{
              pagination: {
                pageSize: 8,
              },
            }}
            tableActions={
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="w-full sm:w-64">
                  <MultiSelectFilter
                    allowClear={false}
                    allowFlip={false}
                    appearance="select"
                    label="Filter faculty by department"
                    multiple={false}
                    onChange={([value]) => setFilterDepartmentId(value)}
                    options={[
                      { label: 'All departments', value: '' },
                      ...departments.map((department) => ({
                        label: department.name,
                        value: department.id,
                      })),
                    ]}
                    searchable={false}
                    selected={[filterDepartmentId]}
                  />
                </div>

                {canManageFaculty ? (
                  <>
                    <label className="label w-full cursor-pointer gap-3 rounded-xl border border-base-300 px-4 py-2 sm:w-auto sm:flex-none">
                      <span className="label-text text-sm text-base-content">
                        Show Current Department Overrides
                      </span>
                      <input
                        checked={showFacultyWithOverrides}
                        className="toggle toggle-sm"
                        onChange={(event) =>
                          setShowFacultyWithOverrides(event.target.checked)
                        }
                        type="checkbox"
                      />
                    </label>

                    <label className="label w-full cursor-pointer gap-3 rounded-xl border border-base-300 px-4 py-2 sm:w-auto sm:flex-none">
                      <span className="label-text text-sm text-base-content">
                        Show excluded
                      </span>
                      <input
                        checked={showExcluded}
                        className="toggle toggle-sm"
                        onChange={(event) =>
                          setShowExcluded(event.target.checked)
                        }
                        type="checkbox"
                      />
                    </label>
                  </>
                ) : null}
              </div>
            }
          />
        </div>
      </section>

      {canManageFaculty && editingUser ? (
        <AdminUserModal
          departments={departments}
          initialValues={{
            departmentOverrideEndDate: editingUser.departmentOverrideEndDate,
            departmentOverrideId: editingUser.departmentOverrideId,
            departmentOverrideStartDate:
              editingUser.departmentOverrideStartDate,
          }}
          onClose={() => setEditingUserId(null)}
          onSubmit={async (value) => {
            await updateUser(editingUser.id, {
              departmentOverrideEndDate: value.departmentOverrideEndDate,
              departmentOverrideId: value.departmentOverrideId,
              departmentOverrideStartDate: value.departmentOverrideStartDate,
            });
            setEditingUserId(null);
          }}
          submitErrorMessage={getUserUpdateErrorMessage}
          submitLabel="Save changes"
          submittingLabel="Saving..."
          title={`Change ${editingUser.name}'s Department`}
        />
      ) : null}
    </div>
  );
}

function getRoleLabel(role: AdminUser['role']) {
  if (role === 'admin') {
    return 'Admin';
  }

  if (role === 'chair') {
    return 'Chair';
  }

  if (role === 'cao') {
    return 'CAO';
  }

  return 'Faculty';
}

function getUserUpdateErrorMessage(error: unknown) {
  return getUserMutationErrorMessage(
    error,
    'Unable to save the person. Please review the fields and try again.'
  );
}

function getUserMutationErrorMessage(error: unknown, fallbackMessage: string) {
  if (error instanceof HttpError) {
    if (typeof error.body === 'string' && error.body.trim()) {
      return error.body;
    }

    if (error.body && typeof error.body === 'object') {
      const body = error.body as {
        detail?: string;
        errors?: Record<string, string[]>;
        title?: string;
      };

      const validationMessage = body.errors
        ? Object.values(body.errors).flat().find(Boolean)
        : null;

      if (validationMessage) {
        return validationMessage;
      }

      if (body.detail) {
        return body.detail;
      }

      if (body.title) {
        return body.title;
      }
    }

    if (error.status === 409) {
      return 'That user update conflicts with an existing record.';
    }

    return fallbackMessage;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
}
