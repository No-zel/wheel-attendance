import { Link, useParams } from 'react-router-dom';
import { Gift, Sparkles } from 'lucide-react';
import { CheckInForm } from '../features/attendance/CheckInForm';
import { usePublicEvent } from '../features/events/usePublicEvent';
import { useEventConnection } from '../hooks/useEventConnection';
import { ErrorState, Loading } from '../components/Feedback';
import { FestiveBackground } from '../features/presentation/FestiveBackground';
export function PublicEvent() {
  const { eventCode } = useParams();
  const query = usePublicEvent(eventCode ?? '');
  useEventConnection(query.data?.event.code, 'public');
  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} />;
  const { event } = query.data;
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
          <CheckInForm key={event.code} event={event} />
        </div>
        <Link className="public-staff-link" to="/login">
          All rights reserved - MCH IT Team
        </Link>
      </div>
    </div>
  );
}
