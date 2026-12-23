import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { HttpError } from '@/lib/api.ts';
import { useState } from 'react';
import { RouterContext } from '@/main.tsx';
import type {
  FacultyDashboardResponse,
  FacultyLeaveRequest,
} from '@/queries/faculty.ts';
import { facultyHistoryQueryOptions } from '@/queries/faculty.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { canAccessFacultyWorkspace } from '@/shared/auth/roleAccess.ts';
import { PageErrorState } from '@/shared/errors/PageErrorState.tsx';
import {
  FacultyToast,
  reportLeaveButtonClass,
} from '@/shared/faculty/FacultyDashboardPanels.tsx';
import {
  ReportLeaveModal,
  RequestDetailModal,
  getReportLeaveTypeOptions,
} from '@/shared/faculty/FacultyDashboardModals.tsx';
import { RequestHistoryTable } from '@/shared/faculty/RequestHistoryTable.tsx';

export const Route = createFileRoute('/(authenticated)/history')({
  beforeLoad: async ({ context }: { context: RouterContext }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());

    if (!canAccessFacultyWorkspace(user.roles)) {
      throw new HttpError(403, '/api/faculty/history');
    }
  },
  component: RouteComponent,
});

function RouteComponent() {
  const dashboardQuery = useQuery(facultyHistoryQueryOptions());
  const [selectedType, setSelectedType] = useState('');
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] =
    useState<FacultyLeaveRequest | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  if (dashboardQuery.isLoading) {
    return (
      <div className="container py-10">
        <div className="rounded-lg border border-base-300 bg-base-100 p-8 text-center shadow-sm">
          <span className="loading loading-spinner loading-lg text-primary"></span>
          <p className="mt-4 text-sm font-semibold text-base-content/70">
            Loading your request history.
          </p>
        </div>
      </div>
    );
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <div className="container py-10">
        <PageErrorState
          badge="Request history"
          code="500"
          description="We could not load your request history right now."
          title="History unavailable"
        />
      </div>
    );
  }

  return (
    <HistoryContent
      data={dashboardQuery.data}
      onReportModalOpen={setReportModalOpen}
      onRequestSelected={setSelectedRequest}
      onSelectedTypeChange={setSelectedType}
      onToastMessage={setToastMessage}
      reportModalOpen={reportModalOpen}
      selectedRequest={selectedRequest}
      selectedType={selectedType}
      toastMessage={toastMessage}
    />
  );
}

function HistoryContent({
  data,
  onReportModalOpen,
  onRequestSelected,
  onSelectedTypeChange,
  onToastMessage,
  reportModalOpen,
  selectedRequest,
  selectedType,
  toastMessage,
}: {
  data: FacultyDashboardResponse;
  onReportModalOpen: (value: boolean) => void;
  onRequestSelected: (request: FacultyLeaveRequest | null) => void;
  onSelectedTypeChange: (value: string) => void;
  onToastMessage: (message: string | null) => void;
  reportModalOpen: boolean;
  selectedRequest: FacultyLeaveRequest | null;
  selectedType: string;
  toastMessage: string | null;
}) {
  const navigate = useNavigate();
  const typeOptions = getReportLeaveTypeOptions(data.leaveTypes);
  const requests = selectedType
    ? data.recentRequests.filter(
        (request) => request.leaveType === selectedType
      )
    : data.recentRequests;

  return (
    <div className="container py-8 lg:py-10">
      <section className="mx-auto min-w-0 rounded-lg border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6">
        <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-lg font-bold text-primary">Request History</h1>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="w-full sm:w-52">
              <MultiSelectFilter
                allowClear={false}
                allowFlip={false}
                appearance="select"
                label="Filter requests by leave type"
                multiple={false}
                onChange={([value]) => onSelectedTypeChange(value)}
                options={[
                  { label: 'All Types', value: '' },
                  ...typeOptions.map((option) => ({
                    label: option.label,
                    value: option.label,
                  })),
                ]}
                searchable={false}
                selected={[selectedType]}
              />
            </div>
            <button
              className={reportLeaveButtonClass}
              onClick={() => onReportModalOpen(true)}
              type="button"
            >
              Report Leave
            </button>
          </div>
        </div>

        <RequestHistoryTable
          key={selectedType}
          onSelectRequest={onRequestSelected}
          onShowInCalendar={(request) =>
            void navigate({
              search: { calendarDate: request.startDate },
              to: '/dashboard',
            })
          }
          requests={requests}
        />
      </section>

      {reportModalOpen ? (
        <ReportLeaveModal
          data={data}
          onClose={() => onReportModalOpen(false)}
          onSent={(message) => onToastMessage(message)}
        />
      ) : null}
      {selectedRequest ? (
        <RequestDetailModal
          onClose={() => onRequestSelected(null)}
          request={selectedRequest}
        />
      ) : null}
      <FacultyToast
        message={toastMessage}
        onDismiss={() => onToastMessage(null)}
      />
    </div>
  );
}
