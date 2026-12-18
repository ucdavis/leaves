export function Pagination({
  label = 'Pagination',
  onPageChange,
  page,
  pageCount,
  showPageCount = false,
}: {
  label?: string;
  onPageChange: (page: number) => void;
  page: number;
  pageCount: number;
  showPageCount?: boolean;
}) {
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-end gap-3 py-2"
    >
      {showPageCount ? (
        <span aria-live="polite" className="text-sm text-base-content/70">
          Page {pageCount === 0 ? 0 : page} of {pageCount}
        </span>
      ) : null}
      <button
        className="btn btn-sm min-h-11"
        disabled={page <= 1 || pageCount === 0}
        onClick={() => onPageChange(page - 1)}
        type="button"
      >
        Previous
      </button>
      <button
        className="btn btn-sm min-h-11"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
        type="button"
      >
        Next
      </button>
    </nav>
  );
}
