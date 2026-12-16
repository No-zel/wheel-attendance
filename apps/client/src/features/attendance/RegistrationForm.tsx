import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, X } from 'lucide-react';
import type { AttendanceResult, Department, RegistrationRosterMatch } from '@wheel/shared';
import {
  registrationInputSchema,
  registrationPhotoMaxBytes,
  registrationPhotoMaxMB,
} from '@wheel/shared';
import { api } from '../../services/api';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { NameSearch, useNameSuggestions } from '../../components/NameSearch';
import { RegistrationPhotoButtons } from './RegistrationPhotoButtons';
import {
  readRegistrationDraft,
  saveRegistrationDraft,
  type RegistrationDraft,
} from './registrationDraft';

export function RegistrationForm({
  eventCode,
  eventId,
  onSuccess,
}: {
  eventCode?: string;
  eventId?: string;
  onSuccess?: () => void | Promise<void>;
}) {
  const self = !eventId,
    listId = useId(),
    requestId = useRef(newRequestId());
  const draftCode = self ? eventCode : undefined;
  const [{ name, department, rosterId }, setDraft] = useState(() =>
      readRegistrationDraft(draftCode),
    ),
    [photo, setPhoto] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<AttendanceResult | null>(null);
  const suggestions = useNameSuggestions<RegistrationRosterMatch>(
    `/public/attendance/${encodeURIComponent(eventCode ?? '')}/roster`,
    name,
    self && !!eventCode && !rosterId && !pending && !result,
  );
  const departments = useQuery({
    queryKey: ['registration-departments', eventCode ?? eventId],
    queryFn: () =>
      api<{ items: Department[] }>(
        self ? `/public/events/${eventCode}/departments` : '/departments',
      ),
  });
  useEffect(() => {
    if (!photo) return;
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result));
    reader.readAsDataURL(photo);
    return () => {
      reader.onload = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [photo]);
  function changed() {
    requestId.current = newRequestId();
    setError('');
  }
  function updateDraft(draft: RegistrationDraft) {
    setDraft(draft);
    saveRegistrationDraft(draftCode, draft);
    changed();
  }
  function selectPhoto(file: File) {
    changed();
    if (file.size > registrationPhotoMaxBytes || !['image/jpeg', 'image/png'].includes(file.type)) {
      setError(`Choose a JPEG or PNG photo up to ${registrationPhotoMaxMB} MB.`);
      return;
    }
    setPreview('');
    setPhoto(file);
  }
  async function register(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (rosterId && !department.trim()) {
      setError('Ask the event team to add your department to the roster before registering.');
      return;
    }
    if (self && !photo) {
      setError('Take a selfie or choose a photo to register.');
      return;
    }
    const parsed = registrationInputSchema.safeParse(
      rosterId
        ? { requestId: requestId.current, rosterId }
        : { requestId: requestId.current, name, department },
    );
    if (!parsed.success) {
      setError('Enter your name and department.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const data = new FormData();
      for (const [key, value] of Object.entries(parsed.data)) data.append(key, value);
      if (photo) data.append('photo', photo);
      const response = await api<AttendanceResult>(
        self ? `/public/attendance/${eventCode}/register` : `/attendance/${eventId}/register`,
        { method: 'POST', body: data },
      );
      saveRegistrationDraft(draftCode);
      if ('name' in parsed.data) setDraft({ name: parsed.data.name, department, rosterId: null });
      setResult(response);
      await onSuccess?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (result)
    return (
      <div className="checkin-confirmation" role="status">
        <CheckCircle2 size={35} />
        <h2 id={`${listId}-confirmation`}>
          {self
            ? `Welcome ${name} to the party, Ready for the Celebration?`
            : 'Your attendance is confirmed.'}
        </h2>
      </div>
    );
  const nameField = (
    <label>
      Name
      <input
        name="name"
        autoComplete={self ? 'off' : 'name'}
        value={name}
        onChange={(e) =>
          updateDraft({
            name: e.target.value,
            department: rosterId ? '' : department,
            rosterId: null,
          })
        }
        required
        maxLength={200}
      />
    </label>
  );
  return (
    <form
      className={`registration-form ${self ? 'public-checkin-form' : 'editor-form'}`}
      onSubmit={(e) => {
        void register(e);
      }}
    >
      {self && (
        <>
          <h2>Register your attendance.</h2>
          <p>Name, department, and a photo are required.</p>
        </>
      )}
      <fieldset disabled={pending}>
        {self ? (
          <NameSearch>
            {nameField}
            {(suggestions.data?.length ?? 0) > 0 && (
              <ul className="name-suggestions" aria-label="Matching roster names">
                {suggestions.data?.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({
                          name: entry.name,
                          department: entry.department ?? '',
                          rosterId: entry.id,
                        })
                      }
                    >
                      {entry.name}
                      {entry.department && <small>{entry.department}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </NameSearch>
        ) : (
          nameField
        )}
        <label>
          Department
          <input
            name="department"
            list={rosterId ? undefined : listId}
            autoComplete="organization"
            value={department}
            onChange={(e) => updateDraft({ name, department: e.target.value, rosterId })}
            required={!rosterId}
            readOnly={!!rosterId}
            placeholder={rosterId && !department ? 'No department on roster' : undefined}
            maxLength={100}
          />
        </label>
        <datalist id={listId}>
          {departments.data?.items.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
        </datalist>
        <div className="registration-photo">
          <span className="registration-photo-label">
            Photo / Selfie {self ? '(required)' : '(optional)'}
          </span>
          {preview ? (
            <div className="registration-photo-preview">
              <img src={preview} alt="Your registration photo preview" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPhoto(null);
                  setPreview('');
                  changed();
                }}
              >
                <X size={14} />
                Remove photo
              </Button>
            </div>
          ) : (
            <p className="muted">
              {self
                ? 'Add a clear photo of yourself to complete registration.'
                : 'Add a photo if available.'}
            </p>
          )}
          <RegistrationPhotoButtons onPhoto={selectPhoto} onError={setError} />
          <small>
            JPEG or PNG, up to {registrationPhotoMaxMB} MB. Photos are visible only to the event
            team.
          </small>
        </div>
        {error && (
          <p role="alert" className={self ? 'public-error' : 'form-error'}>
            {error}
          </p>
        )}
        <Button disabled={pending}>
          {pending ? 'Saving attendance…' : self ? 'Register and check in' : 'Save attendance'}
        </Button>
      </fieldset>
    </form>
  );
}
