import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Station } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function StationsDialog({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const query = useQuery({
      queryKey: ['stations', eventId],
      queryFn: () => api<{ items: Station[] }>(`/attendance/${eventId}/stations`),
    }),
    refresh = useWorkspaceRefresh();
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  async function create(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      name = new FormData(form).get('name');
    setPending(true);
    setError('');
    try {
      await api(`/attendance/${eventId}/stations`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      await refresh();
      form.reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function toggle(station: Station) {
    setPending(true);
    setError('');
    try {
      await api(`/attendance/${eventId}/stations/${station.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !station.active }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title="Registration stations" onClose={onClose}>
      <div className="editor-form">
        <p className="muted">
          Each staff check-in records the selected station and signed-in staff member.
        </p>
        {query.error && (
          <p role="alert" className="form-error">
            {query.error.message}
          </p>
        )}
        {query.data?.items.map((s) => (
          <div className="station-row" key={s.id}>
            <span>
              {s.name}
              <small>{s.active ? 'Active' : 'Inactive'}</small>
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                void toggle(s);
              }}
            >
              {s.active ? 'Deactivate' : 'Activate'}
            </Button>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            void create(e);
          }}
        >
          <label>
            New station name
            <input name="name" maxLength={100} required />
          </label>
          <div className="modal-actions">
            <Button disabled={pending}>{pending ? 'Saving…' : 'Add station'}</Button>
          </div>
        </form>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
