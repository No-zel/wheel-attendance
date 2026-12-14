import { useState } from 'react';
import { SPIN_DURATION_MS, type PrizeSummary } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function PrizeEditor({
  eventId,
  prize,
  onClose,
}: {
  eventId: string;
  prize?: PrizeSummary;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    refresh = useWorkspaceRefresh();
  async function save(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError('');
    try {
      await api(prize ? `/prizes/${prize.id}` : '/prizes', {
        method: prize ? 'PUT' : 'POST',
        body: JSON.stringify({
          eventId,
          version: prize?.version,
          name: f.get('name'),
          description: f.get('description'),
          category: f.get('category'),
          quantity: Number(f.get('quantity')),
          drawOrder: Number(f.get('drawOrder')),
          spinDurationMs: Number(f.get('spinDuration')) * 1000,
          allowPreviousWinners: f.has('allowPreviousWinners'),
          status: f.get('status'),
        }),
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
    <Modal title={prize ? 'Edit prize' : 'Add a prize'} onClose={onClose}>
      <form
        className="editor-form"
        onSubmit={(e) => {
          void save(e);
        }}
      >
        <label>
          Prize name
          <input name="name" defaultValue={prize?.name} maxLength={150} required />
        </label>
        <div className="form-grid">
          <label>
            Category
            <select name="category" defaultValue={prize?.category ?? 'Minor Prize'}>
              {['Minor Prize', 'Major Prize', 'Grand Prize', 'Special Prize'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select name="status" defaultValue={prize?.status ?? 'active'}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            Quantity
            <input
              name="quantity"
              type="number"
              min={Math.max(1, prize?.awarded ?? 0)}
              max={10000}
              defaultValue={prize?.quantity ?? 1}
              required
            />
          </label>
          <label>
            Draw order
            <input
              name="drawOrder"
              type="number"
              min={0}
              max={10000}
              defaultValue={prize?.drawOrder ?? 0}
              required
            />
          </label>
          <label>
            Spin duration (seconds)
            <input
              name="spinDuration"
              type="number"
              min={5}
              max={30}
              step={1}
              defaultValue={(prize?.spinDurationMs ?? SPIN_DURATION_MS) / 1000}
              required
            />
            <small>5–30 seconds, including the final slowdown.</small>
          </label>
        </div>
        <label>
          Description
          <textarea
            name="description"
            maxLength={2000}
            defaultValue={prize?.description}
            rows={3}
          />
        </label>
        <label className="checkbox-label">
          <input
            name="allowPreviousWinners"
            type="checkbox"
            defaultChecked={prize?.allowPreviousWinners}
          />
          Allow previous winners for this prize
        </label>
        <p className="muted">
          Set the exception on prizes in categories that may award previous winners. Deactivate a
          prize to remove it from future draws while preserving history.
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending}>{pending ? 'Saving…' : 'Save prize'}</Button>
        </div>
      </form>
    </Modal>
  );
}
