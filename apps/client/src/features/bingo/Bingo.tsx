import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Grid3X3, Maximize, Monitor, Trophy, X } from 'lucide-react';
import {
  bingoBall,
  bingoPatterns,
  type BingoCommand,
  type BingoPattern,
  type BingoState,
} from '@wheel/shared';
import { api, ApiError } from '../../services/api';
import { useEvents } from '../../hooks/useEvents';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { Empty, ErrorState, Loading } from '../../components/Feedback';
import './bingo.css';

function Pattern({ pattern, edit }: { pattern: BingoPattern; edit?: (cell: number) => void }) {
  return (
    <div className="bingo-pattern" aria-label={`${pattern.name} pattern`}>
      {Array.from({ length: 25 }, (_, i) =>
        edit ? (
          <button
            key={i}
            type="button"
            aria-label={`Row ${Math.floor(i / 5) + 1}, column ${(i % 5) + 1}`}
            aria-pressed={pattern.cells.includes(i)}
            className={pattern.cells.includes(i) ? 'marked' : ''}
            onClick={() => edit(i)}
          >
            {i === 12 ? '★' : ''}
          </button>
        ) : (
          <span key={i} className={pattern.cells.includes(i) ? 'marked' : ''}>
            {i === 12 ? '★' : ''}
          </span>
        ),
      )}
    </div>
  );
}
function BingoBoard({
  state,
  onCall,
  locked,
}: {
  state: BingoState;
  onCall?: (number: number) => void;
  locked?: boolean;
}) {
  const latest = state.calls.at(-1),
    called = new Set(state.calls.map((call) => call.number));
  return (
    <div className="bingo-board" aria-label="Called number board">
      {'BINGO'.split('').map((letter, row) => (
        <div className="bingo-number-row" key={letter}>
          <strong className={`bingo-letter bingo-letter-${row}`}>{letter}</strong>
          {Array.from({ length: 15 }, (_, i) => row * 15 + i + 1).map((number) =>
            onCall ? (
              <button
                type="button"
                key={number}
                aria-label={`Call ${bingoBall(number)}${called.has(number) ? ', called' : ''}`}
                disabled={locked || !state.round || called.has(number)}
                className={`${called.has(number) ? 'called' : ''} ${latest?.number === number ? 'latest' : ''}`}
                onClick={() => onCall(number)}
              >
                {number}
              </button>
            ) : (
              <span
                key={number}
                aria-label={`${bingoBall(number)}${called.has(number) ? ', called' : ', uncalled'}`}
                className={`${called.has(number) ? 'called' : ''} ${latest?.number === number ? 'latest' : ''}`}
              >
                {number}
              </span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
function BingoCongratulations({
  state,
  winners,
  onDismiss,
}: {
  state: BingoState;
  winners: BingoState['winners'];
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="bingo-congratulations-modal"
      data-count={Math.min(winners.length, 4)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
    >
      <section className="bingo-congratulations">
        <Button
          className="bingo-congratulations-close"
          variant="ghost"
          size="icon"
          aria-label="Close congratulations"
          onClick={onDismiss}
        >
          <X size={20} />
        </Button>
        <div className="bingo-congratulations-heading">
          <Trophy aria-hidden="true" />
          <h2 id={titleId}>Congratulations!</h2>
          <p>
            Round {state.round!.number} · {state.round!.pattern.name} · {winners.length}{' '}
            {winners.length === 1 ? 'winner' : 'winners'}
          </p>
        </div>
        <ul
          className="bingo-celebration-people"
          data-count={Math.min(winners.length, 4)}
          aria-live="polite"
        >
          {winners.map((winner) => (
            <li key={winner.id}>
              <strong>{winner.name}</strong>
              <span>{winner.cardLabel}</span>
            </li>
          ))}
        </ul>
      </section>
    </dialog>
  );
}
function BingoStage({
  state,
  onCall,
  locked,
}: {
  state: BingoState;
  onCall?: (number: number) => void;
  locked?: boolean;
}) {
  const recent = state.calls.slice(-6).reverse(),
    latest = recent[0],
    roundWinners = state.winners
      .filter((winner) => winner.roundNumber === state.round?.number)
      .reverse(),
    celebrating = !!latest && roundWinners.some((winner) => winner.lastBall === latest.number),
    announcementKey = `${state.round?.id}:${latest?.number}:${roundWinners.map((winner) => winner.id).join(',')}`;
  const [dismissed, setDismissed] = useState<string | null>(null);
  return (
    <>
      <div className="bingo-live-grid">
        <section className="bingo-latest">
          <span className="bingo-eyebrow">LATEST CALL</span>
          <div className="bingo-ball" aria-live="polite" aria-atomic="true">
            <span>{latest ? bingoBall(latest.number).split('-')[0] : '•'}</span>
            <strong>{latest?.number ?? '—'}</strong>
          </div>
          <p>{state.calls.length} / 75 numbers called</p>
        </section>
        <section className="bingo-active-pattern">
          <h2>{state.round?.pattern.name ?? 'Waiting for a round'}</h2>
          <Pattern pattern={state.round?.pattern ?? { name: 'Waiting', cells: [] }} />
        </section>
      </div>
      <section className="bingo-recent" aria-label="Recent calls">
        <span className="bingo-eyebrow">RECENT CALLS</span>
        <div>
          {recent.map((call) => (
            <span key={call.number}>{bingoBall(call.number)}</span>
          ))}
        </div>
      </section>
      {celebrating && dismissed !== announcementKey && (
        <BingoCongratulations
          state={state}
          winners={roundWinners}
          onDismiss={() => setDismissed(announcementKey)}
        />
      )}
      <BingoBoard state={state} onCall={onCall} locked={locked} />
      <section className="bingo-winners">
        <div className="bingo-section-title">
          <Trophy size={20} />
          <h2>Past winners</h2>
        </div>
        {state.winners.length ? (
          <ol>
            {state.winners.map((winner) => (
              <li key={winner.id}>
                <div>
                  <strong>{winner.name}</strong>
                  <span>
                    {winner.cardLabel} · Round {winner.roundNumber} · {winner.pattern}
                  </span>
                </div>
                <div>
                  <b>{bingoBall(winner.lastBall)}</b>
                  <time dateTime={winner.calledAt}>
                    {new Date(winner.calledAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}
                  </time>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p>Verified winners will appear here.</p>
        )}
      </section>
    </>
  );
}
function useBingo(path: string, key: string) {
  return useQuery({
    queryKey: ['bingo', key],
    queryFn: () => api<BingoState>(path),
    refetchInterval: 1000,
    staleTime: 0,
    refetchOnReconnect: 'always',
    retry: 1,
  });
}
export function BingoWorkspace() {
  const events = useEvents(),
    [selected, setSelected] = useState('');
  const event =
    events.data?.items.find((item) => item.id === selected) ??
    events.data?.items.find((item) => item.status === 'active') ??
    events.data?.items[0];
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  if (!event) return <Empty title="Create an event first">Add an event to host Bingo.</Empty>;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">LET THE GOOD TIMES ROLL</span>
          <h1>Bingo</h1>
          <p>Call the numbers. Match the pattern. Celebrate the winners.</p>
        </div>
        <Button asChild variant="outline">
          <a href={`/display/bingo/${event.code}`} target="_blank" rel="noreferrer">
            <Monitor size={16} />
            Open Bingo display
          </a>
        </Button>
      </div>
      <div className="event-selection">
        <label>
          Event
          <select value={event.id} onChange={(e) => setSelected(e.target.value)}>
            {events.data.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.status}
              </option>
            ))}
          </select>
        </label>
      </div>
      <BingoAdmin key={event.id} eventId={event.id} active={event.status === 'active'} />
    </>
  );
}
function BingoAdmin({ eventId, active }: { eventId: string; active: boolean }) {
  const state = useBingo(`/bingo/${eventId}`, eventId),
    client = useQueryClient();
  const [pattern, setPattern] = useState<BingoPattern>(bingoPatterns[0]!);
  const [name, setName] = useState(''),
    [amountOrPrize, setAmountOrPrize] = useState('');
  const [verified, setVerified] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(''),
    [retrying, setRetrying] = useState(false);
  const attempt = useRef<BingoCommand | null>(null);
  async function send(command: BingoCommand) {
    if (busy) return;
    attempt.current = command;
    setBusy(true);
    setError('');
    try {
      const result = await api<BingoState>(`/bingo/${eventId}`, {
        method: 'POST',
        body: JSON.stringify(command),
      });
      await client.cancelQueries({ queryKey: ['bingo', eventId] });
      client.setQueryData(['bingo', eventId], result);
      attempt.current = null;
      setRetrying(false);
      if (command.type === 'winner') {
        setName('');
        setAmountOrPrize('');
        setVerified(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save Bingo.');
      if (e instanceof ApiError && e.status < 500) {
        attempt.current = null;
        setRetrying(false);
        void state.refetch();
      } else setRetrying(true);
    } finally {
      setBusy(false);
    }
  }
  if (state.isPending) return <Loading />;
  if (!state.data) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  const data = state.data,
    locked = busy || retrying || !active || state.isError;
  const latest = data.calls.at(-1),
    winnerOnLatest = data.winners.some(
      (winner) => winner.roundNumber === data.round?.number && winner.lastBall === latest?.number,
    );
  const base = () => ({ requestId: newRequestId(), version: data.version });
  return (
    <div className="bingo-admin-grid">
      <div className="bingo-surface">
        <div className="bingo-stage-heading">
          <span className="bingo-eyebrow">75-BALL BINGO</span>
          <span>{data.round ? `ROUND ${data.round.number}` : 'READY WHEN YOU ARE'}</span>
        </div>
        <BingoStage
          state={data}
          locked={locked}
          onCall={(number) => void send({ ...base(), type: 'call', number })}
        />
      </div>
      <aside className="bingo-controls">
        <section className="panel">
          <h2>Draw controls</h2>
          <p>Draws appear on the projector automatically.</p>
          <p>
            Drawing in person? Click a number on the board to record it. Called numbers stay marked.
          </p>
          {!active && <p className="notice">Activate this event to run Bingo.</p>}
          {state.isError && (
            <p role="alert">Connection lost. Showing the last saved state. Reconnecting…</p>
          )}
          <Button
            className="bingo-draw-button"
            disabled={locked || !data.round || data.calls.length === 75}
            onClick={() => void send({ ...base(), type: 'call' })}
          >
            {busy ? 'Saving…' : 'Draw next number'}
          </Button>
          {data.calls.length === 75 && (
            <p>All numbers have been called. Start a new round to play again.</p>
          )}
          <Button
            variant="outline"
            disabled={locked || !latest || winnerOnLatest}
            onClick={() => void send({ ...base(), type: 'undo' })}
          >
            Undo last call{latest ? ` (${bingoBall(latest.number)})` : ''}
          </Button>
          <p>
            Undo returns the last number to the pool and updates the display. Calls with recorded
            winners cannot be undone.
          </p>
          {retrying && (
            <Button disabled={busy} onClick={() => attempt.current && void send(attempt.current)}>
              Retry saved action
            </Button>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </section>
        <section className="panel">
          <h2>Start a new round</h2>
          <p>Choose a pattern. Starting clears the board and keeps past winners.</p>
          <label>
            Pattern
            <select
              disabled={locked}
              value={bingoPatterns.some((p) => p === pattern) ? pattern.name : 'Custom'}
              onChange={(e) =>
                setPattern(
                  bingoPatterns.find((p) => p.name === e.target.value) ?? {
                    name: 'Custom',
                    cells: [12],
                  },
                )
              }
            >
              {bingoPatterns.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
              <option>Custom</option>
            </select>
          </label>
          <label>
            Pattern name
            <input
              value={pattern.name}
              maxLength={80}
              disabled={locked}
              onChange={(e) => setPattern({ ...pattern, name: e.target.value })}
            />
          </label>
          <div className={locked ? 'bingo-pattern-disabled' : ''}>
            <Pattern
              pattern={pattern}
              edit={
                locked
                  ? undefined
                  : (cell) =>
                      setPattern({
                        name: 'Custom',
                        cells: pattern.cells.includes(cell)
                          ? pattern.cells.filter((n) => n !== cell)
                          : [...pattern.cells, cell],
                      })
              }
            />
          </div>
          <p>Tap squares to design a custom pattern. The center is free.</p>
          <Button
            variant="outline"
            disabled={
              locked ||
              !pattern.name.trim() ||
              !pattern.cells.length ||
              pattern.cells.every((n) => n === 12)
            }
            onClick={() => void send({ ...base(), type: 'round', pattern })}
          >
            Start {data.round ? 'new' : 'first'} round
          </Button>
        </section>
        <section className="panel">
          <h2>Record a winner</h2>
          <p>
            Check the physical card against the called numbers and pattern first. The name and
            amount or prize appear publicly.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!locked && verified && data.calls.length)
                void send({ ...base(), type: 'winner', name, cardLabel: amountOrPrize });
            }}
          >
            <label>
              Winner display name
              <input
                required
                maxLength={120}
                value={name}
                disabled={locked}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Amount or Prize
              <input
                required
                maxLength={80}
                value={amountOrPrize}
                disabled={locked}
                onChange={(e) => setAmountOrPrize(e.target.value)}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={verified}
                disabled={locked}
                onChange={(e) => setVerified(e.target.checked)}
              />
              I verified this card and pattern
            </label>
            <Button
              disabled={
                locked || !verified || !name.trim() || !amountOrPrize.trim() || !data.calls.length
              }
            >
              Record winner
            </Button>
          </form>
        </section>
      </aside>
    </div>
  );
}
export function BingoProjector() {
  const { eventCode = '' } = useParams();
  const state = useBingo(
    `/public/events/${encodeURIComponent(eventCode)}/bingo`,
    `public:${eventCode}`,
  );
  const [error, setError] = useState('');
  if (state.isPending) return <Loading />;
  if (!state.data) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  return (
    <main className="bingo-projector">
      <header>
        <div className="bingo-projector-brand">
          <Grid3X3 />
          <div>
            <h1>Bingo night</h1>
          </div>
        </div>
        <div className="bingo-projector-status">
          <span>
            {state.data.round ? `ROUND ${state.data.round.number}` : 'WAITING FOR THE HOST'}
          </span>
          <Button
            variant="outline"
            aria-label="Toggle fullscreen"
            onClick={() => {
              const action = document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen();
              void action.catch(() => setError('Fullscreen is unavailable in this browser.'));
            }}
          >
            <Maximize size={18} />
          </Button>
        </div>
      </header>
      {state.isError && (
        <p className="bingo-connection" role="status">
          Connection interrupted. Showing the last saved state. Reconnecting…
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="bingo-projector-content">
        <BingoStage state={state.data} />
      </div>
    </main>
  );
}
