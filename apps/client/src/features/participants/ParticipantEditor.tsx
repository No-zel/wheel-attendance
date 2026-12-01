import { useState } from 'react';
import type { ParticipantSummary } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useDepartments } from '../../hooks/useDepartments';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function ParticipantEditor({
  eventId,
  participant,
  onClose,
}: {
  eventId: string;
  participant?: ParticipantSummary;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    departments = useDepartments(),
    refresh = useWorkspaceRefresh();
  async function save(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setPending(true);
    setError('');
    try {
      await api(participant ? `/participants/${participant.id}` : '/participants', {
        method: participant ? 'PUT' : 'POST',
        body: JSON.stringify({ ...data, eventId, version: participant?.version }),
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
    <Modal
      title={participant ? 'Edit participant' : 'Register a participant'}
      onClose={onClose}
      wide
    >
      <form
        className="editor-form"
        onSubmit={(e) => {
          void save(e);
        }}
      >
        <p className="notice">
          {participant
            ? 'Profile changes and active status apply to every event this person is assigned to. Attendance history is preserved.'
            : 'Leave Employee ID empty for a guest. Existing employee profiles can be assigned using “Assign existing”.'}
        </p>
        <div className="form-grid">
          <label>
            Employee ID
            <input name="employeeId" defaultValue={participant?.employeeId ?? ''} maxLength={80} />
          </label>
          <label>
            Status
            <select name="status" defaultValue={participant?.status ?? 'active'}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            First name
            <input
              name="firstName"
              defaultValue={participant?.firstName}
              required
              maxLength={100}
            />
          </label>
          <label>
            Middle name
            <input name="middleName" defaultValue={participant?.middleName} maxLength={100} />
          </label>
          <label>
            Last name
            <input name="lastName" defaultValue={participant?.lastName} required maxLength={100} />
          </label>
          <label>
            Department
            <input
              name="department"
              list="department-options"
              defaultValue={participant?.department ?? ''}
              maxLength={100}
            />
            <datalist id="department-options">
              {departments.data?.items.map((d) => (
                <option key={d.id} value={d.name} />
              ))}
            </datalist>
          </label>
          <label>
            Position (optional)
            <input name="position" defaultValue={participant?.position ?? ''} maxLength={150} />
          </label>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending}>{pending ? 'Saving…' : 'Save participant'}</Button>
        </div>
      </form>
    </Modal>
  );
}
