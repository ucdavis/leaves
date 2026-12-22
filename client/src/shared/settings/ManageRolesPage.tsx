import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { hasAdminRole } from '@/shared/auth/roleAccess.ts';
import { getDirectorySearchMessage } from '@/shared/admin/directorySearch.ts';
import { useId, useMemo, useState } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
  addAdminAssignment,
  adminRolesQueryOptions,
  roleCandidatesQueryOptions,
  addCaoAssignment,
  addChairAssignment,
  removeRoleAssignment,
  type AdminAssignableRoleType,
  type AdminRoleAssignment,
  type AdminRoleUserOption,
} from '@/queries/adminRoles.ts';
import { getAdminMutationErrorMessage } from '@/shared/admin/adminErrors.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { DataTable } from '@/shared/dataTable.tsx';
import { Tooltip } from '@/shared/Tooltip.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { ManagementPagePending } from '@/shared/settings/ManagementPagePending.tsx';
import { WarningModal } from '@/shared/WarningModal.tsx';

const roleLabels: Record<AdminAssignableRoleType, string> = {
  admin: 'Admin',
  cao: 'CAO',
  chair: 'Department chair',
};

type PendingRoleAction =
  | {
      iamId: string;
      kind: 'add';
      previousName: string | null;
      roleType: AdminAssignableRoleType;
      targetId: string;
      targetName: string | null;
      userName: string;
    }
  | {
      assignment: AdminRoleAssignment;
      kind: 'remove';
    };

export function ManageRolesPage() {
  const currentUser = useUser();
  const queryClient = useQueryClient();
  const {
    data,
    error: queryError,
    fetchStatus,
  } = useSuspenseQuery(adminRolesQueryOptions());
  const canAssignAllRoles = hasAdminRole(currentUser.roles);
  const [selectedRole, setSelectedRole] = useState<AdminAssignableRoleType>(
    canAssignAllRoles ? 'admin' : 'chair'
  );
  const roleType = canAssignAllRoles ? selectedRole : 'chair';
  const [targetId, setTargetId] = useState('');
  const [assignmentStatus, setAssignmentStatus] = useState<
    'all' | 'active' | 'closed'
  >('active');
  // Keep table controls when scope revalidation temporarily unmounts the table.
  const [tableFilter, setTableFilter] = useState('');
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [sorting, setSorting] = useState<SortingState>([]);
  const targets = roleType === 'cao' ? data.clusters : data.departments;
  const selectedTarget = targets.find(
    (target) => target.id === targetId && target.active
  );
  const existingAssignment = data.assignments.find(
    (assignment) =>
      assignment.active &&
      assignment.type === roleType &&
      assignment.targetId === targetId
  );

  const [selectedUser, setSelectedUser] = useState<AdminRoleUserOption | null>(
    null
  );
  const iamId = selectedUser?.iamId ?? '';
  const [personQuery, setPersonQuery] = useState('');
  const [isPersonSearchOpen, setIsPersonSearchOpen] = useState(false);
  const personSearch = useQuery({
    ...roleCandidatesQueryOptions(personQuery, roleType),
    enabled:
      isPersonSearchOpen &&
      personQuery.trim().length >= 2 &&
      personQuery.trim().length <= 128,
  });
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingRoleAction | null>(
    null
  );

  const refreshRoles = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: adminRolesQueryOptions().queryKey,
      }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'departments'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'faculty'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'status'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'roleCandidates'] }),
    ]);
  };

  const addMutation = useMutation({
    mutationFn: (action: Extract<PendingRoleAction, { kind: 'add' }>) => {
      if (action.roleType === 'cao') {
        return addCaoAssignment({
          clusterId: action.targetId,
          iamId: action.iamId,
        });
      }
      if (action.roleType === 'chair') {
        return addChairAssignment({
          departmentCode: action.targetId,
          iamId: action.iamId,
        });
      }
      return addAdminAssignment({ iamId: action.iamId });
    },
    onSuccess: refreshRoles,
  });
  const removeMutation = useMutation({
    mutationFn: removeRoleAssignment,
    onSuccess: refreshRoles,
  });

  const isSaving = addMutation.isPending || removeMutation.isPending;

  const selectedUserName = selectedUser?.name ?? iamId;
  const currentUserIamId = currentUser.iamId?.trim().toLowerCase();
  const assignmentRows = useMemo(
    () =>
      data.assignments.filter(
        (assignment) =>
          (canAssignAllRoles || assignment.type === 'chair') &&
          (assignmentStatus === 'all' ||
            (assignmentStatus === 'active'
              ? assignment.active
              : assignment.closed))
      ),
    [data.assignments, canAssignAllRoles, assignmentStatus]
  );
  const activeAdminCount = data.assignments.filter(
    (assignment) => assignment.type === 'admin' && assignment.active
  ).length;
  const resetForm = () => {
    setSelectedUser(null);
    setPersonQuery('');
    setIsPersonSearchOpen(false);
  };

  const handleAdd = async (
    action: Extract<PendingRoleAction, { kind: 'add' }>
  ) => {
    setError(null);

    try {
      await addMutation.mutateAsync(action);

      resetForm();
      return true;
    } catch (addError) {
      setError(getAdminMutationErrorMessage(addError));
      return false;
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) {
      return;
    }

    if (pendingAction.kind === 'add') {
      const succeeded = await handleAdd(pendingAction);
      if (succeeded) {
        setPendingAction(null);
      }

      return;
    } else {
      setError(null);

      try {
        await removeMutation.mutateAsync({
          id: pendingAction.assignment.id,
          type: pendingAction.assignment.type,
        });
      } catch (removeError) {
        setError(getAdminMutationErrorMessage(removeError));
        return;
      }
    }

    setPendingAction(null);
  };

  const columns = useMemo<ColumnDef<AdminRoleAssignment>[]>(
    () => [
      {
        accessorKey: 'type',
        cell: ({ row }) => roleLabels[row.original.type],
        header: 'Role',
      },
      {
        accessorKey: 'name',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-base-content">
              {row.original.name}
            </div>
            <div className="text-xs text-base-content/70">
              {row.original.email || row.original.iamId}
            </div>
          </div>
        ),
        header: 'Person',
      },
      {
        accessorKey: 'email',
        header: 'Email',
      },
      {
        accessorKey: 'targetName',
        cell: ({ row }) => row.original.targetName ?? 'Application-wide',
        header: 'Scope',
      },
      {
        accessorKey: 'active',
        cell: ({ row }) =>
          row.original.closed
            ? 'Closed'
            : row.original.active
              ? 'Active'
              : 'Inactive',
        header: 'Status',
      },
      {
        accessorKey: 'employeeId',
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.employeeId}</span>
        ),
        header: 'Emp ID',
      },
      {
        cell: ({ row }) => {
          const isLastActiveAdmin =
            row.original.type === 'admin' &&
            row.original.active &&
            activeAdminCount === 1;
          const isRemovalDisabled =
            isSaving ||
            isLastActiveAdmin ||
            (row.original.type !== 'admin' && row.original.closed);
          const removeButton = (
            <button
              className={`btn btn-ghost btn-sm -ml-3 ${
                isRemovalDisabled
                  ? 'cursor-not-allowed text-base-content/70'
                  : 'text-rose-700'
              }`}
              disabled={isRemovalDisabled}
              onClick={() =>
                setPendingAction({
                  assignment: row.original,
                  kind: 'remove',
                })
              }
              type="button"
            >
              Remove
            </button>
          );

          return isLastActiveAdmin ? (
            <Tooltip
              content={tooltipDefinitions.lastApplicationAdministrator}
              placement="left"
            >
              {removeButton}
            </Tooltip>
          ) : (
            removeButton
          );
        },
        header: 'Actions',
        id: 'actions',
      },
    ],
    [activeAdminCount, isSaving]
  );

  // Do not expose cached assignments from a previous permission scope while revalidating.
  if (fetchStatus !== 'idle') {
    return <ManagementPagePending subject="role" />;
  }
  if (queryError) {
    throw queryError;
  }

  return (
    <div className="space-y-6">
      <section className="card border border-main-border bg-base-100">
        <div className="card-body p-6">
          <h2 className="text-2xl font-semibold text-primary">Manage Roles</h2>

          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
            {canAssignAllRoles ? (
              <div className="form-control">
                <span className="label-text font-medium">Role</span>
                <div className="mt-2">
                  <MultiSelectFilter
                    allowClear={false}
                    allowFlip={false}
                    appearance="select"
                    disabled={isSaving}
                    label="Role"
                    multiple={false}
                    onChange={([value]) => {
                      setSelectedRole(value as AdminAssignableRoleType);
                      setTargetId('');
                      resetForm();
                      setError(null);
                    }}
                    options={[
                      { label: 'Admin', value: 'admin' },
                      { label: 'CAO', value: 'cao' },
                      { label: 'Department chair', value: 'chair' },
                    ]}
                    searchable={false}
                    selected={[roleType]}
                  />
                </div>
              </div>
            ) : (
              <p className="font-medium">Assign department chairs</p>
            )}
            <label className="form-control">
              <span className="label-text font-medium">Person</span>
              <PersonSearchField
                isOpen={isPersonSearchOpen}
                isSearching={personSearch.isFetching}
                onChangeOpen={setIsPersonSearchOpen}
                onChangeQuery={(value) => {
                  setPersonQuery(value);
                  setSelectedUser(null);
                  setIsPersonSearchOpen(true);
                }}
                onSelectUser={(user) => {
                  setSelectedUser(user);
                  setPersonQuery(user.name);
                  setIsPersonSearchOpen(false);
                  setError(null);
                }}
                query={personQuery}
                searchFailed={personSearch.isError}
                selectedIamId={iamId}
                users={personSearch.data ?? []}
              />
            </label>

            {roleType !== 'admin' ? (
              <label className="form-control">
                <span className="label-text font-medium">
                  {roleType === 'cao' ? 'Cluster' : 'Department'}
                </span>
                <select
                  className="select select-bordered mt-2 w-full"
                  disabled={isSaving}
                  onChange={(event) => {
                    setTargetId(event.target.value);
                    setError(null);
                  }}
                  value={targetId}
                >
                  <option value="">
                    Select {roleType === 'cao' ? 'a cluster' : 'a department'}
                  </option>
                  {targets
                    .filter((target) => target.active)
                    .map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            <button
              className={`btn btn-primary lg:self-end ${
                !pendingAction && error ? 'enabled:text-primary-content/85' : ''
              }`}
              disabled={
                isSaving || !iamId || (roleType !== 'admin' && !selectedTarget)
              }
              onClick={() =>
                setPendingAction({
                  iamId,
                  kind: 'add',
                  previousName:
                    roleType !== 'admin'
                      ? (existingAssignment?.name ?? null)
                      : null,
                  roleType,
                  targetId,
                  targetName:
                    roleType !== 'admin'
                      ? (selectedTarget?.name ?? null)
                      : null,
                  userName: selectedUserName,
                })
              }
              type="button"
            >
              {isSaving
                ? 'Saving...'
                : roleType === 'admin'
                  ? 'Add admin'
                  : existingAssignment
                    ? 'Replace assignment'
                    : 'Assign role'}
            </button>
          </div>

          {roleType !== 'admin' && existingAssignment ? (
            <p className="mt-3 text-sm text-base-content/70">
              Current {roleLabels[roleType]}: {existingAssignment.name}
            </p>
          ) : null}
          {!pendingAction && error ? (
            <div className="alert alert-error alert-soft mt-4">{error}</div>
          ) : null}
        </div>
      </section>

      <section className="card border border-main-border bg-base-100">
        <div className="card-body p-6">
          <h2 className="text-lg font-semibold text-primary">
            Role assignments
          </h2>
          <div className="mt-5">
            <DataTable
              columns={columns}
              data={assignmentRows}
              filterPlaceholder="Search name, email, or employee ID..."
              globalFilter="left"
              initialState={{
                columnVisibility: { email: false },
              }}
              onGlobalFilterChange={setTableFilter}
              onPaginationChange={setPagination}
              onSortingChange={setSorting}
              state={{ globalFilter: tableFilter, pagination, sorting }}
              tableActions={(table) => (
                <div className="flex items-center gap-3">
                  <span className="shrink-0 font-medium">
                    Assignment status
                  </span>
                  <div className="w-32">
                    <MultiSelectFilter
                      allowClear={false}
                      allowFlip={false}
                      appearance="select"
                      label="Assignment status"
                      multiple={false}
                      onChange={([value]) => {
                        setAssignmentStatus(
                          value as 'all' | 'active' | 'closed'
                        );
                        table.setPageIndex(0);
                      }}
                      options={[
                        { label: 'All', value: 'all' },
                        { label: 'Active', value: 'active' },
                        { label: 'Closed', value: 'closed' },
                      ]}
                      searchable={false}
                      selected={[assignmentStatus]}
                    />
                  </div>
                </div>
              )}
              tableClassName="table-fixed"
            />
          </div>
        </div>
      </section>

      {pendingAction ? (
        <RoleWarningModal
          action={pendingAction}
          errorMessage={error}
          isRemovingSelf={
            pendingAction.kind === 'remove' &&
            pendingAction.assignment.type === 'admin' &&
            Boolean(currentUserIamId) &&
            pendingAction.assignment.iamId.trim().toLowerCase() ===
              currentUserIamId
          }
          isSaving={isSaving}
          onCancel={() => {
            setPendingAction(null);
            setError(null);
          }}
          onConfirm={() => {
            void handleConfirmAction();
          }}
        />
      ) : null}
    </div>
  );
}

function getRoleWarningModalText(action: PendingRoleAction) {
  const isAdd = action.kind === 'add';
  const roleType = isAdd ? action.roleType : action.assignment.type;
  const title = isAdd
    ? `${action.previousName ? 'Replace' : 'Add'} ${roleLabels[roleType]} assignment?`
    : roleType === 'admin'
      ? 'Remove admin assignment?'
      : `Close out ${roleLabels[roleType]} assignment?`;
  const confirmLabel = isAdd
    ? action.previousName
      ? 'Replace role'
      : 'Add role'
    : roleType === 'admin'
      ? 'Remove'
      : 'Close out assignment';
  const personName = isAdd ? action.userName : action.assignment.name;
  const scopeName = isAdd
    ? (action.targetName ?? 'Application-wide')
    : (action.assignment.targetName ?? 'Application-wide');
  const message = isAdd ? (
    <span>
      This will grant {roleLabels[roleType]} access to{' '}
      <strong>{personName}</strong>
      {scopeName === 'Application-wide' ? (
        ''
      ) : (
        <>
          {' '}
          for <strong>{scopeName}</strong>
        </>
      )}
      .
    </span>
  ) : roleType === 'admin' ? (
    <span>
      This will remove application admin access for{' '}
      <strong>{personName}</strong>.
    </span>
  ) : (
    <span>
      This will close the active {roleLabels[roleType]} assignment for{' '}
      <strong>{personName}</strong> in <strong>{scopeName}</strong>.
    </span>
  );

  return {
    confirmLabel,
    message,
    title,
  };
}

function RoleWarningModal({
  action,
  errorMessage,
  isRemovingSelf,
  isSaving,
  onCancel,
  onConfirm,
}: {
  action: PendingRoleAction;
  errorMessage: string | null;
  isRemovingSelf: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { confirmLabel, message, title } = getRoleWarningModalText(action);

  return (
    <WarningModal
      confirmLabel={confirmLabel}
      errorMessage={errorMessage}
      isConfirmDisabled={Boolean(errorMessage)}
      isSaving={isSaving}
      onCancel={onCancel}
      onConfirm={onConfirm}
      title={title}
    >
      {message}
      {action.kind === 'add' && action.previousName ? (
        <p className="mt-3">
          This will replace <strong>{action.previousName}</strong> effective
          immediately. The previous assignment will remain in the history.
        </p>
      ) : null}
      {isRemovingSelf ? (
        <p className="mt-3 font-semibold">
          You are removing your own application admin access. You will no longer
          be able to access this administrative area.
        </p>
      ) : null}
    </WarningModal>
  );
}

export function PersonSearchField({
  isOpen,
  isSearching,
  onChangeOpen,
  onChangeQuery,
  onSelectUser,
  query,
  searchFailed,
  selectedIamId,
  users,
}: {
  isOpen: boolean;
  isSearching: boolean;
  onChangeOpen: (value: boolean) => void;
  onChangeQuery: (value: string) => void;
  onSelectUser: (user: AdminRoleUserOption) => void;
  query: string;
  searchFailed: boolean;
  selectedIamId: string;
  users: AdminRoleUserOption[];
}) {
  const showResults = isOpen;
  const resultsId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const visibleUsers =
    query.trim().length >= 2 && !isSearching && !searchFailed ? users : [];
  const searchMessage = getDirectorySearchMessage(
    query,
    isSearching,
    searchFailed,
    users.length
  );

  return (
    <div
      className="relative mt-2 space-y-2"
      onBlur={(event) => {
        const nextFocusedElement = event.relatedTarget;

        if (
          !isNode(nextFocusedElement) ||
          !event.currentTarget.contains(nextFocusedElement)
        ) {
          onChangeOpen(false);
        }
      }}
    >
      <input
        aria-autocomplete="list"
        aria-controls={resultsId}
        aria-expanded={showResults}
        className="input input-bordered w-full"
        maxLength={128}
        onChange={(event) => {
          onChangeQuery(event.target.value);
          onChangeOpen(true);
          setActiveIndex(0);
        }}
        onFocus={() => {
          onChangeOpen(true);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onChangeOpen(false);
          }
        }}
        placeholder="Search name, email, or employee ID"
        role="combobox"
        type="text"
        value={query}
      />

      {showResults ? (
        <div
          className="absolute left-0 right-0 top-full z-20 mt-2 max-h-52 overflow-y-auto rounded-lg border border-base-300 bg-base-100 shadow-lg"
          id={resultsId}
          role="listbox"
        >
          {visibleUsers.map((user, index) => {
            const isSelected = user.iamId === selectedIamId;
            const isActive = index === activeIndex;

            return (
              <button
                aria-selected={isSelected}
                className={`flex w-full items-start justify-between gap-4 px-4 py-3 text-left hover:bg-base-200 ${
                  isSelected || isActive ? 'bg-base-200' : ''
                }`}
                id={`person-search-option-${user.iamId}`}
                key={user.iamId}
                onClick={() => onSelectUser(user)}
                onFocus={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                tabIndex={0}
                type="button"
              >
                <span>
                  <span className="block font-semibold text-base-content">
                    {user.name}
                  </span>
                  <span className="block text-xs text-base-content/70">
                    {user.email || user.employeeId}
                  </span>
                </span>
                <span className="text-right text-xs text-base-content/70">
                  {user.departmentName ?? 'No department'}
                </span>
              </button>
            );
          })}

          {searchMessage ? (
            <div
              className="px-4 py-3 text-sm text-base-content/70"
              role="status"
            >
              {searchMessage}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function isNode(value: EventTarget | null): value is Node {
  return value !== null && typeof value === 'object' && 'nodeType' in value;
}
