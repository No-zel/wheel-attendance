import { useState } from 'react';
import {
  CalendarDays,
  MapPin,
  Monitor,
  Plus,
  Pencil,
  Archive,
  Play,
  ImagePlus,
} from 'lucide-react';
import type { EventSummary } from '@wheel/shared';
import { useEvents } from '../../hooks/useEvents';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { eventDate } from '../../lib/utils';
import { api } from '../../services/api';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { AttendanceQr } from '../overview/AttendanceQr';
import { EventEditor } from './EventEditor';
export function Events() {
  const query = useEvents(),
    refresh = useWorkspaceRefresh();
  const [editor, setEditor] = useState<EventSummary | 'new' | null>(null),
    [action, setAction] = useState<{ event: EventSummary; status: 'active' | 'archived' } | null>(
      null,
    ),
    [logo, setLogo] = useState<EventSummary | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  async function changeStatus() {
    if (!action) return;
    setPending(true);
    setError('');
    try {
      await api(`/events/${action.event.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: action.status }),
      });
      await refresh();
      setAction(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function saveLogo(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!logo) return;
    setPending(true);
    setError('');
    try {
      const form = new FormData(e.currentTarget);
      await api(`/events/${logo.id}/logo`, { method: 'POST', body: form });
      await refresh();
      setLogo(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} />;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">YOUR CELEBRATIONS</span>
          <h1>Events</h1>
          <p>Set the scene, welcome your guests, and keep every event separate.</p>
        </div>
        <Button onClick={() => setEditor('new')}>
          <Plus size={16} />
          Create event
        </Button>
      </div>
      <div className="event-list">
        {query.data.items.length ? (
          query.data.items.map((event) => (
            <section className="panel event-card" key={event.id} data-theme={event.theme}>
              <div className="panel-heading">
                <span className="section-kicker">{event.theme} edition</span>
                <span className={`status-tag ${event.status === 'archived' ? 'neutral' : ''}`}>
                  {event.status}
                </span>
              </div>
              <div className="event-card-title">
                {event.logoUrl && (
                  <img
                    src={`${event.logoUrl}?v=${event.version}`}
                    alt="Event logo"
                    className="event-logo"
                  />
                )}
                <h2>{event.name}</h2>
              </div>
              <p>{event.description}</p>
              <div className="event-card-meta">
                <span>
                  <CalendarDays size={16} />
                  {eventDate(event.startsAt, { hour: 'numeric', minute: '2-digit' })} PHT
                </span>
                <span>
                  <MapPin size={16} />
                  {event.venue}
                </span>
                <span>
                  Registration {event.registrationOpen ? 'open' : 'closed'} · Self-service{' '}
                  {event.selfServiceEnabled ? 'enabled' : 'disabled'}
                </span>
              </div>
              <div className="event-rules">
                {event.presentOnly ? 'Present guests only' : 'All active registered guests'} ·{' '}
                {event.excludePreviousWinners
                  ? 'Previous winners excluded'
                  : 'Previous winners eligible'}
              </div>
              <div className="event-card-footer">
                <div className="inline-actions wrap">
                  {event.status !== 'archived' && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => setEditor(event)}>
                        <Pencil size={14} />
                        Edit event
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setLogo(event);
                          setError('');
                        }}
                      >
                        <ImagePlus size={14} />
                        Logo
                      </Button>
                      {event.status !== 'active' && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setAction({ event, status: 'active' });
                            setError('');
                          }}
                        >
                          <Play size={14} />
                          Activate
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setAction({ event, status: 'archived' });
                          setError('');
                        }}
                      >
                        <Archive size={14} />
                        Archive
                      </Button>
                    </>
                  )}
                </div>
                {event.status === 'active' && (
                  <div className="inline-actions wrap">
                    <AttendanceQr
                      code={event.code}
                      open={
                        event.status === 'active' &&
                        event.registrationOpen &&
                        event.selfServiceEnabled
                      }
                    />
                    <Button asChild variant="outline">
                      <a href={`/display/${event.code}`} target="_blank" rel="noreferrer">
                        <Monitor size={16} />
                        Open display
                      </a>
                    </Button>
                  </div>
                )}
              </div>
            </section>
          ))
        ) : (
          <Empty title="Your first celebration starts here">
            Create an event to begin adding your guests.
          </Empty>
        )}
      </div>
      {editor && (
        <EventEditor
          event={editor === 'new' ? undefined : editor}
          onClose={() => setEditor(null)}
        />
      )}{' '}
      {action && (
        <Modal
          title={action.status === 'active' ? 'Activate this event?' : 'Archive this event?'}
          onClose={() => setAction(null)}
        >
          <div className="editor-form">
            <p>
              <strong>{action.event.name}</strong>
            </p>
            <p>
              {action.status === 'active'
                ? 'The current active event will become a draft and its registration will close. Records stay with their original event. Open registration after activation when you are ready.'
                : 'Registration will close and this event will become read only. Attendance and raffle history will be preserved.'}
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <Button variant="outline" onClick={() => setAction(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  void changeStatus();
                }}
                disabled={pending}
              >
                {pending
                  ? 'Updating…'
                  : action.status === 'active'
                    ? 'Activate event'
                    : 'Archive event'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {logo && (
        <Modal title="Event logo" onClose={() => setLogo(null)}>
          <form
            className="editor-form"
            onSubmit={(e) => {
              void saveLogo(e);
            }}
          >
            <label>
              PNG or JPEG logo
              <input type="file" name="file" accept="image/png,image/jpeg" required />
            </label>
            <p className="muted">Maximum 2 MB. Images are resized and metadata is removed.</p>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <div className="modal-actions">
              {logo.logoUrl && (
                <Button
                  variant="outline"
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setPending(true);
                    void api(`/events/${logo.id}/logo`, { method: 'DELETE' })
                      .then(async () => {
                        await refresh();
                        setLogo(null);
                      })
                      .catch((e: Error) => setError(e.message))
                      .finally(() => setPending(false));
                  }}
                >
                  Remove logo
                </Button>
              )}
              <Button disabled={pending}>{pending ? 'Uploading…' : 'Save logo'}</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
