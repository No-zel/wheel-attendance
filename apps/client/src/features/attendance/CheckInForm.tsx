import { useEffect } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { PublicEvent } from '@wheel/shared';
import { RegistrationForm } from './RegistrationForm';
export function CheckInForm({ event }: { event: PublicEvent }) {
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  if (!event.registrationOpen || !event.selfServiceEnabled)
    return (
      <>
        <LockKeyhole size={22} />
        <h2>
          {!event.registrationOpen ? 'Registration is closed' : 'Self-registration is disabled'}
        </h2>
        <p>Please see the event team for assistance.</p>
      </>
    );
  return <RegistrationForm eventCode={event.code} />;
}
