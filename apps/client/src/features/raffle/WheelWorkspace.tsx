import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Disc3, Maximize, Monitor, ShieldCheck, Trophy } from 'lucide-react';
import type { PrizeSummary, PoolEntry, RaffleState } from '@wheel/shared';
import { api, ApiError } from '../../services/api';
import { useEvents } from '../../hooks/useEvents';
import { useAuth } from '../../hooks/useAuth';
import { useEventConnection } from '../../hooks/useEventConnection';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { WheelCanvas } from './WheelCanvas';
import { WinnerActions } from './WinnerActions';
import { useRaffleState } from './useRaffleState';
import { useWheelResult } from './useWheelResult';
export function WheelWorkspace() {
  const events = useEvents(),
    auth = useAuth(),
    refresh = useWorkspaceRefresh();
  const [eventId, setEventId] = useState(''),
    [selecting, setSelecting] = useState(false),
    [pending, setPending] = useState(false),
    [retrying, setRetrying] = useState(false),
    [error, setError] = useState('');
  const attempt = useRef<{ requestId: string; eventId: string; prizeId: string } | null>(null),
    stage = useRef<HTMLDivElement>(null);
  const event =
      events.data?.items.find((e) => e.id === eventId) ??
      events.data?.items.find((e) => e.status === 'active') ??
      events.data?.items[0],
    connected = useEventConnection(event?.status === 'active' ? event.code : undefined),
    state = useRaffleState(event?.id);
  const prizes = useQuery({
    queryKey: ['prizes', event?.id],
    enabled: !!event,
    queryFn: () => api<{ items: PrizeSummary[] }>(`/prizes?eventId=${event!.id}`),
  });
  const prize =
    prizes.data?.items.find(
      (p) =>
        p.id ===
        (state.data?.draw && ['spinning', 'revealed'].includes(state.data.draw.status)
          ? state.data.draw.prizeId
          : state.data?.selectedPrizeId),
    ) ??
    prizes.data?.items.find((p) => p.status === 'active' && p.remaining > 0) ??
    prizes.data?.items[0];
  const pool = useQuery({
    queryKey: ['raffle-pool', event?.id, prize?.id],
    enabled: !!event && !!prize,
    queryFn: () => api<{ items: PoolEntry[] }>(`/raffle/${event!.id}/pool?prizeId=${prize!.id}`),
  });
  const draw = state.data?.draw ?? null,
    wheel = useWheelResult(draw),
    busy =
      draw?.status === 'spinning' ||
      draw?.status === 'revealed' ||
      (!!draw?.winner && !wheel.ready),
    operator = auth.user?.role === 'raffle_operator';
  const poolNames = useMemo(() => pool.data?.items.map((entry) => entry.name), [pool.data?.items]);
  async function selectPrize(prizeId: string) {
    if (!event || selecting || pending || retrying || busy) return;
    setSelecting(true);
    setError('');
    try {
      await api<RaffleState>(`/raffle/${event.id}/selection`, {
        method: 'POST',
        body: JSON.stringify({ prizeId }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSelecting(false);
    }
  }
  async function spin() {
    if (!event || !prize || pending) return;
    setPending(true);
    setError('');
    try {
      if (!attempt.current)
        attempt.current = { requestId: newRequestId(), eventId: event.id, prizeId: prize.id };
      await api<RaffleState>(`/raffle/${attempt.current.eventId}/draw`, {
        method: 'POST',
        body: JSON.stringify({
          prizeId: attempt.current.prizeId,
          requestId: attempt.current.requestId,
        }),
      });
      attempt.current = null;
      setRetrying(false);
      await refresh();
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
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  if (!event)
    return (
      <Empty title="No event yet">Create and activate an event before running a raffle.</Empty>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">A LITTLE CHRISTMAS LUCK</span>
          <h1>Wheel Picker</h1>
          <p>One fair draw. A moment everyone remembers.</p>
        </div>
        <div className="inline-actions wrap">
          <Button asChild variant="outline">
            <Link to={operator ? '/operator/winners' : '/admin/winners'}>
              <Trophy size={15} />
              Winner history
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href={`/display/${event.code}`} target="_blank" rel="noreferrer">
              <Monitor size={15} />
              Open display
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={`/display/${event.code}?setup=1`} target="_blank" rel="noreferrer">
              Set up projector
            </a>
          </Button>
        </div>
      </div>
      <div className="event-selection">
        <label>
          Event
          <select
            value={event.id}
            disabled={pending || retrying || selecting}
            onChange={(e) => {
              setEventId(e.target.value);
              setError('');
            }}
          >
            {events.data.items.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.status}
              </option>
            ))}
          </select>
        </label>
        <span className={`connection ${connected ? 'connected' : ''}`}>
          <span />
          {connected ? 'Live draw connection' : 'Polling saved draw state'}
        </span>
        {operator && (
          <Button asChild variant="outline">
            <Link to="/operator/prizes">Prize collection</Link>
          </Button>
        )}
      </div>
      {state.error && (
        <ErrorState
          error={state.error}
          retry={() => {
            void state.refetch();
          }}
        />
      )}
      {prizes.error && <ErrorState error={prizes.error} />}
      <div className="raffle-workspace">
        <section className="panel wheel-stage" ref={stage} data-theme={event.theme}>
          <div className="wheel-stage-top">
            <span>
              {draw && !wheel.ready
                ? 'SPINNING'
                : draw?.winner?.status === 'claimed'
                  ? 'PRIZE CLAIMED'
                  : draw?.status === 'revealed'
                    ? 'WINNER REVEALED'
                    : draw?.status === 'confirmed'
                      ? 'WINNER CONFIRMED'
                      : 'READY FOR A LITTLE MAGIC'}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Fullscreen wheel"
              onClick={() => {
                if (!stage.current?.requestFullscreen) {
                  setError('Fullscreen is unavailable in this browser.');
                  return;
                }
                void stage.current
                  .requestFullscreen()
                  .catch(() => setError('Fullscreen is unavailable in this browser.'));
              }}
            >
              <Maximize size={17} />
            </Button>
          </div>
          <h2>
            {(draw ? draw.imageUrl : prize?.imageUrl) && (
              <img
                className="draw-prize-thumb"
                src={(draw ? draw.imageUrl : prize?.imageUrl)!}
                alt="Current prize"
              />
            )}
            {draw?.prize.name ?? prize?.name ?? 'Choose a prize to begin'}
          </h2>
          <WheelCanvas
            draw={draw}
            onSettled={wheel.onSettled}
            serverOffset={state.data?.serverOffset}
            poolSize={pool.data?.items.length ?? 0}
            names={poolNames}
          />
          {draw?.winner && wheel.ready && (
            <div className="winner-announcement" role="status">
              <span className="section-kicker">
                {draw.status === 'redrawn' ? 'PREVIOUS RECIPIENT' : 'THE RECORDED WINNER'}
              </span>
              <h3>{draw.winner.name}</h3>
              <p>
                {draw.winner.department ?? 'Our guest'} · {draw.winner.status}
              </p>
            </div>
          )}
          {draw && !wheel.ready && (
            <p className="wheel-server-wait" role="status">
              The winner is saved. Waiting for the server’s reveal.
            </p>
          )}
        </section>
        <aside className="raffle-controls">
          <section className="panel">
            <div className="panel-heading">
              <h2>
                <Disc3 size={17} />
                Draw console
              </h2>
            </div>
            <div className="raffle-control-content">
              <label>
                Prize to draw
                <select
                  value={prize?.id ?? ''}
                  disabled={
                    busy || pending || retrying || selecting || state.isPending || !!state.error
                  }
                  onChange={(e) => {
                    void selectPrize(e.target.value);
                  }}
                >
                  <option value="" disabled>
                    Select a prize
                  </option>
                  {prizes.data?.items.map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={p.status !== 'active' || !p.remaining}
                    >
                      {p.drawOrder}. {p.name} · {p.remaining} left
                      {p.status === 'inactive' ? ' · inactive' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {selecting && (
                <p className="muted" role="status">
                  Updating the current prize…
                </p>
              )}
              <div className="raffle-pool-number">
                <strong>{pool.data?.items.length ?? '…'}</strong>
                <span>eligible participants</span>
              </div>
              <dl className="raffle-rules">
                <dt>Attendance</dt>
                <dd>{event.presentOnly ? 'Present only' : 'All registered'}</dd>
                <dt>Past winners</dt>
                <dd>
                  {prize?.allowPreviousWinners || !event.excludePreviousWinners
                    ? 'Eligible'
                    : 'Excluded'}
                </dd>
                <dt>Duration</dt>
                <dd>{event.spinDurationMs / 1000} seconds</dd>
                <dt>Confirmation</dt>
                <dd>{event.requireConfirmation ? 'Required' : 'Automatic after reveal'}</dd>
                <dt>Prize stock</dt>
                <dd>
                  {prize?.remaining ?? 0} of {prize?.quantity ?? 0} available
                </dd>
              </dl>
              {pool.error && (
                <p className="form-error" role="alert">
                  {pool.error.message}
                </p>
              )}
              {event.status !== 'active' && (
                <p className="notice">Activate this event to enable drawing.</p>
              )}
              <Button
                className="spin-button"
                disabled={
                  pending ||
                  selecting ||
                  busy ||
                  event.status !== 'active' ||
                  !prize ||
                  prize.status !== 'active' ||
                  !prize.remaining ||
                  !pool.data?.items.length ||
                  state.isPending ||
                  !!state.error
                }
                onClick={() => {
                  void spin();
                }}
              >
                {pending
                  ? 'Saving draw…'
                  : busy
                    ? 'Resolve current draw first'
                    : retrying
                      ? 'Retry saved draw request'
                      : 'Start the draw'}
              </Button>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              {draw && wheel.ready && (
                <WinnerActions draw={draw} readOnly={event.status !== 'active'} />
              )}
            </div>
          </section>
          <section className="panel raffle-fairness">
            <ShieldCheck size={19} />
            <div>
              <strong>Selected once. Saved before the spin.</strong>
              <p>
                The server selects uniformly from a frozen participant snapshot. Names remain fixed
                during the spin; the wheel settles on the recorded winner after reveal.
              </p>
            </div>
          </section>
          {pool.data && (
            <details className="panel pool-preview">
              <summary>Eligible pool · {pool.data.items.length} participants</summary>
              <ul>
                {pool.data.items.slice(0, 12).map((p) => (
                  <li key={p.participantId}>
                    {p.name}
                    <span>{p.department ?? 'Guest'}</span>
                  </li>
                ))}
              </ul>
              {pool.data.items.length > 12 && (
                <p>and {pool.data.items.length - 12} more eligible participants</p>
              )}
            </details>
          )}
        </aside>
      </div>
    </>
  );
}
