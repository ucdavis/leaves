import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from '@tanstack/react-form';
import { useId, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { HttpError } from '@/lib/api.ts';
import {
  createFacultyLeaveRequest,
  type FacultyDashboardResponse,
  type FacultyLeaveRequest,
} from '@/queries/faculty.ts';
import { universityHolidaysQueryOptions } from '@/queries/universityHolidays.ts';
import { useAppForm } from '@/shared/forms/formContext.tsx';
import {
  facultyLeaveTypeLabels,
  fmlaLeaveTypeLabel,
  professionalDevelopmentLeaveTypeLabel,
  sabbaticalLeaveTypeLabel,
  sickLeaveTypeLabel,
  vacationLeaveTypeLabel,
  getFacultyLeaveTypeKey,
} from './leaveTypes.ts';
import { Modal } from './FacultyDashboardModal.tsx';
import {
  formatCompactHours,
  formatDate,
  formatDateRange,
  formatLongDate,
  getLeaveTone,
  isIsoDate,
  reportLeaveButtonClass,
} from './FacultyDashboardPanels.tsx';
import { RequestStatusBadge } from './FacultyDashboardPanels.tsx';
import {
  getLeaveDates,
  getLeaveDayCount,
  getUniversityHolidayCoverageEnd,
  type UniversityHoliday,
} from '@/shared/calendar/universityHolidays.ts';
import { getValidationErrorMessage } from '@/shared/forms/validationError.ts';

const myInfoVaultUrl = 'https://myinfovault.ucdavis.edu/';
const noPayOptionValue = 'none';

export function getReportLeaveTypeOptions(
  leaveTypes: FacultyDashboardResponse['leaveTypes']
) {
  return facultyLeaveTypeLabels.flatMap((label) => {
    const matchingType = leaveTypes.find((type) => type.displayName === label);

    return matchingType
      ? [
          {
            label,
            value: String(matchingType.id),
          },
        ]
      : [];
  });
}

type LeaveRequestFormValues = {
  approvedInMyInfoVault: boolean;
  dateSelection: 'single' | 'range';
  endDate: string;
  excludeUniversityHolidays: boolean;
  excludeWeekends: boolean;
  leaveTypeId: string;
  note: string;
  payLeaveTypeId: string;
  startDate: string;
  totalHours: string;
};

function createLeaveRequestSchema(leaveTypeLabelById: Map<string, string>) {
  return z
    .object({
      approvedInMyInfoVault: z.boolean(),
      dateSelection: z.enum(['single', 'range']),
      endDate: z.string(),
      excludeUniversityHolidays: z.boolean(),
      excludeWeekends: z.boolean(),
      leaveTypeId: z.string().min(1, 'Select a leave type.'),
      note: z.string().trim().max(1000, 'Submission comment is too long.'),
      payLeaveTypeId: z.string(),
      startDate: z.string(),
      totalHours: z.string(),
    })
    .superRefine((value, context) => {
      const selectedLeaveType = getSelectedLeaveTypeLabel(
        value.leaveTypeId,
        leaveTypeLabelById
      );
      const requiresApproval = requiresMyInfoVaultApproval(
        selectedLeaveType,
        value
      );
      const usesDateRange =
        selectedLeaveType === sabbaticalLeaveTypeLabel ||
        value.dateSelection === 'range';
      const requiresHours =
        selectedLeaveType !== professionalDevelopmentLeaveTypeLabel &&
        selectedLeaveType !== sabbaticalLeaveTypeLabel;
      const dateMessage = 'Select a date.';
      const dateRangeMessage = 'Use a valid date.';

      if (!value.startDate) {
        context.addIssue({
          code: 'custom',
          message: usesDateRange ? 'Select a start date.' : dateMessage,
          path: ['startDate'],
        });
      } else if (!isIsoDate(value.startDate)) {
        context.addIssue({
          code: 'custom',
          message: dateRangeMessage,
          path: ['startDate'],
        });
      }

      if (usesDateRange) {
        if (!value.endDate) {
          context.addIssue({
            code: 'custom',
            message: 'Select an end date.',
            path: ['endDate'],
          });
        } else if (!isIsoDate(value.endDate)) {
          context.addIssue({
            code: 'custom',
            message: dateRangeMessage,
            path: ['endDate'],
          });
        } else if (value.startDate && value.endDate < value.startDate) {
          context.addIssue({
            code: 'custom',
            message: 'End date must be after the start date.',
            path: ['endDate'],
          });
        }
      }

      if (requiresHours) {
        if (!value.totalHours) {
          context.addIssue({
            code: 'custom',
            message: 'Hours are required.',
            path: ['totalHours'],
          });
        } else if (Number(value.totalHours) <= 0) {
          context.addIssue({
            code: 'custom',
            message: 'Hours must be greater than zero.',
            path: ['totalHours'],
          });
        } else if (Number(value.totalHours) > 24) {
          context.addIssue({
            code: 'custom',
            message: 'Hours must be 24 or fewer per leave day.',
            path: ['totalHours'],
          });
        }
      }

      if (requiresApproval && !value.approvedInMyInfoVault) {
        context.addIssue({
          code: 'custom',
          message: 'Confirm approval in MyInfoVault before recording leave.',
          path: ['approvedInMyInfoVault'],
        });
      }
    });
}

export function RequestDetailModal({
  onClose,
  request,
}: {
  onClose: () => void;
  request: FacultyLeaveRequest;
}) {
  return (
    <Modal onClose={onClose} title="Request Detail">
      <div className="space-y-5">
        <RequestDetailHeader request={request} />
        <RequestDetailGrid request={request} />
        <RequestNote note={request.note} />
        <DecisionComments request={request} />

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RequestDetailHeader({ request }: { request: FacultyLeaveRequest }) {
  const tone = getLeaveTone(request.leaveType);

  return (
    <div className="flex w-full flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-2 font-bold">
        <span className={`h-2.5 w-2.5 rounded-full ${tone.dot}`} />
        {request.leaveType}
      </div>
      <RequestStatusBadge status={request.status} />
    </div>
  );
}

function RequestDetailGrid({ request }: { request: FacultyLeaveRequest }) {
  return (
    <dl className="grid gap-5 text-sm sm:grid-cols-2">
      <RequestDetailItem
        label="Approval method"
        value={getApprovalMethod(request)}
      />
      <RequestDetailItem label="Department" value={request.departmentName} />
      <RequestDetailItem
        label="Date(s)"
        value={formatDateRange(request.startDate, request.endDate)}
      />
      <RequestDetailItem
        label="Hours"
        value={formatCompactHours(request.totalHours)}
      />
      <RequestDetailItem
        label="Submitted"
        value={formatDate(request.submittedAt)}
      />
      {request.decision ? (
        <>
          {!isAutoApproved(request) ? (
            <RequestDetailItem
              label="Decided by"
              value={request.decisionBy ?? 'Unknown approver'}
            />
          ) : null}
          {!isAutoApproved(request) && request.decisionAt ? (
            <RequestDetailItem
              label="Decided on"
              value={formatDate(request.decisionAt)}
            />
          ) : null}
        </>
      ) : null}
    </dl>
  );
}

function getApprovalMethod(request: FacultyLeaveRequest) {
  return isAutoApproved(request) ? 'Auto-approved' : 'Chair/CAO review';
}

function isAutoApproved(request: FacultyLeaveRequest) {
  return request.approvalMethod === 'DirectSubmission';
}

function RequestDetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-[0.12em] text-base-content/70">
        {label}
      </dt>
      <dd className="mt-1 break-words font-medium">{value}</dd>
    </div>
  );
}

function RequestNote({ note }: { note?: string | null }) {
  return (
    <div className="rounded-lg bg-base-200 p-4">
      <div className="text-xs font-bold uppercase tracking-[0.12em] text-base-content/70">
        Submission Comment
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm">
        {note?.trim() || 'N/A'}
      </p>
    </div>
  );
}

function DecisionComments({ request }: { request: FacultyLeaveRequest }) {
  if (!request.decision || isAutoApproved(request)) {
    return null;
  }

  return (
    <div className="rounded-lg bg-base-200 p-4">
      <div className="text-xs font-bold uppercase tracking-[0.12em] text-base-content/70">
        Decision Comment
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">
        {request.decisionComment?.trim() || 'N/A'}
      </p>
    </div>
  );
}

export function ReportLeaveModal({
  data,
  initialEndDate,
  initialStartDate,
  onClose,
  onSent,
}: {
  data: FacultyDashboardResponse;
  initialEndDate?: string;
  initialStartDate?: string;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const [title, setTitle] = useState('Report Leave Taken');

  return (
    <Modal onClose={onClose} title={title}>
      <LeaveRequestForm
        data={data}
        initialEndDate={initialEndDate}
        initialStartDate={initialStartDate}
        onClose={onClose}
        onSent={onSent}
        onSubmitted={onClose}
        onTitleChange={setTitle}
      />
    </Modal>
  );
}

function LeaveRequestForm({
  data,
  initialEndDate,
  initialStartDate,
  onClose,
  onSent,
  onSubmitted,
  onTitleChange,
}: {
  data: FacultyDashboardResponse;
  initialEndDate?: string;
  initialStartDate?: string;
  onClose: () => void;
  onSent: (message: string) => void;
  onSubmitted: () => void;
  onTitleChange: (title: string) => void;
}) {
  const leaveTypeSelectId = useId();
  const leaveTypeErrorId = `${leaveTypeSelectId}-error`;
  const queryClient = useQueryClient();
  const { data: holidays = [], isPending: isLoadingHolidays } = useQuery(
    universityHolidaysQueryOptions()
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const leaveTypeOptions = getReportLeaveTypeOptions(data.leaveTypes);
  const leaveTypeLabelById = new Map(
    leaveTypeOptions.map((option) => [option.value, option.label])
  );
  const payTypeOptions = getFmlaPayTypeOptions(data);
  const defaultValues: LeaveRequestFormValues = {
    approvedInMyInfoVault: false,
    dateSelection:
      initialEndDate && initialEndDate !== initialStartDate
        ? 'range'
        : 'single',
    endDate: initialEndDate ?? '',
    excludeUniversityHolidays: true,
    excludeWeekends: true,
    leaveTypeId: '',
    note: '',
    payLeaveTypeId: '',
    startDate: initialStartDate ?? '',
    totalHours: '',
  };
  const requestMutation = useMutation({
    mutationFn: createFacultyLeaveRequest,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['approval-workspace'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['faculty'],
        }),
      ]);
    },
  });

  const form = useAppForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      const overlapError = getOverlapValidationError(
        value,
        data.recentRequests,
        leaveTypeLabelById,
        holidays,
        holidayDataAvailable
      );

      if (overlapError) {
        setSubmitError(overlapError.form);
        return;
      }

      setSubmitError(null);

      const selectedLeaveType = getSelectedLeaveTypeLabel(
        value.leaveTypeId,
        leaveTypeLabelById
      );
      const usesDateRange =
        selectedLeaveType === sabbaticalLeaveTypeLabel ||
        value.dateSelection === 'range';
      const allowsDateExclusions =
        usesDateRange && selectedLeaveType !== sabbaticalLeaveTypeLabel;
      const hoursPerDay =
        selectedLeaveType === professionalDevelopmentLeaveTypeLabel ||
        selectedLeaveType === sabbaticalLeaveTypeLabel
          ? 0
          : Number(value.totalHours);
      const totalHours = hoursPerDay * leaveDayCount;
      const payLeaveTypeId =
        value.payLeaveTypeId && value.payLeaveTypeId !== noPayOptionValue
          ? Number(value.payLeaveTypeId)
          : null;
      try {
        await requestMutation.mutateAsync({
          coveragePlan: null,
          endDate: usesDateRange ? value.endDate : value.startDate,
          excludeUniversityHolidays:
            allowsDateExclusions &&
            holidayDataAvailable &&
            value.excludeUniversityHolidays,
          excludeWeekends: allowsDateExclusions && value.excludeWeekends,
          leaveTypeId: Number(value.leaveTypeId),
          note: value.note.trim() || null,
          payLeaveTypeId,
          startDate: value.startDate,
          totalHours,
        });
        form.reset();
        onTitleChange('Report Leave Taken');
        onSent(getSuccessMessage(selectedLeaveType));
        onSubmitted();
      } catch (error) {
        const errorMap = getSubmitErrorMap(error);
        form.setErrorMap({ onSubmit: errorMap });
        setSubmitError(errorMap.form ?? null);
      }
    },
    validators: {
      onChange: createLeaveRequestSchema(leaveTypeLabelById),
    },
  });

  const formValues = useStore(form.store, (state) => state.values);
  const selectedLeaveType = getSelectedLeaveTypeLabel(
    formValues.leaveTypeId,
    leaveTypeLabelById
  );
  const usesDateRange =
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    formValues.dateSelection === 'range';
  const allowsDateExclusions =
    usesDateRange && selectedLeaveType !== sabbaticalLeaveTypeLabel;
  const requiresHours =
    selectedLeaveType !== professionalDevelopmentLeaveTypeLabel &&
    selectedLeaveType !== sabbaticalLeaveTypeLabel;
  const holidayDataAvailable = holidays.length > 0;
  const holidayCoverageEnd = getUniversityHolidayCoverageEnd(holidays);
  const leaveDayCount = getLeaveDayCount(
    holidays,
    formValues.startDate,
    usesDateRange ? formValues.endDate : formValues.startDate,
    allowsDateExclusions && formValues.excludeWeekends,
    allowsDateExclusions &&
      holidayDataAvailable &&
      formValues.excludeUniversityHolidays
  );

  return (
    <>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <FacultySummary faculty={data.faculty} />

          <div className="grid gap-4">
            <form.AppField name="leaveTypeId">
              {(field) => (
                <div className="form-control w-full">
                  <label className="label" htmlFor={leaveTypeSelectId}>
                    <span className="label-text font-medium">
                      Type of Leave
                      <span className="text-error"> *</span>
                    </span>
                  </label>
                  <select
                    aria-describedby={
                      field.state.meta.errors.length > 0
                        ? leaveTypeErrorId
                        : undefined
                    }
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-required
                    className={`select select-bordered w-full ${
                      field.state.meta.errors.length > 0 ? 'select-error' : ''
                    }`}
                    id={leaveTypeSelectId}
                    onBlur={field.handleBlur}
                    onChange={(event) => {
                      const nextLeaveTypeId = event.target.value;
                      const nextLeaveType = getSelectedLeaveTypeLabel(
                        nextLeaveTypeId,
                        leaveTypeLabelById
                      );

                      field.handleChange(nextLeaveTypeId);
                      form.setFieldValue('approvedInMyInfoVault', false);
                      form.setFieldValue('payLeaveTypeId', '');
                      form.setFieldValue('totalHours', '');

                      if (nextLeaveType === sabbaticalLeaveTypeLabel) {
                        form.setFieldValue('dateSelection', 'range');
                      }

                      onTitleChange(getModalTitle(nextLeaveType));
                    }}
                    value={field.state.value}
                  >
                    <option value="">Select...</option>
                    {leaveTypeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {field.state.meta.errors.length > 0 ? (
                    <p className="label" id={leaveTypeErrorId}>
                      <span className="label-text-alt text-error" role="alert">
                        {field.state.meta.errors
                          .map(getValidationErrorMessage)
                          .join(', ')}
                      </span>
                    </p>
                  ) : null}
                </div>
              )}
            </form.AppField>

            {selectedLeaveType ? (
              <LeaveTypeNotice selectedLeaveType={selectedLeaveType} />
            ) : null}

            {requiresMyInfoVaultApproval(selectedLeaveType, formValues) ? (
              <form.AppField name="approvedInMyInfoVault">
                {(field) => (
                  <field.CheckboxField
                    description={
                      selectedLeaveType === vacationLeaveTypeLabel
                        ? 'Vacations longer than seven calendar days require MyInfoVault approval, including weekends and holidays.'
                        : undefined
                    }
                    label={`I confirm this ${getMyInfoVaultSubject(
                      selectedLeaveType
                    )} has been approved in MyInfoVault`}
                  />
                )}
              </form.AppField>
            ) : null}

            {selectedLeaveType === fmlaLeaveTypeLabel ? (
              <form.AppField name="payLeaveTypeId">
                {(field) => (
                  <field.SelectField
                    label="Pay Type (optional)"
                    options={payTypeOptions}
                    placeholder="Select..."
                  />
                )}
              </form.AppField>
            ) : null}

            {selectedLeaveType === sabbaticalLeaveTypeLabel ? (
              <div className="text-sm font-medium text-base-content">
                Sabbatical Period
              </div>
            ) : (
              <form.AppField name="dateSelection">
                {(field) => (
                  <fieldset className="form-control">
                    <legend className="label pb-1">
                      <span className="label-text font-medium">
                        Date Selection
                      </span>
                    </legend>
                    <div className="flex flex-wrap gap-5">
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          checked={field.state.value === 'single'}
                          className="radio radio-primary radio-sm"
                          name={field.name}
                          onBlur={field.handleBlur}
                          onChange={() => {
                            field.handleChange('single');
                            form.setFieldValue('endDate', '');
                          }}
                          type="radio"
                          value="single"
                        />
                        <span>Single Day</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          checked={field.state.value === 'range'}
                          className="radio radio-primary radio-sm"
                          name={field.name}
                          onBlur={field.handleBlur}
                          onChange={() => field.handleChange('range')}
                          type="radio"
                          value="range"
                        />
                        <span>Date Range</span>
                      </label>
                    </div>
                  </fieldset>
                )}
              </form.AppField>
            )}

            {usesDateRange ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <form.AppField name="startDate">
                    {(field) => (
                      <field.TextField
                        label={
                          selectedLeaveType === sabbaticalLeaveTypeLabel
                            ? 'Start Date'
                            : 'Range Start Date'
                        }
                        required
                        type="date"
                      />
                    )}
                  </form.AppField>
                  <form.AppField name="endDate">
                    {(field) => (
                      <field.TextField
                        label={
                          selectedLeaveType === sabbaticalLeaveTypeLabel
                            ? 'End Date'
                            : 'Range End Date'
                        }
                        required
                        type="date"
                      />
                    )}
                  </form.AppField>
                </div>
                {requiresHours ? (
                  <>
                    <form.AppField name="excludeWeekends">
                      {(field) => (
                        <field.CheckboxField label="Exclude weekends" />
                      )}
                    </form.AppField>
                    <form.AppField name="excludeUniversityHolidays">
                      {(field) => (
                        <field.CheckboxField
                          description={getHolidayExclusionDescription(
                            holidayCoverageEnd,
                            isLoadingHolidays
                          )}
                          disabled={!holidayDataAvailable}
                          label="Exclude university holidays"
                        />
                      )}
                    </form.AppField>
                    <LeaveDayCalculation
                      excludesUniversityHolidays={
                        holidayDataAvailable &&
                        formValues.excludeUniversityHolidays
                      }
                      excludesWeekends={formValues.excludeWeekends}
                      leaveDayCount={leaveDayCount}
                    />
                  </>
                ) : null}
              </>
            ) : (
              <form.AppField name="startDate">
                {(field) => (
                  <field.TextField label="Leave Date" required type="date" />
                )}
              </form.AppField>
            )}

            {requiresHours ? (
              <form.AppField name="totalHours">
                {(field) => (
                  <field.TextField
                    label={usesDateRange ? 'Hours per day' : 'Hours'}
                    placeholder="e.g., 8"
                    required
                  />
                )}
              </form.AppField>
            ) : null}

            <form.AppField name="note">
              {(field) => (
                <field.TextAreaField
                  label="Submission Comment (optional)"
                  placeholder="Any additional context..."
                />
              )}
            </form.AppField>
          </div>

          {submitError ? (
            <div className="alert alert-error alert-soft" role="alert">
              {submitError}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end pt-2">
            <button
              className="btn btn-outline btn-primary min-w-24"
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className={`${reportLeaveButtonClass} min-w-44`}
              disabled={requestMutation.isPending}
              type="submit"
            >
              {requestMutation.isPending
                ? 'Submitting'
                : getSubmitLabel(selectedLeaveType)}
            </button>
          </div>
        </form.AppForm>
      </form>
    </>
  );
}

function LeaveDayCalculation({
  excludesUniversityHolidays,
  excludesWeekends,
  leaveDayCount,
}: {
  excludesUniversityHolidays: boolean;
  excludesWeekends: boolean;
  leaveDayCount: number;
}) {
  if (leaveDayCount === 0) {
    return null;
  }

  return (
    <p className="-mt-2 text-sm text-base-content/70">
      {leaveDayCount} {leaveDayCount === 1 ? 'leave day' : 'leave days'} in this
      range
      {getExclusionDescription(excludesWeekends, excludesUniversityHolidays)}.
    </p>
  );
}

function getExclusionDescription(
  excludesWeekends: boolean,
  excludesUniversityHolidays: boolean
) {
  if (excludesWeekends && excludesUniversityHolidays) {
    return ', excluding weekends and university holidays';
  }

  if (excludesWeekends) {
    return ', excluding weekends';
  }

  if (excludesUniversityHolidays) {
    return ', excluding university holidays';
  }

  return '';
}

function getHolidayExclusionDescription(
  holidayCoverageEnd: string | undefined,
  isLoadingHolidays: boolean
) {
  if (holidayCoverageEnd) {
    return `Holiday dates are currently available through ${formatLongDate(holidayCoverageEnd)}.`;
  }

  return isLoadingHolidays
    ? 'Holiday data is loading. University holidays cannot yet be excluded from the range calculation.'
    : 'Holiday data is temporarily unavailable. University holidays cannot be excluded from the range calculation.';
}

function FacultySummary({
  faculty,
}: {
  faculty: FacultyDashboardResponse['faculty'];
}) {
  const details = [
    faculty.email,
    faculty.departmentName ?? faculty.departmentCode,
    faculty.employeeClass ?? faculty.jobTitle,
  ].filter(Boolean);

  return (
    <div className="rounded-lg bg-base-200 px-4 py-3 text-sm text-base-content/70">
      <span className="font-bold text-base-content">{faculty.name}</span>
      {details.length > 0 ? ` · ${details.join(' · ')}` : null}
    </div>
  );
}

function getSelectedLeaveTypeLabel(
  leaveTypeId: string,
  leaveTypeLabelById: Map<string, string>
) {
  return leaveTypeLabelById.get(leaveTypeId) ?? '';
}

function getModalTitle(selectedLeaveType: string) {
  if (selectedLeaveType === professionalDevelopmentLeaveTypeLabel) {
    return 'Report Professional Development';
  }

  if (
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    selectedLeaveType === fmlaLeaveTypeLabel
  ) {
    return 'Record Approved Leave';
  }

  return 'Report Leave Taken';
}

function getSubmitLabel(selectedLeaveType: string) {
  if (selectedLeaveType === professionalDevelopmentLeaveTypeLabel) {
    return 'Submit Notification';
  }

  if (
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    selectedLeaveType === fmlaLeaveTypeLabel
  ) {
    return 'Record Approved Leave';
  }

  return 'Submit Leave Report';
}

function getOverlapValidationError(
  value: LeaveRequestFormValues,
  requests: FacultyLeaveRequest[],
  leaveTypeLabelById: Map<string, string>,
  holidays: readonly UniversityHoliday[],
  holidayDataAvailable: boolean
): { form: string } | undefined {
  const selectedLeaveType = getSelectedLeaveTypeLabel(
    value.leaveTypeId,
    leaveTypeLabelById
  );
  const usesDateRange =
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    value.dateSelection === 'range';
  const allowsDateExclusions =
    usesDateRange && selectedLeaveType !== sabbaticalLeaveTypeLabel;
  const selectedLeaveDates = getLeaveDates(
    holidays,
    value.startDate,
    usesDateRange ? value.endDate : value.startDate,
    allowsDateExclusions && value.excludeWeekends,
    allowsDateExclusions &&
      holidayDataAvailable &&
      value.excludeUniversityHolidays
  );
  const overlapRequest = findOverlappingActiveRequest(
    requests,
    selectedLeaveDates
  );

  if (!overlapRequest) {
    return undefined;
  }

  return {
    form: buildOverlapMessage(overlapRequest),
  };
}

function getSuccessMessage(selectedLeaveType: string) {
  if (selectedLeaveType === professionalDevelopmentLeaveTypeLabel) {
    return 'Professional development notification submitted.';
  }

  if (
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    selectedLeaveType === fmlaLeaveTypeLabel
  ) {
    return 'Approved leave recorded successfully.';
  }

  return 'Leave report submitted successfully.';
}

function requiresMyInfoVaultApproval(
  selectedLeaveType: string,
  value: LeaveRequestFormValues
) {
  return (
    selectedLeaveType === sabbaticalLeaveTypeLabel ||
    selectedLeaveType === fmlaLeaveTypeLabel ||
    (selectedLeaveType === vacationLeaveTypeLabel &&
      value.dateSelection === 'range' &&
      getLeaveDayCount([], value.startDate, value.endDate, false, false) > 7)
  );
}

function getMyInfoVaultSubject(selectedLeaveType: string) {
  if (selectedLeaveType === vacationLeaveTypeLabel) {
    return 'vacation';
  }

  return selectedLeaveType === sabbaticalLeaveTypeLabel
    ? 'sabbatical'
    : 'FMLA leave';
}

function getFmlaPayTypeOptions(data: FacultyDashboardResponse) {
  const leaveTypeIdByLabel = new Map(
    data.leaveTypes.map((leaveType) => [
      getFacultyLeaveTypeKey(leaveType.displayName),
      leaveType.id,
    ])
  );
  const balancesByLabel = new Map(
    data.accrualBalances.map((balance) => [
      getFacultyLeaveTypeKey(balance.typeLabel),
      balance,
    ])
  );

  return [
    {
      label: 'No pay / decide later',
      value: noPayOptionValue,
    },
    createPayTypeOption(
      vacationLeaveTypeLabel,
      leaveTypeIdByLabel,
      balancesByLabel
    ),
    createPayTypeOption(
      sickLeaveTypeLabel,
      leaveTypeIdByLabel,
      balancesByLabel
    ),
  ].flatMap((option) => (option ? [option] : []));
}

function createPayTypeOption(
  leaveTypeLabel: string,
  leaveTypeIdByLabel: Map<string, number>,
  balancesByLabel: Map<
    string,
    FacultyDashboardResponse['accrualBalances'][number]
  >
) {
  const leaveTypeKey = getFacultyLeaveTypeKey(leaveTypeLabel);
  const leaveTypeId = leaveTypeIdByLabel.get(leaveTypeKey);
  const balance = balancesByLabel.get(leaveTypeKey);

  if (!leaveTypeId || !balance) {
    return null;
  }

  return {
    label: `${leaveTypeLabel.replace(' Leave', '')} (${formatBalanceHours(
      balance.calculatedBalance
    )} available)`,
    value: String(leaveTypeId),
  };
}

function formatBalanceHours(hours: number) {
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(2)}h`;
}

function getSubmitErrorMap(error: unknown) {
  if (
    error instanceof HttpError &&
    error.status === 400 &&
    isValidationProblemDetails(error.body)
  ) {
    const fields = Object.fromEntries(
      Object.entries(error.body.errors).map(([fieldName, messages]) => [
        toClientFieldName(fieldName),
        messages.join(', '),
      ])
    );

    return {
      fields,
      form: getFirstValidationMessage(error.body.errors),
    };
  }

  return {
    fields: {},
    form: 'The leave request could not be submitted. Please review the form and try again.',
  };
}

function isValidationProblemDetails(
  value: unknown
): value is { errors: Record<string, string[]> } {
  if (!value || typeof value !== 'object' || !('errors' in value)) {
    return false;
  }

  return typeof value.errors === 'object' && value.errors !== null;
}

function getFirstValidationMessage(errors: Record<string, string[]>) {
  return (
    Object.values(errors)
      .flat()
      .find((message) => message.length > 0) ?? null
  );
}

function findOverlappingActiveRequest(
  requests: FacultyLeaveRequest[],
  selectedLeaveDates: string[]
) {
  return requests.find(
    (request) =>
      isActiveRequestStatus(request.status) &&
      (request.leaveDates.length > 0
        ? request.leaveDates.some((date) => selectedLeaveDates.includes(date))
        : selectedLeaveDates.some(
            (date) => request.startDate <= date && request.endDate >= date
          ))
  );
}

function buildOverlapMessage(request: FacultyLeaveRequest) {
  return `This overlaps with your ${request.leaveType} request (${formatDateRange(
    request.startDate,
    request.endDate
  )}, ${formatCompactHours(request.totalHours)}).`;
}

function isActiveRequestStatus(status: string) {
  const normalized = status.toLowerCase();
  return normalized.includes('approved') || normalized.includes('pending');
}

function toClientFieldName(fieldName: string) {
  return fieldName.length > 0
    ? `${fieldName[0]!.toLowerCase()}${fieldName.slice(1)}`
    : fieldName;
}

function LeaveTypeNotice({ selectedLeaveType }: { selectedLeaveType: string }) {
  if (selectedLeaveType === professionalDevelopmentLeaveTypeLabel) {
    return (
      <NoticePanel tone="info">
        Professional Development is informational only - no hours will be
        deducted from your balance.
      </NoticePanel>
    );
  }

  if (selectedLeaveType === sabbaticalLeaveTypeLabel) {
    return (
      <NoticePanel tone="danger">
        <span className="font-semibold">
          Sabbatical must be approved in{' '}
          <a
            className="link link-primary"
            href={myInfoVaultUrl}
            rel="noreferrer"
            target="_blank"
          >
            MyInfoVault
          </a>{' '}
          before entering here.
        </span>{' '}
        Enter your approved sabbatical dates below. This request records the
        approved period; vacation debits are managed outside this application.
      </NoticePanel>
    );
  }

  if (selectedLeaveType === fmlaLeaveTypeLabel) {
    return (
      <NoticePanel tone="warning">
        <span className="font-semibold">
          FMLA must be approved in{' '}
          <a
            className="link link-primary"
            href={myInfoVaultUrl}
            rel="noreferrer"
            target="_blank"
          >
            MyInfoVault
          </a>{' '}
          before entering here.
        </span>{' '}
        Use this form to record your approved FMLA leave for calendar and
        tracking purposes. Optionally choose a leave balance to be paid from.
      </NoticePanel>
    );
  }

  return null;
}

function NoticePanel({
  children,
  tone,
}: {
  children: ReactNode;
  tone: 'danger' | 'info' | 'warning';
}) {
  const toneClasses =
    tone === 'danger'
      ? 'alert-error'
      : tone === 'warning'
        ? 'alert-warning'
        : 'alert-info';

  return (
    <div className={`alert alert-soft block ${toneClasses}`}>{children}</div>
  );
}
