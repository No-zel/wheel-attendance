import { useEffect, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  ClipboardCheck,
  Maximize,
  Monitor,
  QrCode,
  Trophy,
  TreePine,
  Sparkles,
  Snowflake,
  Vote,
} from 'lucide-react';
import {
  judgingSetupSchema,
  type JudgeState,
  type JudgingPublicState,
  type JudgingSetup,
  type JudgingState,
} from '@wheel/shared';
import { api, ApiError } from '../../services/api';
import { useEvents } from '../../hooks/useEvents';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { Empty, ErrorState, Loading } from '../../components/Feedback';
import { AudienceControls, AudienceQr } from './AudienceVoting';
import './judging.css';

function Rankings({
  results,
  showPlace = true,
}: {
  results: JudgingPublicState['results'];
  showPlace?: boolean;
}) {
  return (
    <ol className="judging-rankings">
      {results.map((result) => (
        <li key={result.name} className={result.rank === 1 ? 'champion' : ''}>
          {showPlace && (
            <span className="judging-rank" data-rank={result.rank}>
              {result.rank <= 3 ? (
                <Trophy
                  aria-label={
                    result.rank === 1
                      ? 'Winner'
                      : `${result.rank === 2 ? 'Silver' : 'Bronze'} trophy`
                  }
                />
              ) : (
                String(result.rank).padStart(2, '0')
              )}
            </span>
          )}
          <div>
            {showPlace && (
              <small>
                {result.rank === 1
                  ? 'CHAMPION'
                  : result.rank === 2
                    ? '2ND Place'
                    : result.rank === 3
                      ? '3RD Place'
                      : `PLACE ${result.rank}`}
              </small>
            )}
            <h2>{result.name}</h2>
          </div>
          <strong>
            {result.score.toFixed(2)}
            <small> / 10</small>
          </strong>
        </li>
      ))}
    </ol>
  );
}

const revealLabels = {
  third: '3rd place',
  second: '2nd place',
  first: 'Champion',
  all: 'Full results',
} as const;

function WinnerReveal({
  state,
  eventCode,
  audience = false,
}: {
  state: JudgingPublicState;
  eventCode: string;
  audience?: boolean;
}) {
  const reveal = audience
    ? {
        mode: 'first' as const,
        phase: state.audience.phase === 'teasing' ? ('teasing' as const) : ('revealed' as const),
        version: state.audience.version,
        revealedAt: state.audience.revealedAt,
      }
    : state.reveal;
  const storageKey = `judging-reveal:${audience ? 'audience:' : ''}${eventCode}:${reveal.version}:${reveal.revealedAt}`;
  const [animate] = useState(() => {
    const age = reveal.revealedAt ? Date.now() - Date.parse(reveal.revealedAt) : Infinity;
    if (
      reveal.phase === 'teasing' ||
      document.hidden ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      age < 0 ||
      age > 8000
    )
      return false;
    try {
      return !sessionStorage.getItem(storageKey);
    } catch {
      return false;
    }
  });
  const intro = reveal.phase === 'teasing';
  const [effects, setEffects] = useState(animate);
  const [leavingIntro, setLeavingIntro] = useState(animate);
  useEffect(() => {
    if (!animate) return;
    sessionStorage.setItem(storageKey, 'seen');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finishIntro = window.setTimeout(() => setLeavingIntro(false), 450);
    const finishEffects = window.setTimeout(() => setEffects(false), 6500);
    function stop() {
      if (!document.hidden && !motion.matches) return;
      window.clearTimeout(finishIntro);
      window.clearTimeout(finishEffects);
      setLeavingIntro(false);
      setEffects(false);
    }
    document.addEventListener('visibilitychange', stop);
    motion.addEventListener('change', stop);
    return () => {
      window.clearTimeout(finishIntro);
      window.clearTimeout(finishEffects);
      document.removeEventListener('visibilitychange', stop);
      motion.removeEventListener('change', stop);
    };
  }, [animate, storageKey]);
  const mode = reveal.mode as Exclude<JudgingPublicState['reveal']['mode'], 'hidden' | 'all'>;
  return (
    <section
      className={`judging-winner-reveal ${effects ? 'celebrating' : ''}`}
      data-place={mode}
      data-phase={intro ? 'intro' : 'winner'}
      aria-live="polite"
      aria-busy={intro}
    >
      <div className="judging-reveal-halo" aria-hidden="true" />
      <Trophy className="judging-reveal-trophy" size={76} aria-hidden="true" />
      <p className="judging-reveal-place">
        {audience ? 'Best Dancer · Audience choice' : revealLabels[mode]}
      </p>
      <div className="judging-reveal-stage">
        {(intro || leavingIntro) && (
          <div
            className={`judging-reveal-suspense ${intro ? '' : 'exiting'}`}
            role={intro ? 'status' : undefined}
            aria-hidden={!intro}
          >
            <p>Congratulations to…</p>
            <span aria-hidden="true">✦</span>
          </div>
        )}
        <div className="judging-winner-content" aria-hidden={intro}>
          {audience ? (
            <ul className="judging-audience-winners">
              {state.audience.winners.map((winner) => (
                <li key={winner.name}>
                  <h2>{winner.name}</h2>
                  <p>
                    {winner.votes} {winner.votes === 1 ? 'audience vote' : 'audience votes'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Rankings results={state.results} showPlace={false} />
          )}
        </div>
      </div>
      {effects && !intro && (
        <div className="judging-reveal-confetti" aria-hidden="true">
          {Array.from({ length: 36 }, (_, i) => (
            <i
              key={i}
              style={{ '--i': i, '--drift': `${((i % 7) - 3) * 45}px` } as CSSProperties}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Setup({ save, busy }: { save: (setup: JudgingSetup) => void; busy: boolean }) {
  const [title, setTitle] = useState('Dance Contest');
  const [contestants, setContestants] = useState('');
  const [judges, setJudges] = useState('');
  const [criteria, setCriteria] = useState(
    'Choreography | 30\nExecution & technique | 30\nCreativity | 20\nStage presence | 20',
  );
  const [error, setError] = useState('');
  const lines = (value: string) =>
    value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  return (
    <form
      className="judging-setup"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = judgingSetupSchema.safeParse({
          title,
          contestants: lines(contestants),
          judges: lines(judges),
          criteria: lines(criteria).map((line) => {
            const [name, weight] = line.split('|');
            return { name: name?.trim(), weight: Number(weight) };
          }),
        });
        if (!parsed.success) {
          setError(parsed.error.issues.map((issue) => issue.message).join(' '));
          return;
        }
        setError('');
        save(parsed.data);
      }}
    >
      <div className="judging-card">
        <h2>Set the stage</h2>
        <p>Enter the lineup and judging panel. Each judge receives a private QR invitation.</p>
        <label>
          Contest title
          <input
            required
            maxLength={150}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Dance teams / contestants
          <textarea
            required
            rows={6}
            placeholder={'One name per line\nExample: Rhythm Collective'}
            value={contestants}
            onChange={(e) => setContestants(e.target.value)}
          />
        </label>
        <label>
          Judges
          <textarea
            required
            rows={4}
            placeholder="One judge name per line"
            value={judges}
            onChange={(e) => setJudges(e.target.value)}
          />
        </label>
      </div>
      <div className="judging-card">
        <h2>Criteria & weights</h2>
        <p>
          Use <strong>criterion | weight</strong>, one per line. Weights must total 100%. Judges
          score each criterion from 1 to 10.
        </p>
        <label>
          Scoring criteria
          <textarea
            required
            rows={6}
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
          />
        </label>
        <p className="notice">
          Review before creating. Contestants, judges and criteria are fixed after creation.
          Submitted scorecards are final. Equal totals share a rank.
        </p>
        {error && <p role="alert">{error}</p>}
        <Button disabled={busy} type="submit">
          Create contest
        </Button>
      </div>
    </form>
  );
}

export function JudgingWorkspace() {
  const events = useEvents(),
    [selected, setSelected] = useState('');
  const event =
    events.data?.items.find((item) => item.id === selected) ??
    events.data?.items.find((item) => item.status === 'active');
  const query = useQuery({
    queryKey: ['judging', event?.id],
    queryFn: () => api<JudgingState | null>(`/judging/${event!.id}`),
    enabled: !!event,
    refetchInterval: 3000,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [showVoting, setShowVoting] = useState(false);
  const [invitation, setInvitation] = useState<{
    judge: string;
    image: string;
    url: string;
  } | null>(null);
  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await task();
      await query.refetch();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (events.isLoading) return <Loading />;
  if (events.error) return <ErrorState error={events.error} retry={() => void events.refetch()} />;
  if (!event)
    return <Empty title="Create an event first">Dance judging belongs to an event.</Empty>;
  const state = query.data;
  const submitted = state?.judges.reduce((sum, judge) => sum + judge.submitted, 0) ?? 0;
  const total = (state?.judges.length ?? 0) * (state?.contestants.length ?? 0);
  return (
    <div className="judging-workspace">
      <header className="judging-heading">
        <div>
          <h1>Dance judging</h1>
        </div>
        <div className="judging-actions">
          <select
            aria-label="Judging event"
            value={event.id}
            onChange={(e) => {
              setSelected(e.target.value);
              setInvitation(null);
              setShowVoting(false);
            }}
          >
            {events.data?.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          {state && (
            <Button variant="outline" aria-haspopup="dialog" onClick={() => setShowVoting(true)}>
              <Vote size={17} /> Vote for Best Dancer
            </Button>
          )}
          {state && (
            <a
              className="judging-display-link"
              href={`/display/judging/${encodeURIComponent(event.code)}`}
              target="_blank"
              rel="noreferrer"
            >
              <Monitor size={17} /> Winner display
            </a>
          )}
        </div>
      </header>
      {state && showVoting && (
        <Modal title="Vote for Best Dancer" onClose={() => setShowVoting(false)} wide>
          <AudienceQr key={event.id} code={event.code} inDialog />
        </Modal>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !state ? (
        <Setup
          busy={busy || event.status !== 'active'}
          save={(setup) =>
            void run(() =>
              api(`/judging/${event.id}`, { method: 'POST', body: JSON.stringify(setup) }),
            )
          }
        />
      ) : (
        <>
          <section className="judging-banner">
            <div>
              <h2>{state.title}</h2>
              <p>
                {submitted} of {total} scorecards submitted · {state.contestants.length} contestants
                · {state.judges.length} judges
              </p>
            </div>
            {['draft', 'open'].includes(state.status) ? (
              <Button
                disabled={
                  busy ||
                  event.status !== 'active' ||
                  (state.status === 'open' && submitted !== total) ||
                  state.status === 'published'
                }
                onClick={() =>
                  void run(() =>
                    api(
                      `/judging/${event.id}/${state.status === 'draft' ? 'open' : state.status === 'open' ? 'close' : 'publish'}`,
                      { method: 'POST' },
                    ),
                  )
                }
              >
                {state.status === 'draft'
                  ? 'Open judging'
                  : state.status === 'open'
                    ? 'Close & calculate results'
                    : state.status === 'closed'
                      ? 'Publish winners'
                      : 'Winners published'}
              </Button>
            ) : (
              <p>Results finalized. Choose when each winner appears.</p>
            )}
          </section>
          {['closed', 'published'].includes(state.status) && (
            <section className="judging-card judging-reveal-controls">
              <h2>
                <Trophy size={20} /> Reveal the results
              </h2>
              <div className="judging-actions">
                {(['third', 'second', 'first', 'all'] as const).map((mode) => (
                  <Button
                    key={mode}
                    variant={
                      !state.audience.display && state.reveal.mode === mode ? 'default' : 'outline'
                    }
                    aria-pressed={!state.audience.display && state.reveal.mode === mode}
                    disabled={
                      busy ||
                      event.status !== 'active' ||
                      (!state.audience.display &&
                        state.reveal.mode === mode &&
                        state.reveal.phase === 'revealed') ||
                      (mode !== 'all' &&
                        !state.availableRanks.includes({ third: 3, second: 2, first: 1 }[mode]))
                    }
                    onClick={() =>
                      void run(() =>
                        api(`/judging/${event.id}/reveal`, {
                          method: 'POST',
                          body: JSON.stringify({
                            mode,
                            version: state.reveal.version,
                            action:
                              mode === 'all' ||
                              (!state.audience.display &&
                                state.reveal.mode === mode &&
                                state.reveal.phase === 'teasing')
                                ? 'reveal'
                                : 'tease',
                          }),
                        }),
                      )
                    }
                  >
                    {mode === 'all'
                      ? 'Show full results'
                      : `${!state.audience.display && state.reveal.mode === mode && state.reveal.phase === 'teasing' ? 'Reveal' : 'Tease'} ${revealLabels[mode]}`}
                  </Button>
                ))}
              </div>
              <p role="status">
                {state.audience.display
                  ? `Now showing Best Dancer ${state.audience.phase === 'teasing' ? 'teaser' : 'winner'}.`
                  : state.reveal.mode === 'hidden'
                    ? 'Display is waiting. Results are hidden.'
                    : state.reveal.phase === 'teasing'
                      ? `Teasing ${revealLabels[state.reveal.mode]}. Click Reveal when ready.`
                      : `Now showing: ${revealLabels[state.reveal.mode]}.`}
              </p>
            </section>
          )}
          <AudienceControls
            key={event.id}
            state={state}
            eventId={event.id}
            active={event.status === 'active'}
            refresh={() => query.refetch()}
          />
          <div className="judging-columns">
            <section className="judging-card">
              <h2>
                <QrCode size={20} /> Judge invitations
              </h2>
              {state.judges.map((judge) => (
                <div className="judging-judge-row" key={judge.id}>
                  <div>
                    <strong>{judge.name}</strong>
                    <small>
                      {judge.submitted} / {state.contestants.length} scorecards
                    </small>
                  </div>
                  <Button
                    variant="outline"
                    disabled={busy || !['draft', 'open'].includes(state.status)}
                    onClick={() =>
                      void run(async () => {
                        const { token } = await api<{ token: string }>(
                          `/judging/${event.id}/judges/${judge.id}/invite`,
                          { method: 'POST' },
                        );
                        const url = `${window.location.origin}/judge#${token}`;
                        setInvitation({
                          judge: judge.name,
                          url,
                          image: await QRCode.toDataURL(url, { width: 280, margin: 2 }),
                        });
                      })
                    }
                  >
                    Generate QR
                  </Button>
                </div>
              ))}
              <p className="notice">
                Open this workspace using the server's LAN address before generating QR codes.
                Phones must be on the same network.
              </p>
            </section>
            <section className="judging-card">
              <h2>
                <ClipboardCheck size={20} /> Contest lineup
              </h2>
              {state.contestants.map((name, i) => (
                <div className="judging-lineup" key={name}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <strong>{name}</strong>
                </div>
              ))}
              <h3>Scoring breakdown</h3>
              {state.criteria.map((criterion, i) => (
                <p className="judging-weight" key={i}>
                  <span>{criterion.name}</span>
                  <strong>{criterion.weight}%</strong>
                </p>
              ))}
            </section>
          </div>
          {state.results.length > 0 && (
            <section className="judging-card">
              <h2>
                {state.reveal.mode === 'all'
                  ? 'Full results'
                  : revealLabels[state.reveal.mode as keyof typeof revealLabels]}
              </h2>
              <p>Weighted score averaged equally across all judges. Ties share the same rank.</p>
              <Rankings results={state.results} />
            </section>
          )}
        </>
      )}
      {invitation && (
        <Modal title={`Invitation for ${invitation.judge}`} onClose={() => setInvitation(null)}>
          <div className="judging-invitation">
            <p>Scan on your phone to open your private scorecards.</p>
            <img
              src={invitation.image}
              alt={`Private judge QR for ${invitation.judge}`}
              width={280}
              height={280}
            />
            <label>
              Private invitation link
              <input readOnly value={invitation.url} onFocus={(e) => e.target.select()} />
            </label>
            <p>Keep this invitation private. The link is only shown here.</p>
            <Button onClick={() => setInvitation(null)}>Done</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Capture fragments before effects run; StrictMode retries reuse the same exchange.
let exchange: Promise<unknown> | undefined;
function exchangeInvitation() {
  const token = window.location.hash.slice(1);
  if (token) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    exchange = api('/public/judging/exchange', { method: 'POST', body: JSON.stringify({ token }) });
  }
  return exchange ?? Promise.resolve();
}
export function JudgePhone() {
  const [ready, setReady] = useState(false),
    [error, setError] = useState('');
  const [contestant, setContestant] = useState(0),
    [scores, setScores] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let active = true;
    void exchangeInvitation()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const query = useQuery({
    queryKey: ['judge-phone'],
    queryFn: () => api<JudgeState>('/public/judging/judge'),
    enabled: ready,
    refetchInterval: 5000,
    retry: false,
  });
  const state = query.data,
    ballot = state?.ballots.find((b) => b.contestant === contestant);
  const entered = state?.criteria.map((_, i) => scores[`${contestant}:${i}`] ?? '1') ?? [];
  const valid =
    entered.length > 0 &&
    entered.every(
      (score) =>
        score !== '' &&
        Number.isInteger(Number(score)) &&
        Number(score) >= 1 &&
        Number(score) <= 10,
    );
  const total =
    state?.criteria.reduce(
      (sum, c, i) => sum + (Number(ballot?.scores[i] ?? entered[i] ?? 0) * c.weight) / 100,
      0,
    ) ?? 0;
  return (
    <main className="judge-phone">
      <header>
        <span className="judging-eyebrow">JUDGE'S SCORECARD</span>
        <h1>{state?.title ?? 'Dance judging'}</h1>
      </header>
      {(error || query.error) && (
        <p role="alert" className="notice">
          {error || query.error?.message}
        </p>
      )}
      {!state && !error && !query.error && <Loading />}
      {state && (
        <>
          <label className="judge-select">
            Select performance
            <select
              value={contestant}
              disabled={busy}
              onChange={(e) => {
                setContestant(Number(e.target.value));
                setConfirm(false);
                setError('');
              }}
            >
              {state.contestants.map((name, i) => (
                <option key={i} value={i}>
                  {i + 1}. {name}
                  {state.ballots.some((b) => b.contestant === i) ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </label>
          <section className="judge-performance">
            <Snowflake className="judge-snowflake" size={48} strokeWidth={1} aria-hidden="true" />
            <span className="judge-christmas" aria-hidden="true">
              <TreePine size={32} strokeWidth={1.25} />
              <Sparkles size={15} strokeWidth={1.25} />
            </span>
            <h2>{state.contestants[contestant]}</h2>
            {ballot && (
              <p className="judge-saved">
                <CheckCircle2 size={18} /> Submitted & locked
              </p>
            )}
          </section>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) setConfirm(true);
            }}
          >
            {state.criteria.map((criterion, i) => (
              <label className="judge-criterion" key={i}>
                <strong>{criterion.name}</strong>
                <div className="judge-slider-row">
                  <div className="judge-slider-control">
                    <input
                      id={`criterion-score-${i}`}
                      aria-label={`${criterion.name} score`}
                      type="range"
                      min={ballot ? 0 : 1}
                      max={10}
                      step={ballot ? 0.1 : 1}
                      disabled={!!ballot || state.status !== 'open' || busy}
                      value={ballot?.scores[i] ?? entered[i]}
                      onChange={(e) => {
                        setConfirm(false);
                        setScores((old) => ({ ...old, [`${contestant}:${i}`]: e.target.value }));
                      }}
                    />
                    <div className="judge-slider-scale" aria-hidden="true">
                      <span>1</span>
                      <span>10</span>
                    </div>
                  </div>
                  <output htmlFor={`criterion-score-${i}`} className="judge-score-preview">
                    {ballot?.scores[i] ?? entered[i]}
                    <small> / 10</small>
                  </output>
                </div>
              </label>
            ))}
            <div className="judge-total">
              <span>Total</span>
              <strong>
                {total.toFixed(2)}
                <small> / 10</small>
              </strong>
            </div>
            {!ballot && state.status === 'open' && (
              <>
                <Button type="submit" className="judge-submit" disabled={!valid || busy}>
                  Review scorecard
                </Button>
                {confirm && (
                  <div className="judge-confirm" role="group" aria-label="Confirm final scorecard">
                    <strong>
                      Submit {total.toFixed(2)} for {state.contestants[contestant]}?
                    </strong>
                    <p>This scorecard is final and cannot be edited.</p>
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        setError('');
                        void api('/public/judging/score', {
                          method: 'POST',
                          body: JSON.stringify({ contestant, scores: entered.map(Number) }),
                        })
                          .then(async () => {
                            setConfirm(false);
                            await query.refetch();
                          })
                          .catch((e: Error) => setError(e.message))
                          .finally(() => setBusy(false));
                      }}
                    >
                      {busy ? 'Submitting…' : 'Confirm & submit'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setConfirm(false)}
                    >
                      Keep editing
                    </Button>
                  </div>
                )}
              </>
            )}
          </form>
          {state.ballots.length === state.contestants.length && (
            <p className="judge-all-done">
              <CheckCircle2 /> All scorecards submitted. Thank you for judging!
            </p>
          )}
        </>
      )}
    </main>
  );
}

export function JudgingProjector() {
  const { eventCode: requestedCode } = useParams();
  const query = useQuery({
    queryKey: ['judging-display', requestedCode],
    queryFn: () =>
      api<JudgingPublicState>(
        requestedCode
          ? `/public/judging/display/${encodeURIComponent(requestedCode)}`
          : '/public/judging/display',
      ),
    refetchInterval: 1000,
    retry: false,
  });
  const [error, setError] = useState('');
  const unavailable = query.error instanceof ApiError && query.error.status === 404;
  const state = unavailable ? undefined : query.data;
  const showVoting =
    state?.audience.status === 'open' &&
    (!requestedCode || (!state.audience.display && state.reveal.mode === 'hidden'));
  const waiting =
    !state || (!showVoting && !state.audience.display && state.reveal.mode === 'hidden');
  return (
    <main className={`judging-projector${waiting ? ' judging-projector--waiting' : ''}`}>
      <div className="judging-projector-top">
        <Button
          variant="ghost"
          aria-label="Enter fullscreen"
          onClick={() => {
            void document.documentElement
              .requestFullscreen()
              .catch(() => setError('Fullscreen is unavailable in this browser.'));
          }}
        >
          <Maximize size={19} />
        </Button>
      </div>
      <header>
        <h1>
          {state?.title ?? 'Dance Contest'}
          {!showVoting && ' Winners'}
        </h1>
      </header>
      {query.isLoading && <Loading />}
      {query.error && (
        <p role="status">
          {state
            ? 'Connection interrupted. Showing the last verified display.'
            : query.error.message}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {state &&
        (showVoting ? (
          <AudienceQr key={state.eventCode} code={state.eventCode} />
        ) : state.audience.display ? (
          <WinnerReveal
            key={`${state.eventCode}:audience:${state.audience.version}`}
            state={state}
            eventCode={state.eventCode}
            audience
          />
        ) : state.reveal.mode === 'all' ? (
          <Rankings results={state.results} />
        ) : state.reveal.mode !== 'hidden' ? (
          <WinnerReveal
            key={`${state.eventCode}:${state.reveal.version}`}
            state={state}
            eventCode={state.eventCode}
          />
        ) : (
          <div className="judging-waiting">
            <Trophy size={54} />
            <h2>{state.status === 'open' ? 'The judges are scoring' : 'The spotlight awaits'}</h2>
            <p>Each winner will appear when the organizer reveals their place.</p>
          </div>
        ))}
    </main>
  );
}
