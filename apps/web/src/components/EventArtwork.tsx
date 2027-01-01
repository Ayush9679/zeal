import { useState } from 'react';
import { Music2, Sparkles, Trophy } from 'lucide-react';
import type { Event } from '../types/portal';
import { assetUrl } from '../lib/assetUrl';

export function EventArtwork({
  event,
  className = '',
}: {
  event: Event;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const Icon =
    event.category === 'cultural'
      ? Music2
      : event.category === 'technical'
        ? Sparkles
        : Trophy;
  return event.bannerUrl && !failed ? (
    <img
      className={`event-art ${className}`}
      src={assetUrl(event.bannerUrl)}
      alt={`${event.name} artwork`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  ) : (
    <div
      className={`event-art quiz-art ${className}`}
      role="img"
      aria-label={`${event.name} category artwork unavailable`}
    >
      <Icon size={54} aria-hidden="true" />
    </div>
  );
}
