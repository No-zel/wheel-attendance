import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gift, Plus, Pencil, ImagePlus } from 'lucide-react';
import type { PrizeSummary } from '@wheel/shared';
import { useEvents } from '../../hooks/useEvents';
import { useAuth } from '../../hooks/useAuth';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { useEventConnection } from '../../hooks/useEventConnection';
import { api } from '../../services/api';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { PrizeEditor } from './PrizeEditor';
export function Prizes() {
  const events = useEvents(),
    auth = useAuth(),
    refresh = useWorkspaceRefresh();
  const [eventId, setEventId] = useState(''),
    [editor, setEditor] = useState<PrizeSummary | 'new' | null>(null),
    [image, setImage] = useState<PrizeSummary | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const event =
      events.data?.items.find((e) => e.id === eventId) ??
      events.data?.items.find((e) => e.status === 'active') ??
      events.data?.items[0],
    admin = auth.user?.role === 'admin';
  useEventConnection(event?.status === 'active' ? event.code : undefined);
  const query = useQuery({
    queryKey: ['prizes', event?.id],
    enabled: !!event,
    queryFn: () => api<{ items: PrizeSummary[] }>(`/prizes?eventId=${event!.id}`),
  });
  async function upload(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!image || !event) return;
    setPending(true);
    setError('');
    try {
      await api(`/prizes/${image.id}/image?eventId=${event.id}`, {
        method: 'POST',
        body: new FormData(e.currentTarget),
      });
      await refresh();
      setImage(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (events.error || query.error) return <ErrorState error={(events.error ?? query.error)!} />;
  if (events.isPending || (event && query.isPending)) return <Loading />;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">SOMETHING TO LOOK FORWARD TO</span>
          <h1>The prize collection</h1>
          <p>Every unit accounted for, from the first spin to the final claim.</p>
        </div>
        {admin && event?.status !== 'archived' && (
          <Button
            onClick={() => {
              setEventId(event!.id);
              setEditor('new');
            }}
            disabled={!event}
          >
            <Plus size={15} />
            Add prize
          </Button>
        )}
      </div>
      {event && (
        <div className="event-selection">
          <label>
            Event
            <select value={event.id} onChange={(e) => setEventId(e.target.value)}>
              {events.data?.items.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.status}
                </option>
              ))}
            </select>
          </label>
          <span className="muted">
            Pending winners reserve a prize unit. Unclaimed awards remain reserved.
          </span>
        </div>
      )}
      <section className="prize-grid">
        {query.data?.items.length ? (
          query.data.items.map((p) => (
            <article className="panel prize-card" key={p.id}>
              <div className="prize-art">
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt={p.name} />
                ) : (
                  <Gift size={42} strokeWidth={1} />
                )}
                <span>NO. {String(p.drawOrder).padStart(2, '0')}</span>
              </div>
              <span className="section-kicker">
                {p.category} · {p.status}
              </span>
              <h2>{p.name}</h2>
              {p.description && <p className="muted">{p.description}</p>}
              <div className="prize-card-count">
                <span>{p.remaining} remaining</span>
                <span>{p.quantity} total</span>
              </div>
              <div className="prize-ledger">
                <span>{p.awarded} reserved / awarded</span>
                <span>{p.claimed} claimed</span>
              </div>
              {p.allowPreviousWinners && (
                <p className="prize-exception">Previous winners eligible</p>
              )}
              {admin && event?.status !== 'archived' && (
                <div className="inline-actions">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEventId(p.eventId);
                      setEditor(p);
                    }}
                  >
                    <Pencil size={14} />
                    Edit prize
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setImage(p);
                      setError('');
                    }}
                  >
                    <ImagePlus size={14} />
                    Image
                  </Button>
                </div>
              )}
            </article>
          ))
        ) : (
          <Empty title="No prizes yet">Add the first prize to this event.</Empty>
        )}
      </section>
      {editor && event && (
        <PrizeEditor
          eventId={event.id}
          prize={editor === 'new' ? undefined : editor}
          onClose={() => setEditor(null)}
        />
      )}{' '}
      {image && event && (
        <Modal title="Prize display image" onClose={() => setImage(null)}>
          <form
            className="editor-form"
            onSubmit={(e) => {
              void upload(e);
            }}
          >
            <label>
              PNG or JPEG image
              <input type="file" name="file" accept="image/png,image/jpeg" required />
            </label>
            <p className="muted">Maximum 2 MB; resized and stripped of metadata.</p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              {image.imageUrl && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setPending(true);
                    void api(`/prizes/${image.id}/image`, {
                      method: 'DELETE',
                      body: JSON.stringify({ eventId: event.id }),
                    })
                      .then(async () => {
                        await refresh();
                        setImage(null);
                      })
                      .catch((e: Error) => setError(e.message))
                      .finally(() => setPending(false));
                  }}
                >
                  Remove image
                </Button>
              )}
              <Button disabled={pending}>{pending ? 'Saving…' : 'Save image'}</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
