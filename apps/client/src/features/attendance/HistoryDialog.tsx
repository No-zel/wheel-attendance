import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ParticipantSummary } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { ErrorState, Loading } from '../../components/Feedback';
import { api } from '../../services/api';
import { eventDate } from '../../lib/utils';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
interface History {
  record: { status: 'present' | 'voided'; version: number; checkedInAt: string } | null;
  items: {
    id: string;
    action: string;
    reason: string | null;
    createdAt: string;
    actor: string | null;
    details: { before?: string; after?: string };
  }[];
}
export function HistoryDialog({
  eventId,
  participant,
  onClose,
  readOnly = false,
}: {
  eventId: string;
  participant: Pick<ParticipantSummary, 'id' | 'firstName' | 'lastName'>;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    refresh = useWorkspaceRefresh();
  const query = useQuery({
    queryKey: ['attendance-history', eventId, participant.id],
    queryFn: () => api<History>(`/attendance/${eventId}/${participant.id}/history`),
  });
  async function correct(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!query.data?.record) return;
    const reason = new FormData(e.currentTarget).get('reason');
    setError('');
    setPending(true);
    try {
      await api(`/attendance/${eventId}/${participant.id}/correction`, {
        method: 'POST',
        body: JSON.stringify({
          status: query.data.record.status === 'present' ? 'voided' : 'present',
          version: query.data.record.version,
          reason,
        }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title={`Attendance history · ${participant.firstName}`} onClose={onClose}>
      <div className="editor-form">
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} />
        ) : (
          <>
            <p>
              <strong>
                {participant.firstName} {participant.lastName}
              </strong>{' '}
              · {query.data.record?.status ?? 'No check-in record'}
            </p>
            {query.data.record && !readOnly && (
              <form
                onSubmit={(e) => {
                  void correct(e);
                }}
              >
                <label>
                  Correction reason
                  <textarea name="reason" minLength={5} maxLength={1000} required rows={3} />
                </label>
                <p className="muted">
                  The original check-in is kept. Your name, reason and change will be recorded.
                </p>
                <div className="modal-actions">
                  <Button disabled={pending}>
                    {pending
                      ? 'Saving…'
                      : query.data.record.status === 'present'
                        ? 'Void attendance'
                        : 'Restore attendance'}
                  </Button>
                </div>
              </form>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <h3 className="history-title">Audit history</h3>
            {query.data.items.length ? (
              query.data.items.map((item) => (
                <article className="audit-entry" key={item.id}>
                  <strong>{item.action.replaceAll('attendance.', '').replaceAll('-', ' ')}</strong>
                  <span>
                    {item.actor ?? 'Self-service'} ·{' '}
                    {eventDate(item.createdAt, { hour: 'numeric', minute: '2-digit' })}
                  </span>
                  {item.details.before && (
                    <p>
                      {item.details.before} → {item.details.after}
                    </p>
                  )}
                  {item.reason && <p>{item.reason}</p>}
                </article>
              ))
            ) : (
              <p className="muted">No recorded changes yet.</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
