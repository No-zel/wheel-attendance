import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Maximize, Monitor, Timer, TreePine, Sparkles, Snowflake, Star } from 'lucide-react';
import {
  answerLetters,
  questionSchema,
  questionPresetLimit,
  type GameQuestion,
  type QuestionGameCommand,
  type QuestionGameState,
  type QuestionGameAdminState,
  type QuestionPresetCommand,
  type QuestionPreset,
} from '@wheel/shared';
import { api } from '../../services/api';
import { useEvents } from '../../hooks/useEvents';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { Empty, ErrorState, Loading } from '../../components/Feedback';
import { AnswerReveal, useAnswerReveal } from './AnswerReveal';
import { QuestionCsvImport } from './QuestionCsvImport';
import './question-game.css';

function useGame<T extends QuestionGameState>(path: string) {
  return useQuery({
    queryKey: ['question-game', path],
    queryFn: async ({ signal }) => ({
      ...(await api<T>(path, { signal })),
      receivedAt: performance.now(),
    }),
    refetchInterval: 500,
    staleTime: 0,
    refetchOnReconnect: 'always',
    retry: 1,
  });
}
function HollyAccent() {
  return (
    <svg className="question-holly" viewBox="0 0 64 44" fill="none" aria-hidden="true">
      <path
        d="M31 29C12 32 9 23 3 12l11 1 1-9 8 8 7-3c-1 9 8 12 1 20Z"
        fill="#42765b"
        stroke="#96b185"
        strokeWidth="1.5"
      />
      <path
        d="M33 29c-2-17 8-21 21-25l-1 10 9 3-10 6 2 8c-9-3-14 5-21-2Z"
        fill="#35664a"
        stroke="#96b185"
        strokeWidth="1.5"
      />
      <path d="m13 16 18 13M50 15 33 29" stroke="#bbcf9c" strokeWidth="1.5" />
      <circle cx="29" cy="30" r="5" fill="#d75658" />
      <circle cx="38" cy="29" r="5" fill="#b52e40" />
      <circle cx="34" cy="37" r="5" fill="#c73f4c" />
      <circle cx="27.5" cy="28.5" r="1.2" fill="#ffe5cb" />
      <circle cx="36.5" cy="27.5" r="1.2" fill="#ffe5cb" />
    </svg>
  );
}
function ChristmasQuestionEntrance() {
  const [finished, setFinished] = useState(false);
  if (finished) return null;
  return (
    <div
      className="question-christmas-entrance"
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setFinished(true);
      }}
    >
      <div className="question-christmas-ribbon">
        <span />
        <span />
      </div>
      <Star className="question-christmas-star" />
      <div className="question-christmas-holly left">
        <HollyAccent />
      </div>
      <div className="question-christmas-holly right">
        <HollyAccent />
      </div>
      {Array.from({ length: 16 }, (_, index) => (
        <Snowflake
          key={index}
          className="question-christmas-snow"
          style={
            {
              left: `${4 + index * 6}%`,
              width: `${12 + (index % 4) * 4}px`,
              height: `${12 + (index % 4) * 4}px`,
              animationDelay: `${(index % 5) * 60}ms`,
              '--snow-drift': `${index % 2 === 0 ? -24 - index * 2 : 24 + index * 2}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
function GameStage({
  state,
  projector = false,
}: {
  state: QuestionGameState & { receivedAt: number };
  projector?: boolean;
}) {
  const { announcement, questionEntrance, dismiss } = useAnswerReveal(state);
  const visibleAnswers = announcement
    ? state.answers?.slice(0, answerLetters.indexOf(announcement.letter))
    : state.answers;
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (state.phase !== 'countdown') return;
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, [state.phase]);
  const remaining = state.revealAt
    ? Math.max(
        0,
        Math.ceil(
          (Date.parse(state.revealAt) -
            Date.parse(state.serverTime) -
            Math.max(0, now - state.receivedAt)) /
            1000,
        ),
      )
    : 0;
  return (
    <section className="question-stage" data-phase={state.phase} aria-label="Question game display">
      <div className="question-stage-meta">
        <span>A / B / C / D</span>
        <span>
          {state.phase === 'idle'
            ? 'READY WHEN YOU ARE'
            : state.phase === 'revealed'
              ? 'THE ANSWER IS IN'
              : 'MAKE YOUR CHOICE'}
        </span>
      </div>
      <div
        key={questionEntrance ?? 'resting'}
        className={`question-stage-title${questionEntrance !== null ? ' is-entering' : ''}`}
      >
        {questionEntrance !== null && <ChristmasQuestionEntrance />}
        {(!projector || state.phase !== 'idle') && (
          <span className="question-eyebrow">
            {state.phase === 'idle' ? 'QUESTION GAME' : 'THE QUESTION'}
          </span>
        )}
        <h1>{state.question ?? 'Think fast. Choose your side.'}</h1>
        {state.phase === 'idle' && <p>Four choices. One answer. Wait for your host to begin.</p>}
        {state.phase === 'question' && !!visibleAnswers?.length && (
          <p>The host is revealing the choices one at a time.</p>
        )}
      </div>
      {!!visibleAnswers?.length && (
        <div className="question-answers">
          {visibleAnswers.map((answer, i) => {
            const letter = answerLetters[i]!;
            const correct = state.correctAnswer === letter;
            return (
              <div
                key={letter}
                className={`question-answer answer-${letter} ${correct ? 'is-correct' : ''} ${state.phase === 'revealed' && !correct ? 'is-other' : ''}`}
              >
                <b className="question-letter">
                  <span>{letter}</span>
                </b>
                <span>{answer}</span>
                <HollyAccent />
              </div>
            );
          })}
        </div>
      )}
      <div className="question-stage-footer" role="status">
        {state.phase === 'choices' && !announcement && (
          <p>Line up at A, B, C or D. Lock in your choice!</p>
        )}
        {state.phase === 'countdown' && (
          <div className="question-countdown">
            <Timer aria-hidden="true" />
            <strong>{remaining || '…'}</strong>
            <span>
              {remaining
                ? 'To locked in your answer'
                : 'Waiting for the host connection to confirm the answer…'}
            </span>
          </div>
        )}
        {state.phase === 'revealed' && (
          <p className="question-result">
            The correct answer is <b>{state.correctAnswer}</b>
          </p>
        )}
      </div>
      {announcement && (
        <AnswerReveal key={announcement.id} announcement={announcement} dismiss={dismiss} />
      )}
    </section>
  );
}
export function QuestionGameWorkspace() {
  const events = useEvents(),
    [selected, setSelected] = useState('');
  const event =
    events.data?.items.find((e) => e.id === selected) ??
    events.data?.items.find((e) => e.status === 'active') ??
    events.data?.items[0];
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  if (!event)
    return <Empty title="Create an event first">Add an event to host the question game.</Empty>;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">PICK A SIDE</span>
          <h1>Question Game</h1>
          <p>Show the question. Let everyone line up. Reveal the answer.</p>
        </div>
        <Button asChild variant="outline">
          <a
            href={`/display/question-game/${encodeURIComponent(event.code)}`}
            target="_blank"
            rel="noreferrer"
          >
            <Monitor size={16} />
            Open game display
          </a>
        </Button>
      </div>
      <div className="event-selection">
        <label>
          Event
          <select value={event.id} onChange={(e) => setSelected(e.target.value)}>
            {events.data.items.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.status}
              </option>
            ))}
          </select>
        </label>
      </div>
      <GameAdmin
        key={event.id}
        eventId={event.id}
        active={event.status === 'active'}
        editable={event.status !== 'archived'}
      />
    </>
  );
}
function GameAdmin({
  eventId,
  active,
  editable,
}: {
  eventId: string;
  active: boolean;
  editable: boolean;
}) {
  const path = `/question-game/${eventId}`,
    state = useGame<QuestionGameAdminState>(path);
  if (state.isPending) return <Loading />;
  if (!state.data) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  return (
    <GameControls
      path={path}
      active={active}
      editable={editable}
      data={state.data}
      disconnected={state.isError}
    />
  );
}
type GameData = QuestionGameAdminState & { receivedAt: number };
type Action = QuestionGameCommand extends infer C
  ? C extends QuestionGameCommand
    ? Omit<C, 'requestId' | 'version'>
    : never
  : never;
const blank: GameQuestion = { question: '', answers: ['', '', '', ''], correctAnswer: 'A' };
function GameControls({
  path,
  active,
  editable,
  data,
  disconnected,
}: {
  path: string;
  active: boolean;
  editable: boolean;
  data: GameData;
  disconnected: boolean;
}) {
  const client = useQueryClient(),
    [content, setContent] = useState<GameQuestion>(data.content ?? blank),
    [seconds, setSeconds] = useState(10),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const sending = useRef(false);
  const [editingPreset, setEditingPreset] = useState<{ id: string; version: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [importing, setImporting] = useState(false);
  const questionId = useId();
  const correctAnswerId = useId();
  const locked = pending || !active || disconnected;
  const presetLocked = pending || !editable || disconnected;
  function loadPreset(preset: QuestionPreset) {
    setContent(preset.content);
    setEditingPreset({ id: preset.id, version: data.presets.version });
    setError('');
    setNotice('');
  }
  async function savePreset(
    action:
      | Omit<Extract<QuestionPresetCommand, { type: 'save' }>, 'version' | 'requestId'>
      | Omit<Extract<QuestionPresetCommand, { type: 'remove' }>, 'version' | 'requestId'>,
  ) {
    if (sending.current || presetLocked) return;
    sending.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await client.cancelQueries({ queryKey: ['question-game', path] });
      const saved = await api<QuestionGameAdminState>(`${path}/presets`, {
        method: 'POST',
        body: JSON.stringify({
          ...action,
          version:
            action.type === 'save' && editingPreset?.id === action.id
              ? editingPreset.version
              : data.presets.version,
          requestId: newRequestId(),
        }),
      });
      client.setQueryData(['question-game', path], { ...saved, receivedAt: performance.now() });
      if (action.type === 'save')
        setEditingPreset({ id: action.id, version: saved.presets.version });
      else if (editingPreset?.id === action.id) setEditingPreset(null);
      setNotice(action.type === 'save' ? 'Question preset saved.' : 'Question preset removed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save the question preset.');
    } finally {
      sending.current = false;
      setPending(false);
      void client.invalidateQueries({ queryKey: ['question-game', path] });
    }
  }
  async function send(action: Action) {
    if (sending.current || locked) return;
    sending.current = true;
    setPending(true);
    setError('');
    try {
      await client.cancelQueries({ queryKey: ['question-game', path] });
      const saved = await api<QuestionGameAdminState>(path, {
        method: 'POST',
        body: JSON.stringify({ ...action, version: data.version, requestId: newRequestId() }),
      });
      client.setQueryData(['question-game', path], { ...saved, receivedAt: performance.now() });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update the game.');
    } finally {
      sending.current = false;
      setPending(false);
      void client.invalidateQueries({ queryKey: ['question-game', path] });
    }
  }
  return (
    <>
      {!active && <p role="status">Activate this event to control the question game.</p>}
      {disconnected && (
        <p role="status">Connection interrupted. Showing the last saved state. Reconnecting…</p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="question-admin-grid">
        <div className="question-admin-main">
          <GameStage state={data} />
          <section className="panel question-host-controls">
            <h2>Host controls</h2>
            <p>
              Show the question, then reveal all choices together or one at a time. Once all four
              are visible, start the countdown or show the answer now.
            </p>
            <div className="question-control-row">
              <Button
                variant="outline"
                disabled={locked || data.phase !== 'question'}
                onClick={() => void send({ type: 'next-choice' })}
              >
                {data.phase === 'question'
                  ? `Reveal next answer (${answerLetters[data.answers?.length ?? 0]})`
                  : 'Reveal next answer'}
              </Button>
              <Button
                disabled={locked || data.phase !== 'question'}
                onClick={() => void send({ type: 'choices' })}
              >
                Reveal A–D choices
              </Button>
              <label>
                Countdown (seconds)
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  value={seconds}
                  disabled={locked || data.phase === 'countdown'}
                  onChange={(e) => setSeconds(Number(e.target.value))}
                />
              </label>
              <Button
                variant="outline"
                disabled={
                  locked ||
                  data.phase !== 'choices' ||
                  !Number.isInteger(seconds) ||
                  seconds < 1 ||
                  seconds > 120
                }
                onClick={() => void send({ type: 'countdown', seconds })}
              >
                <Timer size={16} />
                Start countdown
              </Button>
            </div>
            <div className="question-control-row">
              <Button
                disabled={locked || !['choices', 'countdown'].includes(data.phase)}
                onClick={() => void send({ type: 'reveal' })}
              >
                Show answer now
              </Button>
              <Button
                variant="outline"
                disabled={locked || data.phase === 'idle'}
                onClick={() => void send({ type: 'clear' })}
              >
                Clear display
              </Button>
            </div>
            {data.content && (
              <p className="question-private-answer">
                Host only · Correct answer: <strong>{data.content.correctAnswer}</strong>
              </p>
            )}
          </section>
          <section className="panel question-presets" aria-label="Question presets">
            <div className="question-presets-heading">
              <div>
                <h2>Question presets</h2>
                <p>
                  Prepare up to {questionPresetLimit} questions for this event. Load a preset to
                  edit it or show it when you are ready.
                </p>
              </div>
              <span>{data.presets.items.length} saved</span>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={presetLocked || data.presets.items.length >= questionPresetLimit}
              onClick={() => setImporting(true)}
            >
              Import CSV
            </Button>
            {importing && (
              <QuestionCsvImport
                path={path}
                version={data.presets.version}
                savedCount={data.presets.items.length}
                onClose={() => setImporting(false)}
                onImport={(saved, count) => {
                  void client.cancelQueries({ queryKey: ['question-game', path] });
                  client.setQueryData(['question-game', path], {
                    ...saved,
                    receivedAt: performance.now(),
                  });
                  setError('');
                  setNotice(`Imported ${count} ${count === 1 ? 'question' : 'questions'}.`);
                  setImporting(false);
                }}
              />
            )}
            {data.presets.items.length ? (
              <ol className="question-preset-list">
                {data.presets.items.map((preset, index) => (
                  <li key={preset.id} className="question-preset-card">
                    <span className="question-preset-number">
                      {String(index + 1).padStart(2, '0')}
                      {editingPreset?.id === preset.id && ' · Editing'}
                    </span>
                    <h3>{preset.content.question}</h3>
                    <p>
                      Correct answer: {preset.content.correctAnswer} ·{' '}
                      {preset.content.answers[answerLetters.indexOf(preset.content.correctAnswer)]}
                    </p>
                    <div>
                      <Button
                        variant="outline"
                        disabled={pending}
                        onClick={() => loadPreset(preset)}
                      >
                        Load question
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={presetLocked}
                        onClick={() => void savePreset({ type: 'remove', id: preset.id })}
                      >
                        Remove preset
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="question-presets-empty">
                No presets yet. Enter a question and its four choices, then press Add to presets.
                Repeat to build your question list.
              </div>
            )}
          </section>
        </div>
        <aside className="panel question-editor">
          <h2>Prepare a question</h2>
          <p>
            {editingPreset
              ? 'Editing a saved preset. Save your changes, or show this question when ready.'
              : 'Write a question and save it to your presets. Press Show question when you want it on the projector.'}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setContent(blank);
              setEditingPreset(null);
              setNotice('');
              setError('');
            }}
          >
            New question
          </Button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (questionSchema.safeParse(content).success)
                void send({ type: 'question', content });
            }}
          >
            <div className="question-field">
              <label htmlFor={questionId}>Question</label>
              <textarea
                id={questionId}
                required
                maxLength={500}
                rows={4}
                value={content.question}
                disabled={pending}
                onChange={(e) => setContent({ ...content, question: e.target.value })}
              />
            </div>
            {answerLetters.map((letter, i) => (
              <label key={letter}>
                Answer {letter}
                <input
                  required
                  maxLength={180}
                  value={content.answers[i]}
                  disabled={pending}
                  onChange={(e) => {
                    const answers = [...content.answers] as GameQuestion['answers'];
                    answers[i] = e.target.value;
                    setContent({ ...content, answers });
                  }}
                />
              </label>
            ))}
            <div className="question-field">
              <label htmlFor={correctAnswerId}>Correct answer</label>
              <select
                id={correctAnswerId}
                value={content.correctAnswer}
                disabled={pending}
                onChange={(e) =>
                  setContent({
                    ...content,
                    correctAnswer: e.target.value as GameQuestion['correctAnswer'],
                  })
                }
              >
                {answerLetters.map((letter) => (
                  <option key={letter}>{letter}</option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={
                presetLocked ||
                !questionSchema.safeParse(content).success ||
                (!editingPreset && data.presets.items.length >= questionPresetLimit)
              }
              onClick={() =>
                void savePreset({ type: 'save', id: editingPreset?.id ?? newRequestId(), content })
              }
            >
              {editingPreset ? 'Save preset changes' : 'Add to presets'}
            </Button>
            <Button
              disabled={
                locked || data.phase === 'countdown' || !questionSchema.safeParse(content).success
              }
            >
              Show question
            </Button>
          </form>
          {data.history.length > 0 && (
            <div className="question-history">
              <h3>Recent questions</h3>
              <p>
                Load one to prepare it again. The display changes only when you press Show question.
              </p>
              {data.history.map((round) => (
                <button
                  type="button"
                  key={round.id}
                  disabled={pending}
                  onClick={() => {
                    setContent(round.content);
                    setEditingPreset(null);
                    setNotice('');
                  }}
                >
                  {round.content.question}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
function ProjectorBoard({ state }: { state: QuestionGameState & { receivedAt: number } }) {
  const frame = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = frame.current;
    const content = board.current;
    if (!viewport || !content) return;
    const fit = () => {
      const scale = Math.min(1, viewport.clientHeight / Math.max(1, content.offsetHeight));
      content.style.setProperty('--question-board-scale', String(scale));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(viewport);
    observer.observe(content);
    fit();
    return () => observer.disconnect();
  }, []);
  return (
    <div className="question-projector-frame" ref={frame}>
      <div className="question-projector-board" ref={board}>
        <GameStage state={state} projector />
      </div>
    </div>
  );
}

export function QuestionGameProjector() {
  const { eventCode = '' } = useParams(),
    state = useGame<QuestionGameState>(
      `/public/events/${encodeURIComponent(eventCode)}/question-game`,
    ),
    [error, setError] = useState('');
  if (state.isPending) return <Loading />;
  if (!state.data) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  return (
    <main className="question-projector">
      <header>
        <div className="question-projector-brand">
          <span className="question-game-logo" aria-hidden="true">
            <TreePine />
            <Sparkles className="question-logo-sparkle" />
          </span>
          <span>QUESTION GAME</span>
        </div>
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
      </header>
      {state.isError && (
        <p className="question-connection" role="status">
          Connection interrupted. Showing the last verified state. Reconnecting…
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <ProjectorBoard state={state.data} />
    </main>
  );
}
