import { useState } from 'react';
import type { EventSummary, EventInput } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useDepartments } from '../../hooks/useDepartments';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function EventEditor({ event, onClose }: { event?: EventSummary; onClose: () => void }) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    departments = useDepartments(),
    refresh = useWorkspaceRefresh();
  const startsAt = event
    ? new Date(new Date(event.startsAt).getTime() + 8 * 3600000).toISOString().slice(0, 16)
    : '';
  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setPending(true);
    const f = new FormData(e.currentTarget);
    const input: EventInput = {
      code: String(f.get('code')),
      name: String(f.get('name')),
      startsAt: `${f.get('startsAt')}:00+08:00`,
      venue: String(f.get('venue')),
      description: String(f.get('description')),
      theme: f.get('theme') as EventInput['theme'],
      registrationOpen: f.has('registrationOpen'),
      selfServiceEnabled: f.has('selfServiceEnabled'),
      presentOnly: f.has('presentOnly'),
      excludePreviousWinners: f.has('excludePreviousWinners'),
      eligibleDepartmentId: String(f.get('eligibleDepartmentId')) || null,
      requireConfirmation: f.has('requireConfirmation'),
      spinDurationMs: Number(f.get('spinDurationMs')),
    };
    try {
      await api(event ? `/events/${event.id}` : '/events', {
        method: event ? 'PUT' : 'POST',
        body: JSON.stringify({ ...input, version: event?.version }),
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
    <Modal title={event ? 'Edit event' : 'Create an event'} onClose={onClose} wide>
      <form
        className="editor-form"
        onSubmit={(e) => {
          void submit(e);
        }}
      >
        <div className="form-grid">
          <label>
            Event name
            <input name="name" defaultValue={event?.name} required maxLength={150} />
          </label>
          <label>
            Event code
            <input
              name="code"
              defaultValue={event?.code}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              minLength={3}
              maxLength={80}
              required
            />
            <small>Lowercase words with hyphens. Used in attendance links.</small>
          </label>
          <label>
            Date and time (Asia/Manila)
            <input name="startsAt" type="datetime-local" defaultValue={startsAt} required />
          </label>
          <label>
            Venue
            <input name="venue" defaultValue={event?.venue} maxLength={200} />
          </label>
          <label>
            Theme
            <select name="theme" defaultValue={event?.theme ?? 'christmas'}>
              <option value="christmas">Christmas · Burgundy & gold</option>
              <option value="classic">Classic · Evergreen & ivory</option>
            </select>
          </label>
          <label>
            Eligible department
            <select name="eligibleDepartmentId" defaultValue={event?.eligibleDepartmentId ?? ''}>
              <option value="">All departments</option>
              {departments.data?.items.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={event?.description}
            maxLength={2000}
            rows={3}
          />
        </label>
        <fieldset>
          <legend>Registration</legend>
          <label className="checkbox-label">
            <input
              name="registrationOpen"
              type="checkbox"
              defaultChecked={event?.registrationOpen}
            />
            Open attendance registration
          </label>
          <label className="checkbox-label">
            <input
              name="selfServiceEnabled"
              type="checkbox"
              defaultChecked={event?.selfServiceEnabled}
            />
            Enable self-registration
          </label>
          <p className="muted">
            Only the active event accepts check-ins. Activation closes registration until you reopen
            it.
          </p>
        </fieldset>
        <fieldset>
          <legend>Raffle eligibility</legend>
          <label>
            Spin duration (milliseconds)
            <input
              name="spinDurationMs"
              type="number"
              min={3000}
              max={30000}
              step={1000}
              defaultValue={event?.spinDurationMs ?? 8000}
            />
            <small>3,000–30,000 milliseconds; all screens use the server timing.</small>
          </label>
          <label className="checkbox-label">
            <input name="presentOnly" type="checkbox" defaultChecked={event?.presentOnly ?? true} />
            Present participants only
          </label>
          <label className="checkbox-label">
            <input
              name="excludePreviousWinners"
              type="checkbox"
              defaultChecked={event?.excludePreviousWinners ?? true}
            />
            Exclude previous winners
          </label>
          <label className="checkbox-label">
            <input
              name="requireConfirmation"
              type="checkbox"
              defaultChecked={event?.requireConfirmation ?? true}
            />
            Require winner confirmation
          </label>
          <p className="muted">
            These rules update the eligible count. Raffle drawing arrives in Phase 3.
          </p>
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending}>{pending ? 'Saving…' : 'Save event'}</Button>
        </div>
      </form>
    </Modal>
  );
}
