import { useRef, useState } from 'react';
import type { RaffleDraw } from '@wheel/shared';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { api, ApiError } from '../../services/api';
import { newRequestId } from '../../lib/requestId';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function WinnerActions({
  draw,
  readOnly = false,
}: {
  draw: RaffleDraw;
  readOnly?: boolean;
}) {
  const refresh = useWorkspaceRefresh(),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [redraw, setRedraw] = useState(false);
  const attempt = useRef<string | null>(null);
  async function action(kind: 'confirm' | 'claim' | 'redraw', reason?: string) {
    setPending(true);
    setError('');
    try {
      if (kind === 'redraw') attempt.current ??= newRequestId();
      await api(`/raffle/${draw.eventId}/draws/${draw.id}/${kind}`, {
        method: 'POST',
        body: JSON.stringify(
          kind === 'redraw' ? { prizeId: draw.prizeId, requestId: attempt.current, reason } : {},
        ),
      });
      attempt.current = null;
      setRedraw(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status < 500) attempt.current = null;
    } finally {
      setPending(false);
    }
  }
  if (!draw.winner || readOnly || draw.status === 'redrawn') return null;
  return (
    <>
      <div className="inline-actions wrap winner-actions">
        {draw.status === 'revealed' && (
          <Button
            disabled={pending}
            onClick={() => {
              void action('confirm');
            }}
          >
            Confirm winner
          </Button>
        )}
        {draw.winner.status === 'confirmed' && (
          <Button
            disabled={pending}
            onClick={() => {
              void action('claim');
            }}
          >
            Confirm prize claim
          </Button>
        )}
        {draw.winner.status !== 'claimed' && (
          <Button variant="outline" disabled={pending} onClick={() => setRedraw(true)}>
            Request audited redraw
          </Button>
        )}
      </div>
      {error && !redraw && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {redraw && (
        <Modal
          title="Request an audited redraw"
          onClose={() => {
            if (!pending) {
              setRedraw(false);
              attempt.current = null;
            }
          }}
        >
          <form
            className="editor-form"
            onSubmit={(e) => {
              e.preventDefault();
              void action('redraw', String(new FormData(e.currentTarget).get('reason')));
            }}
          >
            <p>
              The recorded winner <strong>{draw.winner.name}</strong> and this draw will remain in
              history. The replacement excludes this participant and previous redraw recipients in
              this chain. The wheel stays idle until you start the next draw.
            </p>
            <label>
              Redraw reason
              <textarea name="reason" required minLength={5} maxLength={1000} rows={3} />
            </label>
            <p className="muted">
              If no eligible replacements remain, nothing changes and the original award stays
              reserved.
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setRedraw(false)}
              >
                Cancel
              </Button>
              <Button disabled={pending}>
                {pending ? 'Saving redraw request…' : 'Request redraw and stay idle'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
