import { CheckIcon } from '@heroicons/react/24/outline';
import { useLayoutEffect, useRef, useState } from 'react';
import { Pagination } from '@/shared/Pagination.tsx';
import type { ApprovalDecision, ApprovalRequest } from './approvalTypes.ts';
import {
  formatCompactHours,
  formatDateRange,
  getLeaveTone,
} from './approvalDisplay.ts';

export function PendingApprovalsPanel({
  isSubmitting = false,
  onDecision,
  requests,
}: {
  isSubmitting?: boolean;
  onDecision: (
    request: ApprovalRequest,
    decision: ApprovalDecision,
    comment: string
  ) => void;
  requests: ApprovalRequest[];
}) {
  const [selectedPage, setSelectedPage] = useState(1);
  const [comments, setComments] = useState<Record<number, string>>({});
  const pageSize = 5;
  const pageCount = Math.ceil(requests.length / pageSize);
  const page = Math.min(selectedPage, Math.max(1, pageCount));
  const visibleRequests = requests.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  return (
    <section className="min-w-0 rounded-lg border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6">
      <h1 className="h2 mb-6 text-primary">Pending Approvals</h1>
      {requests.length > 0 ? (
        <div className="space-y-4">
          {visibleRequests.map((request) => (
            <ApprovalRequestCard
              comment={comments[request.id] ?? ''}
              disabled={isSubmitting}
              key={request.id}
              onCommentChange={(comment) =>
                setComments((previous) => ({
                  ...previous,
                  [request.id]: comment,
                }))
              }
              onDecision={onDecision}
              request={request}
            />
          ))}
        </div>
      ) : (
        <NoPendingApprovals />
      )}
      {pageCount > 1 ? (
        <Pagination
          label="Pending approvals pagination"
          onPageChange={setSelectedPage}
          page={page}
          pageCount={pageCount}
          showPageCount
        />
      ) : null}
    </section>
  );
}

function ApprovalRequestCard({
  comment,
  disabled = false,
  onCommentChange,
  onDecision,
  request,
}: {
  comment: string;
  disabled?: boolean;
  onCommentChange: (comment: string) => void;
  onDecision: (
    request: ApprovalRequest,
    decision: ApprovalDecision,
    comment: string
  ) => void;
  request: ApprovalRequest;
}) {
  const tone = getLeaveTone(request.leaveType);
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = commentRef.current;
    if (!textarea) {
      return;
    }

    textarea.style.height = '';
    if (comment) {
      textarea.style.height = 'auto';
      const borderHeight = textarea.offsetHeight - textarea.clientHeight;
      textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
    }
  }, [comment]);

  const denyRequest = () => {
    if (!comment.trim()) {
      setCommentError('A decision comment is required when denying a request.');
      return;
    }

    setCommentError(null);
    onDecision(request, 'denied', comment);
  };

  return (
    <article className="grid gap-4 rounded-lg border border-base-300 bg-base-200/35 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-content">
        {request.facultyInitials}
      </div>
      <div className="min-w-0">
        <div className="font-bold text-base-content">{request.facultyName}</div>
        <div className="mt-1 text-sm text-base-content/70">
          <span className={`font-bold ${tone.text}`}>{request.leaveType}</span>
          <span> · {formatDateRange(request.startDate, request.endDate)}</span>
          <span> · {formatCompactHours(request.totalHours)}</span>
          <span> · {request.departmentName}</span>
        </div>
        <div className="mt-1 text-xs text-base-content/85">
          {`Submission Comment: ${request.note?.trim() || 'N/A'}`}
        </div>
      </div>
      <div className="sm:col-span-2 sm:col-start-2">
        <div className="form-control w-full">
          <label
            className="label pb-1 text-xs font-semibold text-base-content/70"
            htmlFor={`decision-comment-${request.id}`}
          >
            Decision Comment
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <textarea
              aria-describedby={
                commentError ? `comment-error-${request.id}` : undefined
              }
              aria-invalid={Boolean(commentError)}
              className="textarea textarea-bordered h-8 min-h-8 w-full flex-1 resize-none overflow-y-hidden py-1 text-sm"
              disabled={disabled}
              id={`decision-comment-${request.id}`}
              maxLength={2000}
              onChange={(event) => {
                onCommentChange(event.target.value);
                if (commentError) {
                  setCommentError(null);
                }
              }}
              placeholder="Add context for the faculty member and leave administrators"
              ref={commentRef}
              rows={1}
              value={comment}
            />
            <div className="flex flex-wrap gap-2 sm:flex-none">
              <button
                className="btn btn-primary btn-sm"
                disabled={disabled}
                onClick={() => onDecision(request, 'approved', comment)}
                type="button"
              >
                Approve
              </button>
              <button
                className="btn btn-error btn-sm"
                disabled={disabled}
                onClick={denyRequest}
                type="button"
              >
                Deny
              </button>
            </div>
          </div>
          <div className="mt-1">
            <div className="text-right text-xs text-base-content/70">
              {comment.length}/2000
            </div>
            {commentError ? (
              <div
                className="mt-1 text-sm text-error"
                id={`comment-error-${request.id}`}
              >
                {commentError}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

function NoPendingApprovals() {
  return (
    <div className="flex min-h-52 flex-col items-center justify-center gap-4 text-center text-base-content/70">
      <CheckIcon className="h-12 w-12 stroke-[1.5]" />
      <p className="text-base font-medium">
        No pending approvals. All caught up!
      </p>
    </div>
  );
}
