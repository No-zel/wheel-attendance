import { Link, useParams } from 'react-router-dom';
import { Gift, Sparkles } from 'lucide-react';
import { CheckInForm } from '../features/attendance/CheckInForm';
import { usePublicEvent } from '../features/events/usePublicEvent';
import { useEventConnection } from '../hooks/useEventConnection';
import { ErrorState, Loading } from '../components/Feedback';
import { FestiveBackground } from '../features/presentation/FestiveBackground';
import { ApiError } from '../services/api';
export function PublicEvent() {
  const { eventCode } = useParams();
  const query = usePublicEvent(eventCode ?? '');
  const unavailable = query.error instanceof ApiError && query.error.status === 404;
  const event = unavailable ? undefined : query.data?.event;
  useEventConnection(event?.code, 'public');
  if (!event)
    return query.error ? (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    ) : (
      <Loading />
    );
  return (
    <div className="public-page" data-theme={event.theme}>
      <FestiveBackground classic={event.theme === 'classic'} />
      <div className="public-frame">
        <span className="eyebrow gold">
          <Sparkles size={15} /> {event.theme.toUpperCase()} EDITION
        </span>
        {event.logoUrl ? (
          <img className="public-logo" src={event.logoUrl} alt="Event logo" />
        ) : (
          <Gift className="public-gift" size={48} strokeWidth={1} />
        )}
        <h1>{event.name}</h1>
        <p className="public-description">{event.description}</p>
        <div className="public-message">
          {query.error && <p role="status">Connection interrupted. Reconnecting…</p>}
          <CheckInForm key={event.code} event={event} />
        </div>
        <Link className="public-staff-link" to="/login">
          All rights reserved - MCH IT Team
        </Link>
      </div>
    </div>
  );
}
