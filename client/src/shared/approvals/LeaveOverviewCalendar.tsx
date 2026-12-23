import { ArrowLeftIcon, ArrowRightIcon } from '@heroicons/react/24/outline';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  addMonths,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
} from 'date-fns';
import { useMemo, useState } from 'react';
import { universityHolidaysQueryOptions } from '@/queries/universityHolidays.ts';
import {
  getUniversityHolidayCoverageEnd,
  getUniversityHoliday,
  type UniversityHoliday,
} from '@/shared/calendar/universityHolidays.ts';
import type {
  ApprovalScope,
  CalendarFaculty,
  CalendarLeave,
  LeaveCategory,
} from './approvalTypes.ts';
import { formatDateRange, getLeaveTone } from './approvalDisplay.ts';

const leaveLegend: LeaveCategory[] = [
  'Vacation',
  'Sick Leave',
  'Professional Development',
  'Sabbatical',
  'FMLA',
];

const monthFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  year: 'numeric',
});

export function LeaveOverviewCalendar({
  faculty,
  leaves,
  scope,
}: {
  faculty: CalendarFaculty[];
  leaves: CalendarLeave[];
  scope: ApprovalScope;
}) {
  const navigate = useNavigate();
  const { data: holidays = [] } = useQuery(universityHolidaysQueryOptions());
  const holidayCoverageEnd = getUniversityHolidayCoverageEnd(holidays);
  const initialMonth = useMemo(() => getInitialCalendarMonth(leaves), [leaves]);
  const [visibleMonth, setVisibleMonth] = useState(initialMonth);
  const days = useMemo(() => buildMonthDays(visibleMonth), [visibleMonth]);

  return (
    <section className="min-w-0 rounded-lg border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="h2 text-primary">
            {scope === 'combined'
              ? 'Assigned Clusters and Departments'
              : scope === 'cluster'
                ? 'Cluster'
                : 'Team'}
            : Leave Overview
          </h1>
        </div>
        <span className="rounded-full bg-secondary/10 px-4 py-1 text-sm font-bold text-secondary">
          {faculty.length} faculty
        </span>
      </div>

      <div className="mb-5 grid grid-cols-[auto_1fr_auto] items-center gap-2 sm:gap-4">
        <button
          className="btn btn-ghost btn-sm min-h-11 px-2 sm:px-3"
          onClick={() => setVisibleMonth((current) => addMonths(current, -1))}
          type="button"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Prev
        </button>
        <h2 className="text-center font-bold text-primary">
          {monthFormatter.format(visibleMonth)}
        </h2>
        <button
          className="btn btn-ghost btn-sm min-h-11 px-2 sm:px-3"
          onClick={() => setVisibleMonth((current) => addMonths(current, 1))}
          type="button"
        >
          Next
          <ArrowRightIcon className="h-4 w-4" />
        </button>
      </div>

      <p className="mb-2 text-xs text-base-content/70">
        Scroll horizontally to view all dates.
      </p>
      <div
        aria-label="Faculty leave overview"
        className="overflow-x-auto overscroll-x-contain rounded-lg border border-base-300"
        role="region"
        tabIndex={0}
      >
        <table className="table-fixed border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-32 w-32 sm:min-w-52 sm:w-52 border-r border-base-300 bg-base-200 px-3 py-3 text-left text-xs font-bold uppercase text-base-content/70">
                Faculty
              </th>
              {days.map((day) => (
                <th
                  className={`min-w-11 w-11 border-r border-base-300 px-0 py-3 text-center text-xs font-medium text-base-content/70 last:border-r-0 ${getUniversityHoliday(holidays, day.isoDate) ? 'bg-sky-100 text-sky-800' : isWeekend(day.date) ? 'bg-base-300/50' : 'bg-base-200'}`}
                  key={day.isoDate}
                  title={getUniversityHoliday(holidays, day.isoDate)?.name}
                >
                  <time dateTime={day.isoDate}>{day.dayOfMonth}</time>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {faculty.map((facultyMember) => (
              <CalendarFacultyRow
                days={days}
                facultyMember={facultyMember}
                holidays={holidays}
                key={facultyMember.id}
                leaves={leaves}
                onSelectFaculty={(facultyId) =>
                  void navigate({
                    params: { iamId: facultyId },
                    to: '/faculty/$iamId',
                  })
                }
              />
            ))}
          </tbody>
        </table>
      </div>

      <CalendarLegend />

      <p className="mt-4 text-sm text-base-content/70">
        {holidayCoverageEnd
          ? `Holiday dates are currently available through ${format(parseISO(holidayCoverageEnd), 'MMMM d, yyyy')}.`
          : 'Holiday data is temporarily unavailable, so holidays are not shown in this calendar.'}
      </p>

      <p className="mt-5 text-sm text-base-content/70">
        Click a faculty member&apos;s name to open their dashboard.
      </p>
    </section>
  );
}

function CalendarFacultyRow({
  days,
  facultyMember,
  holidays,
  leaves,
  onSelectFaculty,
}: {
  days: MonthDay[];
  facultyMember: CalendarFaculty;
  holidays: readonly UniversityHoliday[];
  leaves: CalendarLeave[];
  onSelectFaculty: (facultyId: string) => void;
}) {
  const facultyLeaves = leaves.filter(
    (leave) => leave.facultyId === facultyMember.id
  );

  return (
    <tr>
      <th className="sticky left-0 z-10 break-words border-r border-t border-base-300 bg-base-100 px-3 py-3 text-left">
        <button
          className="block w-full text-left font-bold text-primary underline-offset-4 hover:underline"
          onClick={() => onSelectFaculty(facultyMember.id)}
          type="button"
        >
          {facultyMember.name}
        </button>
      </th>
      {days.map((day) => {
        const leave = facultyLeaves.find((item) => leaveIncludesDay(item, day));

        return (
          <CalendarDayCell
            day={day}
            facultyId={facultyMember.id}
            facultyName={facultyMember.name}
            holidays={holidays}
            key={day.isoDate}
            leave={leave}
            onSelectFaculty={onSelectFaculty}
          />
        );
      })}
    </tr>
  );
}

function CalendarDayCell({
  day,
  facultyId,
  facultyName,
  holidays,
  leave,
  onSelectFaculty,
}: {
  day: MonthDay;
  facultyId: string;
  facultyName: string;
  holidays: readonly UniversityHoliday[];
  leave?: CalendarLeave;
  onSelectFaculty: (facultyId: string) => void;
}) {
  const holiday = getUniversityHoliday(holidays, day.isoDate);
  const dayClassName = holiday
    ? 'bg-sky-100'
    : isWeekend(day.date)
      ? 'bg-base-300/50'
      : 'bg-base-100';

  if (!leave) {
    return (
      <td
        aria-label={holiday?.name}
        className={`h-11 border-r border-t border-base-300 p-0 last:border-r-0 ${dayClassName}`}
        title={holiday?.name}
      />
    );
  }

  const tone = getCalendarTone(leave.leaveType);
  const startsOnDay = leave.startDate === day.isoDate;
  const endsOnDay = leave.endDate === day.isoDate;

  return (
    <td
      className={`h-11 border-r border-t border-base-300 p-0 last:border-r-0 ${dayClassName}`}
    >
      <button
        aria-label={getLeaveAriaLabel(leave, facultyName, day.date)}
        className={`block h-full w-full ${tone.background} text-left transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-inset ${
          startsOnDay ? `border-l-4 ${tone.border}` : ''
        } ${endsOnDay ? 'rounded-r-sm' : ''}`}
        onClick={() => onSelectFaculty(facultyId)}
        style={
          leave.status === 'PendingApproval'
            ? {
                backgroundImage:
                  'repeating-linear-gradient(45deg, rgb(255 255 255 / 0.45) 0 3px, transparent 3px 7px)',
              }
            : undefined
        }
        title={getLeaveDetails(leave)}
        type="button"
      />
    </td>
  );
}

function getLeaveDetails(leave: CalendarLeave) {
  const details = [
    `${leave.leaveType}: ${formatDateRange(leave.startDate, leave.endDate)}`,
  ];

  if (leave.approvalMethod !== 'DirectSubmission' && leave.decisionComment) {
    details.push(`Decision Comment: ${leave.decisionComment}`);
  }

  return details.join('\n');
}

function getLeaveAriaLabel(
  leave: CalendarLeave,
  facultyName: string,
  date: Date
) {
  const details = [
    `View ${leave.status === 'PendingApproval' ? 'pending' : 'approved'} ${leave.leaveType} for ${facultyName}, ${formatDateRange(leave.startDate, leave.endDate)}; ${format(date, 'MMMM d, yyyy')}`,
  ];

  if (leave.approvalMethod !== 'DirectSubmission' && leave.decisionComment) {
    details.push(`Decision Comment: ${leave.decisionComment}`);
  }

  return details.join('; ');
}

function CalendarLegend() {
  return (
    <div className="mt-4 flex flex-wrap gap-4 text-xs text-base-content/70">
      {leaveLegend.map((leaveType) => {
        const tone = getCalendarTone(leaveType);

        return (
          <div className="flex items-center gap-2" key={leaveType}>
            <span className={`h-3 w-3 rounded-sm border ${tone.legend}`} />
            {leaveType}
          </div>
        );
      })}
    </div>
  );
}

function buildMonthDays(month: Date) {
  return eachDayOfInterval({
    end: endOfMonth(month),
    start: startOfMonth(month),
  }).map((day) => ({
    date: day,
    dayOfMonth: format(day, 'd'),
    isoDate: format(day, 'yyyy-MM-dd'),
  }));
}

function isWeekend(date: Date) {
  return date.getDay() === 0 || date.getDay() === 6;
}

function leaveIncludesDay(leave: CalendarLeave, day: MonthDay) {
  return leave.leaveDates.includes(day.isoDate);
}

export function getInitialCalendarMonth(leaves: CalendarLeave[]) {
  const today = new Date();
  const currentMonth = startOfMonth(today);
  const currentMonthInterval = {
    end: endOfDay(endOfMonth(currentMonth)),
    start: currentMonth,
  };

  const leaveInCurrentMonth = leaves.find((leave) =>
    intervalsOverlap(
      {
        end: parseISO(leave.endDate),
        start: parseISO(leave.startDate),
      },
      currentMonthInterval
    )
  );
  if (leaveInCurrentMonth) {
    return currentMonth;
  }

  const upcomingLeave = [...leaves]
    .map((leave) => parseISO(leave.startDate))
    .filter((date) => date >= currentMonth)
    .sort((left, right) => left.getTime() - right.getTime())[0];
  if (upcomingLeave) {
    return startOfMonth(upcomingLeave);
  }

  const mostRecentPastLeave = [...leaves]
    .map((leave) => parseISO(leave.endDate))
    .sort((left, right) => right.getTime() - left.getTime())[0];
  if (mostRecentPastLeave) {
    return startOfMonth(mostRecentPastLeave);
  }

  return currentMonth;
}

function intervalsOverlap(
  left: { end: Date; start: Date },
  right: { end: Date; start: Date }
) {
  return left.start <= right.end && left.end >= right.start;
}

function getCalendarTone(leaveType: LeaveCategory) {
  return getLeaveTone(leaveType);
}

type MonthDay = ReturnType<typeof buildMonthDays>[number];
