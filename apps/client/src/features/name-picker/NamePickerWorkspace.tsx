import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, UsersRound } from 'lucide-react';
import {
  parsePickerNames,
  namePickerListSchema,
  SPIN_DURATION_MS,
  type NamePickerAdminState,
  type NamePickerDecision,
} from '@wheel/shared';
import { api, ApiError } from '../../services/api';
import { useEvents } from '../../hooks/useEvents';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { WheelCanvas } from '../raffle/WheelCanvas';
import { pickerPresentation } from './presentation';
import { useWheelResult } from '../raffle/useWheelResult';

export function NamePickerWorkspace() {
  const events = useEvents(),
    [eventId, setEventId] = useState('');
  const event =
    events.data?.items.find((item) => item.id === eventId) ??
    events.data?.items.find((item) => item.status === 'active') ??
    events.data?.items[0];
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  if (!event)
    return <Empty title="Create an event first">Add an event to use the name picker.</Empty>;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">A LITTLE SPONTANEOUS FUN</span>
          <h1>Name Picker</h1>
          <p>Paste your own names and let the wheel choose.</p>
        </div>
        <Button asChild variant="outline">
          <a href={`/display/name-picker/${event.code}`} target="_blank" rel="noreferrer">
            <Monitor size={16} />
            Open name picker display
          </a>
        </Button>
      </div>
      <div className="event-selection">
        <label>
          Event
          <select value={event.id} onChange={(e) => setEventId(e.target.value)}>
            {events.data.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.status}
              </option>
            ))}
          </select>
        </label>
      </div>
      <NamePickerEditor
        key={event.id}
        eventId={event.id}
        active={event.status === 'active'}
        archived={event.status === 'archived'}
      />
    </>
  );
}
function NamePickerEditor({
  eventId,
  active,
  archived,
}: {
  eventId: string;
  active: boolean;
  archived: boolean;
}) {
  const client = useQueryClient(),
    state = useQuery({
      queryKey: ['name-picker', eventId],
      queryFn: async () => {
        const start = Date.now(),
          result = await api<NamePickerAdminState>(`/name-picker/${eventId}`);
        return {
          ...result,
          serverOffset: Date.parse(result.serverTime) - (start + Date.now()) / 2,
        };
      },
      refetchInterval: (query) => {
        const state = query.state.data;
        if (!state?.draw || state.draw.winner) return 1000;
        return Math.min(
          1000,
          Math.max(100, Date.parse(state.draw.revealAt) - Date.now() - state.serverOffset + 20),
        );
      },
      staleTime: 0,
    });
  const [draft, setDraft] = useState<{
      title: string;
      spinDurationMs: number;
      text: string;
      separator: 'lines' | 'spaces';
      removePicked: boolean;
      version: number;
    } | null>(null),
    [pending, setPending] = useState(false),
    [retrying, setRetrying] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [choosingRemoval, setChoosingRemoval] = useState(false),
    attempt = useRef<{ requestId: string; version: number; decision?: NamePickerDecision } | null>(
      null,
    );
  const form = draft ?? {
      title: state.data?.title ?? 'Name Picker',
      spinDurationMs: state.data?.list.spinDurationMs ?? SPIN_DURATION_MS,
      text: state.data?.list.names.join('\n') ?? '',
      separator: 'lines' as const,
      removePicked: state.data?.list.removePicked ?? true,
      version: state.data?.list.version ?? 0,
    },
    parsed = useMemo(
      () => parsePickerNames(form.text, form.separator),
      [form.text, form.separator],
    ),
    presentation = state.data ? pickerPresentation(state.data) : null,
    draw = presentation?.draw ?? null,
    wheel = useWheelResult(draw),
    spinning = !!draw && !wheel.ready,
    locked = pending || retrying || spinning || archived,
    valid = namePickerListSchema.safeParse({
      title: form.title,
      spinDurationMs: form.spinDurationMs,
      names: parsed,
      removePicked: form.removePicked,
      version: form.version,
    });
  function edit(change: Partial<typeof form>) {
    setDraft({ ...form, ...change });
    setNotice('');
  }
  async function save() {
    if (!valid.success || locked) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await api(`/name-picker/${eventId}`, { method: 'PUT', body: JSON.stringify(valid.data) });
      await client.invalidateQueries({ queryKey: ['name-picker', eventId] });
      setDraft(null);
      setNotice('Name list saved. Ready for a fresh round.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function pick(decision?: NamePickerDecision) {
    if (!state.data || pending || spinning || archived) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      attempt.current ??= {
        requestId: newRequestId(),
        version: state.data.list.version,
        ...(decision ? { decision } : {}),
      };
      await api(`/name-picker/${eventId}/pick`, {
        method: 'POST',
        body: JSON.stringify(attempt.current),
      });
      attempt.current = null;
      setRetrying(false);
      setChoosingRemoval(false);
      await client.invalidateQueries({ queryKey: ['name-picker', eventId] });
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status < 500) {
        attempt.current = null;
        setRetrying(false);
      } else setRetrying(true);
    } finally {
      setPending(false);
    }
  }
  if (state.isPending) return <Loading />;
  if (state.error) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  return (
    <>
      <div className="raffle-workspace">
        <section className="panel wheel-stage">
          <div className="wheel-stage-top">
            <span>
              {spinning
                ? 'SPINNING'
                : draw?.winner
                  ? 'THE WHEEL HAS CHOSEN'
                  : 'READY FOR A LITTLE MAGIC'}
            </span>
            <UsersRound size={18} />
          </div>
          <h2>{state.data.title}</h2>
          <WheelCanvas
            namePicker
            draw={draw}
            onSettled={wheel.onSettled}
            names={state.data.names}
            poolSize={state.data.names.length}
            serverOffset={state.data.serverOffset}
          />
          {draw?.winner && wheel.ready && (
            <div className="winner-announcement" role="status">
              <span className="section-kicker">PICKED NAME</span>
              <h3>{draw.winner.name}</h3>
            </div>
          )}
        </section>
        <aside className="raffle-controls">
          <section className="panel">
            <div className="panel-heading">
              <h2>Total Entries</h2>
            </div>
            <div className="raffle-control-content">
              <label>
                Display title
                <input
                  value={form.title}
                  maxLength={150}
                  required
                  disabled={locked}
                  onChange={(e) => edit({ title: e.target.value })}
                />
              </label>
              <p className="muted">Saved with the list and shown on the name picker display.</p>
              <label>
                Spin duration (seconds)
                <input
                  type="number"
                  min={5}
                  max={30}
                  step={1}
                  required
                  disabled={locked}
                  value={form.spinDurationMs / 1000}
                  onChange={(e) => edit({ spinDurationMs: Number(e.target.value) * 1000 })}
                />
                <small>5–30 seconds, including the final slowdown. Save the list to apply.</small>
              </label>
              <label>
                Separate names by
                <select
                  value={form.separator}
                  disabled={locked}
                  onChange={(e) => edit({ separator: e.target.value as 'lines' | 'spaces' })}
                >
                  <option value="lines">Commas or new lines (full names)</option>
                  <option value="spaces">Spaces (single-word names)</option>
                </select>
              </label>
              <label>
                Paste names
                <textarea
                  rows={9}
                  maxLength={65000}
                  placeholder={
                    form.separator === 'spaces'
                      ? 'Ana Ben Carla'
                      : 'Ana Santos, Ben Cruz\nCarla Reyes'
                  }
                  value={form.text}
                  disabled={locked}
                  onChange={(e) => edit({ text: e.target.value })}
                  aria-describedby="picker-name-help"
                />
              </label>
              <p className="muted" id="picker-name-help">
                {parsed.length} unique names · Up to 500 names, 120 characters each. Duplicates and
                empty entries are removed.
              </p>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={form.removePicked}
                  disabled={locked}
                  aria-describedby="picker-remove-help"
                  onChange={(e) => edit({ removePicked: e.target.checked })}
                />
                Ask to remove the picked name before the next roll
              </label>
              <p className="muted" id="picker-remove-help">
                Choose to keep or remove the last picked name when you roll again. Uncheck to always
                keep names. Save the list to apply this option; saving starts a new round and keeps
                pick history.
              </p>
              {form.text.trim() && !valid.success && (
                <p role="alert" className="form-error">
                  Enter a title (1–150 characters), 1–500 names (up to 120 characters each), and a
                  whole-number spin duration from 5 to 30 seconds.
                </p>
              )}
              <Button
                variant="outline"
                disabled={locked || !valid.success}
                onClick={() => void save()}
              >
                Save list &amp; reset picks
              </Button>
              {draft && (
                <>
                  <p className="notice">
                    Save your changes before picking. Saving starts a new round; previous picks stay
                    in history.
                  </p>
                  <Button variant="ghost" disabled={locked} onClick={() => setDraft(null)}>
                    Discard changes
                  </Button>
                </>
              )}
              {notice && (
                <p role="status" className="notice">
                  {notice}
                </p>
              )}
              <div className="raffle-pool-number">
                <strong>{state.data.names.length}</strong>
                <span>names available for the next pick</span>
              </div>
              <p className="muted">
                {state.data.list.spinDurationMs / 1000}-second spin · Uses only this list.
              </p>
              {!active && <p className="notice">Activate this event to start picking names.</p>}
              <Button
                className="spin-button"
                disabled={
                  pending ||
                  spinning ||
                  !active ||
                  (!retrying && (!!draft || !state.data.names.length))
                }
                onClick={() => {
                  if (!retrying && state.data.list.removePicked && state.data.draw?.winner)
                    setChoosingRemoval(true);
                  else void pick();
                }}
              >
                {pending
                  ? 'Saving…'
                  : spinning
                    ? 'Picking a name…'
                    : retrying
                      ? 'Retry saved pick'
                      : 'Pick a name'}
              </Button>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          </section>
        </aside>
      </div>
      {choosingRemoval && state.data.draw?.winner && (
        <Modal
          title="Remove the picked name before rolling?"
          onClose={() => {
            if (!pending) setChoosingRemoval(false);
          }}
        >
          <p>
            Remove <strong>{state.data.draw.winner.name}</strong> from future rolls, or keep the
            name eligible?
          </p>
          {state.data.names.length === 1 && (
            <p>This is the last name. Keep it to roll again, or save a new list.</p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <Button
              variant="outline"
              disabled={pending || retrying}
              onClick={() => setChoosingRemoval(false)}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              disabled={pending || retrying}
              onClick={() => void pick({ drawId: state.data.draw!.id, remove: false })}
            >
              Keep and roll
            </Button>
            <Button
              disabled={pending || retrying || state.data.names.length <= 1}
              onClick={() => void pick({ drawId: state.data.draw!.id, remove: true })}
            >
              Remove and roll
            </Button>
            {retrying && (
              <Button disabled={pending} onClick={() => void pick()}>
                Retry saved pick
              </Button>
            )}
          </div>
        </Modal>
      )}
      <section className="panel picker-history">
        <div className="panel-heading">
          <h2>Pick history</h2>
          <span className="muted">Last 50 picks</span>
        </div>
        {state.data.history.length ? (
          <ol>
            {state.data.history.map((pick) => (
              <li key={pick.id}>
                <strong>{pick.name}</strong>
                <time dateTime={pick.pickedAt}>
                  {new Date(pick.pickedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">Your picked names will appear here.</p>
        )}
      </section>
    </>
  );
}
