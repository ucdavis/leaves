import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import type { AdminStatusSnapshot } from '@/queries/adminStatus.ts';
import type { AdminDataSource } from '@/shared/admin/adminData.ts';
import {
  freshnessStatusBadgeColors,
  issueToneDotColors,
} from '@/shared/statusColors.ts';

const dataSourceCopy: Record<
  string,
  {
    detail: string;
    label: string;
  }
> = {
  'db-accruals': {
    detail: 'Bi-weekly report.',
    label: 'Employee accruals',
  },
  'db-people': {
    detail: 'Monthly report.',
    label: 'People',
  },
  'ucd-holiday-calendar': {
    detail: 'UC Davis calendar.',
    label: 'Holiday calendar',
  },
};

export function AdminStatusContent({
  clusterCount,
  clustersMissingCaos,
  dataSources,
  departmentCount,
  departmentsMissingChairs,
  statusSnapshot,
}: {
  clusterCount: number;
  clustersMissingCaos: number;
  dataSources: AdminDataSource[];
  departmentCount: number;
  departmentsMissingChairs: number;
  statusSnapshot: AdminStatusSnapshot;
}) {
  const assignmentStatuses = [
    {
      label: 'Departments missing chairs',
      missingCount: departmentsMissingChairs,
      summary: `${departmentCount - departmentsMissingChairs} of ${departmentCount} departments assigned`,
    },
    {
      label: 'Clusters missing CAOs',
      missingCount: clustersMissingCaos,
      summary: `${clusterCount - clustersMissingCaos} of ${clusterCount} clusters assigned`,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-2">
        {assignmentStatuses.map(({ label, missingCount, summary }) => {
          const hasMissingAssignments = missingCount > 0;
          const Icon = hasMissingAssignments
            ? ExclamationTriangleIcon
            : CheckCircleIcon;

          return (
            <div
              className={`alert alert-soft items-start ${hasMissingAssignments ? 'alert-warning' : 'alert-success'}`}
              key={label}
              role="status"
            >
              <Icon aria-hidden="true" className="h-6 w-6 shrink-0" />
              <div>
                <h2 className="font-semibold">
                  {label}: {missingCount}
                </h2>
                <p className="mt-1">{summary}</p>
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.25fr_0.9fr]">
        <AdminSectionCard title="Data freshness">
          <div className="space-y-1">
            {dataSources.map((source) => (
              <FreshnessRow
                detail={getDataSourceDetail(source)}
                key={source.id}
                label={dataSourceCopy[source.id]?.label ?? source.id}
                status={source.status}
                updatedAt={source.updatedAt}
              />
            ))}
          </div>
        </AdminSectionCard>

        <AdminSectionCard title="Issues">
          <div className="space-y-1">
            <IssueRow
              count={statusSnapshot.issues.facultyAtVacationCap}
              label="Faculty at the vacation cap"
              tone="error"
            />
            <IssueRow
              count={statusSnapshot.issues.approachingVacationCap}
              label="Faculty approaching the cap"
              tone="warning"
            />
            <IssueRow
              count={statusSnapshot.issues.pendingRequests}
              label="Requests awaiting approval"
              tone="warning"
            />
            <IssueRow
              count={statusSnapshot.issues.undeliveredEmails}
              label="Failed Email deliveries"
              tone="error"
            />
          </div>
        </AdminSectionCard>
      </section>
    </div>
  );
}

function getDataSourceDetail(source: AdminDataSource): ReactNode {
  if (source.id !== 'ucd-holiday-calendar' || !source.sourceUrl) {
    return dataSourceCopy[source.id]?.detail ?? '';
  }

  return (
    <>
      Source:{' '}
      <a
        className="link link-primary"
        href={source.sourceUrl}
        rel="noreferrer"
        target="_blank"
      >
        {source.sourceUrl}
      </a>
    </>
  );
}

function AdminSectionCard({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="card border border-main-border bg-base-100">
      <div className="card-body p-6">
        <h2 className="text-lg font-semibold text-primary">{title}</h2>
        <div className="mt-4">{children}</div>
      </div>
    </section>
  );
}

function FreshnessRow({
  detail,
  label,
  status,
  updatedAt,
}: {
  detail: ReactNode;
  label: string;
  status: AdminDataSource['status'];
  updatedAt: string | null;
}) {
  const updatedLabel = updatedAt
    ? new Date(updatedAt).toLocaleString()
    : 'No rows loaded yet';
  const tone = freshnessStatusBadgeColors[status];

  return (
    <div className="flex flex-col gap-3 border-b border-base-300 py-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="font-semibold text-base-content">{label}</div>
        <div className="mt-1 text-sm leading-6 text-base-content/70">
          {detail}
        </div>
      </div>
      <div className="sm:text-right">
        <span
          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${tone}`}
        >
          {status}
        </span>
        <div className="mt-2 text-sm text-base-content/70">{updatedLabel}</div>
      </div>
    </div>
  );
}

function IssueRow({
  count,
  label,
  tone,
}: {
  count: number;
  label: string;
  tone: 'error' | 'warning' | 'neutral';
}) {
  return (
    <div className="flex items-center gap-3 border-b border-base-300 py-3 last:border-b-0">
      <span
        className={`h-2.5 w-2.5 rounded-full ${issueToneDotColors[tone]}`}
      />
      <span className="flex-1 text-sm text-base-content">{label}</span>
      <span className="font-mono text-sm font-semibold text-base-content">
        {count}
      </span>
    </div>
  );
}
