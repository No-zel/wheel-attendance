import { useEffect, useState } from 'react';
import { Gift, Maximize, Monitor } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { welcomeFeedSchema, type WelcomeRegistration } from '@wheel/shared';
import { Button } from '../../components/ui/button';
import { Empty, ErrorState, Loading } from '../../components/Feedback';
import { useEvents } from '../../hooks/useEvents';
import { api, ApiError } from '../../services/api';
import { useAttendanceQr } from '../attendance/useAttendanceQr';
import { FestiveBackground } from './FestiveBackground';
import './christmas-welcome.css';

const greetingMs = 10000;

export function ChristmasWelcomeWorkspace() {
  const events = useEvents();
  const [eventId, setEventId] = useState('');
  const event =
    events.data?.items.find((item) => item.id === eventId) ??
    events.data?.items.find((item) => item.status === 'active') ??
    events.data?.items[0];
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} retry={() => void events.refetch()} />;
  if (!event)
    return <Empty title="Create an event first">Add an event to open its welcome display.</Empty>;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Christmas Welcome</h1>
          <p>Welcome guests as they register.</p>
        </div>
        <Button asChild>
          <a href={`/display/welcome/${event.id}`} target="_blank" rel="noreferrer">
            <Monitor size={16} /> Open welcome display
          </a>
        </Button>
      </div>
      <section className="panel welcome-settings" aria-label="Welcome display settings">
        <div className="event-selection">
          <label>
            Event
            <select value={event.id} onChange={(e) => setEventId(e.target.value)}>
              {events.data.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <h2>Welcome to {event.name}</h2>
        <p>New registrations appear in order for 10 seconds each while this display is open.</p>
      </section>
    </>
  );
}

export function ChristmasWelcomeProjector() {
  const { eventId = '' } = useParams();
  return <WelcomeScreen key={eventId} eventId={eventId} />;
}

function WelcomeScreen({ eventId }: { eventId: string }) {
  const [eventName, setEventName] = useState('');
  const [eventCode, setEventCode] = useState('');
  const [queue, setQueue] = useState<WelcomeRegistration[]>([]);
  const [connectionError, setConnectionError] = useState('');
  const [fullscreenError, setFullscreenError] = useState('');
  const current = queue[0];

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let cursor: string | undefined;
    const path = `/attendance/${encodeURIComponent(eventId)}/welcome`;
    async function poll() {
      const query = cursor === undefined ? '' : `?${new URLSearchParams({ cursor })}`;
      try {
        const feed = welcomeFeedSchema.parse(
          await api<unknown>(path + query, { signal: controller.signal }),
        );
        if (controller.signal.aborted) return;
        cursor = feed.cursor;
        setEventName(feed.eventName);
        setEventCode(feed.eventCode);
        setConnectionError('');
        if (feed.registrations.length) setQueue((previous) => [...previous, ...feed.registrations]);
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
          setQueue([]);
          setEventName('');
          setEventCode('');
          setConnectionError(e.message);
          return;
        }
        setConnectionError('Connection interrupted. Reconnecting…');
      }
      timer = window.setTimeout(() => void poll(), 1000);
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [eventId]);

  useEffect(() => {
    if (!current) return;
    const timeout = window.setTimeout(() => setQueue((items) => items.slice(1)), greetingMs);
    return () => window.clearTimeout(timeout);
  }, [current]);

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setFullscreenError('');
    } catch {
      setFullscreenError('Fullscreen is unavailable in this browser.');
    }
  }

  return (
    <main className="welcome-projector">
      <FestiveBackground classic={false} />
      <Button
        className="welcome-fullscreen"
        variant="outline"
        size="icon"
        aria-label="Toggle fullscreen"
        onClick={() => void fullscreen()}
      >
        <Maximize size={19} />
      </Button>
      <div className={`welcome-stage${current ? ' welcome-stage-greeting' : ''}`}>
        {eventCode ? (
          <>
            {current ? (
              <GuestGreeting key={current.id} guest={current} />
            ) : (
              <div className="welcome-idle">
                <Gift aria-hidden="true" />
                <p>Welcome to</p>
                <h1>{eventName}</h1>
              </div>
            )}
            <WelcomeAttendanceQr code={eventCode} />
          </>
        ) : !connectionError ? (
          <Loading />
        ) : null}
      </div>
      {(fullscreenError || connectionError) && (
        <p className="welcome-status" role="status">
          {fullscreenError || connectionError}
        </p>
      )}
    </main>
  );
}

function WelcomeAttendanceQr({ code }: { code: string }) {
  const { url, image } = useAttendanceQr(code);
  return (
    <a className="welcome-registration" href={url} target="_blank" rel="noreferrer">
      {image && <img src={image} alt="Attendance registration QR code" width={480} height={480} />}
      <span>{image ? 'Scan to register' : 'Open attendance registration'}</span>
    </a>
  );
}

function GuestGreeting({ guest }: { guest: WelcomeRegistration }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <div className="welcome-greeting">
      <h1>
        Say Hello to <strong>{guest.name}</strong>
      </h1>
      {guest.photoUrl && !photoFailed ? (
        <img
          src={guest.photoUrl}
          alt={`Registration photo of ${guest.name}`}
          onError={() => setPhotoFailed(true)}
        />
      ) : (
        <Gift aria-hidden="true" />
      )}
    </div>
  );
}
