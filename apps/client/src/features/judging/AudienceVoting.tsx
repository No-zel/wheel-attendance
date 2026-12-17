import { useEffect, useId, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { CheckCircle2, Heart, Monitor, Plus, Trophy, UserRound, Vote } from 'lucide-react';
import type {
  AudienceCommand,
  AudienceNomineeCandidate,
  AudiencePhoneState,
  JudgingState,
} from '@wheel/shared';
import { api } from '../../services/api';
import { newRequestId } from '../../lib/requestId';
import { Button } from '../../components/ui/button';
import { NameSearch, useNameSuggestions } from '../../components/NameSearch';
import { Loading, ErrorState } from '../../components/Feedback';
import './audience-voting.css';

export function AudienceQr({ code, inDialog = false }: { code: string; inDialog?: boolean }) {
  const url = `${window.location.origin}/vote/${encodeURIComponent(code)}`;
  const [image, setImage] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(url, { width: 400, margin: 2 })
      .then((value) => {
        if (active) setImage(value);
      })
      .catch(() => {
        if (active) setError('QR image is unavailable. Use the voting link.');
      });
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <div className="audience-qr">
      <div>
        {image && <img src={image} width={260} height={260} alt="Audience voting QR code" />}
      </div>
      <div>
        {!inDialog && (
          <>
            <span className="judging-eyebrow">AUDIENCE CHOICE</span>
            <h2>Vote for Best Dancer</h2>
          </>
        )}
        <p>Scan to vote from your phone using your registered employee name.</p>
        <a href={url} target="_blank" rel="noreferrer">
          Open audience voting page
        </a>
        {error && <p role="status">{error}</p>}
      </div>
    </div>
  );
}

export function AudienceControls({
  state,
  eventId,
  active,
  refresh,
}: {
  state: JudgingState;
  eventId: string;
  active: boolean;
  refresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const sending = useRef(false);
  async function command(
    input:
      | { action: Exclude<AudienceCommand['action'], 'nominate' | 'remove-nominee'> }
      | { action: 'nominate'; participantId: string }
      | { action: 'remove-nominee'; nomination: number },
  ) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await api(`/audience-voting/${eventId}`, {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          version: state.audience.version,
          displayVersion: state.reveal.version,
          requestId: newRequestId(),
        }),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      try {
        await refresh();
      } finally {
        sending.current = false;
        setBusy(false);
      }
    }
  }
  const { status, nominations } = state.audience;
  return (
    <section className="judging-card audience-controls" aria-label="Audience Best Dancer voting">
      <h2>
        <Heart size={21} />
        Audience Best Dancer
      </h2>
      <p>
        One final vote per registered attendee. The audience choice is a separate award from the
        judges' rankings.
      </p>
      {status === 'draft' ? (
        <NomineeEditor
          key={state.audience.version}
          eventId={eventId}
          nominations={nominations}
          disabled={!active || busy}
          add={(participantId) => void command({ action: 'nominate', participantId })}
          remove={(nomination) => void command({ action: 'remove-nominee', nomination })}
        />
      ) : (
        <p>Nominations: {nominations.join(', ')}</p>
      )}
      <div className="audience-status">
        <strong>{state.audience.totalVotes} votes recorded</strong>
        <span>
          {status === 'draft'
            ? 'Not opened'
            : status === 'open'
              ? 'Voting is open'
              : 'Voting closed'}
        </span>
      </div>
      <div className="judging-actions">
        <Button
          disabled={!active || busy || status !== 'draft' || !nominations.length}
          onClick={() => void command({ action: 'open' })}
        >
          Open audience voting
        </Button>
        <Button
          variant="outline"
          disabled={!active || busy || status !== 'open' || state.audience.totalVotes === 0}
          onClick={() => void command({ action: 'close' })}
        >
          Close audience voting
        </Button>
        {active && (
          <a
            className="judging-display-link"
            href="/display/judging"
            target="_blank"
            rel="noreferrer"
          >
            <Monitor size={17} /> Voting display
          </a>
        )}
      </div>

      {status === 'closed' && (
        <div className="audience-reveal-controls">
          <h3>
            <Trophy size={18} />
            Reveal Best Dancer
          </h3>
          <p>
            Finalize judging first, then tease and reveal the audience winner. Tied contestants
            share Best Dancer.
          </p>
          <div className="judging-actions">
            <Button
              variant="outline"
              disabled={
                !active ||
                busy ||
                !['closed', 'published'].includes(state.status) ||
                (state.audience.display && state.audience.phase === 'teasing')
              }
              onClick={() => void command({ action: 'tease' })}
            >
              Tease Best Dancer
            </Button>
            <Button
              disabled={
                !active || busy || !state.audience.display || state.audience.phase !== 'teasing'
              }
              onClick={() => void command({ action: 'reveal' })}
            >
              Reveal Best Dancer
            </Button>
          </div>
        </div>
      )}
      {state.audience.display && state.audience.phase === 'revealed' && (
        <ul className="audience-admin-winners">
          {state.audience.winners.map((winner) => (
            <li key={winner.name}>
              <Trophy size={20} />
              <strong>{winner.name}</strong>
              <span>
                {winner.votes} {winner.votes === 1 ? 'vote' : 'votes'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function NomineeEditor({
  eventId,
  nominations,
  disabled,
  add,
  remove,
}: {
  eventId: string;
  nominations: string[];
  disabled: boolean;
  add: (id: string) => void;
  remove: (index: number) => void;
}) {
  const [name, setName] = useState('');
  const [candidate, setCandidate] = useState<AudienceNomineeCandidate | null>(null);
  const suggestions = useNameSuggestions<AudienceNomineeCandidate>(
    `/audience-voting/${eventId}/nominee-candidates`,
    name,
    !disabled && !candidate,
  );
  return (
    <div className="audience-nominations">
      <h3>Nominees</h3>
      <NameSearch>
        <label>
          Find a participant
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setCandidate(null);
            }}
            autoComplete="off"
            placeholder="Search by name"
            maxLength={320}
            disabled={disabled}
          />
        </label>
        {(suggestions.data?.length ?? 0) > 0 && (
          <ul className="name-suggestions" aria-label="Matching participants">
            {suggestions.data?.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setCandidate(item);
                    setName(item.name);
                  }}
                >
                  {item.name}
                  {item.department && <small>{item.department}</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {suggestions.ready &&
          !suggestions.isFetching &&
          (suggestions.isError ? (
            <p role="status">Participant search is unavailable.</p>
          ) : (
            suggestions.data?.length === 0 && <p>No matching participants.</p>
          ))}
      </NameSearch>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || !candidate || nominations.length >= 50}
        onClick={() => {
          if (candidate) add(candidate.id);
        }}
      >
        <Plus size={16} /> Add nominee
      </Button>
      <p>
        Nominee names and available check-in pictures appear on the public ballot when voting opens.
      </p>
      {nominations.length > 0 && (
        <ul className="audience-nominee-list">
          {nominations.map((name, index) => (
            <li key={index}>
              <span>{name}</span>
              <Button
                type="button"
                variant="ghost"
                disabled={disabled}
                aria-label={`Remove ${name}`}
                onClick={() => remove(index)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AudienceVotePhone() {
  const { eventCode } = useParams();
  const path = '/public/audience-voting';
  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
  }, []);
  const query = useQuery({
    queryKey: ['audience-phone', eventCode],
    queryFn: () =>
      api<AudiencePhoneState>(eventCode ? `${path}/${encodeURIComponent(eventCode)}` : path),
    refetchInterval: 5000,
    retry: 1,
  });
  const state = query.data;
  return (
    <main className="audience-phone">
      <header>
        <span className="audience-phone-mark">
          <Heart size={28} />
        </span>
        <h1>Vote for Best Dancer</h1>
      </header>
      {query.isPending ? (
        <Loading />
      ) : !state ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <AudienceBallot key={state.eventCode} state={state} disconnected={query.isError} />
      )}
    </main>
  );
}

function AudienceBallot({
  state,
  disconnected,
}: {
  state: AudiencePhoneState;
  disconnected: boolean;
}) {
  const [employeeName, setEmployeeName] = useState(''),
    [selectedEmployee, setSelectedEmployee] = useState(''),
    [nomination, setNomination] = useState(''),
    [recorded, setRecorded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const voterErrorId = useId();
  const ballotPath = `/public/audience-voting/${encodeURIComponent(state.eventCode)}`;
  const ballotOpen = state.status === 'open' && !recorded && !state.recorded;
  const suggestions = useNameSuggestions<string>(
    `${ballotPath}/employees`,
    employeeName,
    ballotOpen && !busy && !selectedEmployee,
  );
  const voter = useQuery({
    queryKey: ['audience-voter', state.eventCode, selectedEmployee],
    queryFn: ({ signal }) =>
      api<{ ok: true }>(`${ballotPath}/check-voter`, {
        method: 'POST',
        body: JSON.stringify({ employeeName: selectedEmployee }),
        signal,
      }),
    enabled: ballotOpen && !!selectedEmployee,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const voterError = selectedEmployee ? voter.error?.message : undefined;
  const sending = useRef(false);
  const request = useRef<{ employeeName: string; nomination: string; id: string } | null>(null);
  async function submit() {
    const name = selectedEmployee;
    if (sending.current || !name || !nomination || !voter.isSuccess || disconnected) return;
    sending.current = true;
    setBusy(true);
    setError('');
    if (request.current?.employeeName !== name || request.current.nomination !== nomination)
      request.current = { employeeName: name, nomination, id: newRequestId() };
    try {
      await api(`${ballotPath}/vote`, {
        method: 'POST',
        body: JSON.stringify({
          employeeName: name,
          nomination: Number(nomination),
          requestId: request.current.id,
        }),
      });
      setRecorded(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  if (recorded || state.recorded)
    return (
      <section className="audience-vote-thanks" role="status">
        <CheckCircle2 size={42} />
        <h2>Your vote is recorded</h2>
      </section>
    );
  if (state.status !== 'open')
    return (
      <p className="audience-voting-notice">
        {state.status === 'closed' ? 'Voting has closed.' : 'Voting opens when your host is ready.'}
      </p>
    );
  return (
    <form
      className="audience-ballot"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <NameSearch>
        <label>
          Employee Name
          <input
            value={employeeName}
            onChange={(e) => {
              setEmployeeName(e.target.value);
              setSelectedEmployee('');
              setError('');
            }}
            autoComplete="off"
            placeholder="Type the first letters of your name"
            required
            maxLength={320}
            disabled={busy}
            aria-invalid={voterError ? true : undefined}
            aria-describedby={voterError ? voterErrorId : undefined}
          />
        </label>
        {(suggestions.data?.length ?? 0) > 0 && (
          <ul className="name-suggestions" aria-label="Matching employee names">
            {suggestions.data?.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => {
                    setEmployeeName(name);
                    setSelectedEmployee(name);
                  }}
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {suggestions.ready &&
          !suggestions.isFetching &&
          (suggestions.isError ? (
            <p role="status">Employee search is unavailable.</p>
          ) : (
            suggestions.data?.length === 0 && <p>No matching employee names.</p>
          ))}
      </NameSearch>
      {voterError && (
        <p id={voterErrorId} className="audience-ballot-error" role="alert">
          {voterError}
        </p>
      )}
      <fieldset className="audience-photo-choices" disabled={busy}>
        <legend>Nomination</legend>
        {state.nominations.map(({ name, photoUrl }, index) => (
          <label className="audience-photo-choice" key={index}>
            <input
              type="radio"
              name="nomination"
              value={index}
              checked={nomination === String(index)}
              onChange={(e) => setNomination(e.target.value)}
              required
            />
            <span className="audience-nominee-portrait">
              {photoUrl ? (
                <img src={photoUrl} alt="" width={240} height={300} loading="lazy" />
              ) : (
                <UserRound size={44} aria-hidden="true" />
              )}
            </span>
            <span className="audience-nominee-name">{name}</span>
          </label>
        ))}
      </fieldset>
      <Button disabled={busy || disconnected || !voter.isSuccess || !nomination}>
        <Vote size={18} />
        {busy ? 'Submitting…' : 'Submit vote'}
      </Button>
      {disconnected && <p role="status">Connection interrupted. Reconnecting…</p>}
      {error && (
        <p className="audience-ballot-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
