import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
interface Person {
  id: string;
  employeeId: string | null;
  firstName: string;
  lastName: string;
  department: string | null;
}
export function AssignDialog({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const [search, setSearch] = useState(''),
    [draft, setDraft] = useState(''),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    refresh = useWorkspaceRefresh();
  const query = useQuery({
    queryKey: ['unassigned', eventId, search],
    enabled: !!search,
    queryFn: () =>
      api<{ items: Person[] }>(
        `/participants/unassigned?${new URLSearchParams({ eventId, search })}`,
      ),
  });
  async function assign(id: string) {
    setPending(true);
    setError('');
    try {
      await api(`/participants/${id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ eventId }),
      });
      await refresh();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title="Assign an existing participant" onClose={onClose}>
      <div className="editor-form">
        <p>
          Find an existing master profile to add to this event. Check-in records and credentials are
          kept separately for each event.
        </p>
        <form
          className="inline-actions"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(draft);
          }}
        >
          <input
            aria-label="Search existing profiles"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            minLength={1}
            maxLength={100}
            required
            placeholder="Name or employee ID"
          />
          <Button variant="outline">Find</Button>
        </form>
        {query.isFetching && <p role="status">Searching…</p>}
        {query.error && (
          <p role="alert" className="form-error">
            {query.error.message}
          </p>
        )}
        {query.data?.items.map((p) => (
          <div className="station-row" key={p.id}>
            <span>
              <strong>
                {p.firstName} {p.lastName}
              </strong>
              <small>
                {p.employeeId ?? 'Guest'} · {p.department ?? 'No department'}
              </small>
            </span>
            <Button
              disabled={pending}
              size="sm"
              onClick={() => {
                void assign(p.id);
              }}
            >
              Assign
            </Button>
          </div>
        ))}
        {query.data && !query.data.items.length && (
          <p className="muted">No unassigned profiles match this search.</p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
