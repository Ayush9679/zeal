export function EventCardSkeleton() {
  return (
    <article className="event-card event-card-skeleton" aria-hidden="true">
      <div className="event-art-frame">
        <div className="skeleton-block skeleton-art" />
      </div>
      <div className="event-card-body">
        <div className="event-card-title">
          <div className="skeleton-title-lines">
            <span className="skeleton-block skeleton-line skeleton-title" />
            <span className="skeleton-block skeleton-line skeleton-festival" />
          </div>
        </div>
        <span className="skeleton-block skeleton-line skeleton-category" />
        <div className="event-meta skeleton-meta">
          {['Entry fee', 'Team size', 'Venue', 'Date', 'Timing'].map((label) => (
            <span key={label}>
              {label}<strong className="skeleton-block skeleton-line skeleton-meta-value" />
            </span>
          ))}
        </div>
        <div className="card-actions skeleton-card-actions">
          <span className="skeleton-block skeleton-button" />
          <span className="skeleton-block skeleton-button" />
        </div>
      </div>
    </article>
  );
}

export function EventCardSkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="event-grid event-skeleton-grid" role="status" aria-label="Loading events">
      <span className="sr-only">Loading events…</span>
      {Array.from({ length: count }, (_, index) => <EventCardSkeleton key={index} />)}
    </div>
  );
}
