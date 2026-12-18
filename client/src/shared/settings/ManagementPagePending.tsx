export function ManagementPagePending({ subject }: { subject: string }) {
  return (
    <section className="card border border-main-border bg-base-100">
      <div className="card-body p-6">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="loading loading-spinner loading-lg text-primary"
          />
          <h2 className="text-lg font-semibold text-primary">
            Loading {subject} data
          </h2>
        </div>
      </div>
    </section>
  );
}
