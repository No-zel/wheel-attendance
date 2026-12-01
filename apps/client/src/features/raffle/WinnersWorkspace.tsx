import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileSearch } from 'lucide-react';
import type { RaffleDraw } from '@wheel/shared';
import { useEvents } from '../../hooks/useEvents';
import { useAuth } from '../../hooks/useAuth';
import { useEventConnection } from '../../hooks/useEventConnection';
import { api } from '../../services/api';
import { eventDate } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { WinnerActions } from './WinnerActions';
interface Snapshot {
  draw: RaffleDraw;
  selectedParticipantId: string;
  entries: {
    ordinal: number;
    participantId: string;
    name: string;
    department: string | null;
    employeeId: string | null;
  }[];
  audit: {
    id: string;
    action: string;
    reason: string | null;
    actor: string | null;
    createdAt: string;
  }[];
}
function DrawSnapshot({ draw, onClose }: { draw: RaffleDraw; onClose: () => void }) {
  const query = useQuery({
    queryKey: ['raffle-snapshot', draw.id],
    queryFn: () => api<Snapshot>(`/raffle/${draw.eventId}/draws/${draw.id}/snapshot`),
  });
  return (
    <Modal title="Immutable draw record" onClose={onClose} wide>
      <div className="editor-form">
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} />
        ) : (
          <>
            <dl>
              <dt>Draw ID</dt>
              <dd className="break-all">{draw.id}</dd>
              <dt>Prize</dt>
              <dd>{draw.prize.name}</dd>
              <dt>Snapshot size</dt>
              <dd>{query.data.entries.length} participants</dd>
              <dt>Winner</dt>
              <dd>{draw.winner?.name}</dd>
              <dt>Selection</dt>
              <dd>Node crypto.randomInt</dd>
            </dl>
            <h3 className="history-title">Recorded actions</h3>
            {query.data.audit.map((a) => (
              <article key={a.id} className="audit-entry">
                <strong>{a.action}</strong>
                <span>
                  {a.actor ?? 'Server'} ·{' '}
                  {eventDate(a.createdAt, {
                    hour: 'numeric',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                {a.reason && <p>{a.reason}</p>}
              </article>
            ))}
            <h3 className="history-title">Eligible snapshot</h3>
            <div className="table-scroll import-preview">
              <table>
                <thead>
                  <tr>
                    <th>ENTRY</th>
                    <th>PARTICIPANT</th>
                    <th>DEPARTMENT</th>
                    <th>RESULT</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.entries.map((e) => (
                    <tr key={e.participantId}>
                      <td>{e.ordinal + 1}</td>
                      <td>
                        {e.name}
                        <small className="table-subtext">{e.employeeId ?? 'Guest'}</small>
                      </td>
                      <td>{e.department ?? 'Guest'}</td>
                      <td>
                        {e.participantId === query.data.selectedParticipantId
                          ? 'Selected winner'
                          : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
export function WinnersWorkspace() {
  const events = useEvents(),
    auth = useAuth();
  const [eventId, setEventId] = useState(''),
    [page, setPage] = useState(1),
    [snapshot, setSnapshot] = useState<RaffleDraw | null>(null),
    [filter, setFilter] = useState('all');
  const event =
    events.data?.items.find((e) => e.id === eventId) ??
    events.data?.items.find((e) => e.status === 'active') ??
    events.data?.items[0];
  useEventConnection(event?.status === 'active' ? event.code : undefined);
  const query = useQuery({
    queryKey: ['raffle-history', event?.id, page],
    enabled: !!event,
    queryFn: () =>
      api<{ items: RaffleDraw[]; total: number; pageSize: number }>(
        `/raffle/${event!.id}/history?page=${page}`,
      ),
    refetchInterval: 2000,
  });
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  const items =
    query.data?.items.filter(
      (d) =>
        filter === 'all' ||
        (filter === 'unclaimed' && d.winner?.status === 'confirmed') ||
        (filter === 'redrawn' && d.status === 'redrawn'),
    ) ?? [];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">THE WINNER’S CIRCLE</span>
          <h1>Winners & prize history</h1>
          <p>Every selection, replacement and claim stays on the record.</p>
        </div>
        <Button asChild variant="outline">
          <Link to={auth.user?.role === 'raffle_operator' ? '/operator' : '/admin/wheel'}>
            Open wheel picker
          </Link>
        </Button>
      </div>
      {event ? (
        <>
          <div className="event-selection">
            <label>
              Event
              <select
                value={event.id}
                onChange={(e) => {
                  setEventId(e.target.value);
                  setPage(1);
                }}
              >
                {events.data?.items.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {e.status}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Show on this page
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">All draws</option>
                <option value="unclaimed">Confirmed, unclaimed prizes</option>
                <option value="redrawn">Redrawn records</option>
              </select>
            </label>
          </div>
          <div className="notice">
            Unclaimed prizes stay reserved. Confirm a claim when handed over, or use an audited
            redraw to release and reassign the unit. Claimed awards cannot be redrawn.
          </div>
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <ErrorState error={query.error} />
          ) : (
            <>
              <section className="winner-history-list">
                {items.length ? (
                  items.map((draw) => (
                    <article className="panel winner-history-card" key={draw.id}>
                      <div className="panel-heading">
                        <div>
                          <h2>{draw.prize.name}</h2>
                          <p>
                            {eventDate(draw.startsAt, {
                              hour: 'numeric',
                              minute: '2-digit',
                              second: '2-digit',
                            })}{' '}
                            · {draw.poolSize} snapshot entries
                          </p>
                        </div>
                        <span
                          className={`status-tag ${draw.status === 'redrawn' ? 'neutral' : ''}`}
                        >
                          {draw.winner?.status ?? draw.status}
                        </span>
                      </div>
                      <div className="winner-history-body">
                        <div>
                          <h3>{draw.winner?.name ?? 'Winner identity withheld until reveal'}</h3>
                          <p>{draw.winner?.department ?? 'Server-authoritative draw'}</p>
                          <small className="break-all">Draw {draw.id}</small>
                          {draw.previousDrawId && (
                            <p className="lineage-note">Replacement for {draw.previousDrawId}</p>
                          )}
                          {draw.redrawReason && (
                            <p className="redraw-reason">Redraw reason: {draw.redrawReason}</p>
                          )}
                        </div>
                        <div>
                          {draw.status !== 'spinning' && (
                            <Button variant="outline" size="sm" onClick={() => setSnapshot(draw)}>
                              <FileSearch size={14} />
                              Inspect snapshot & audit
                            </Button>
                          )}
                          <WinnerActions draw={draw} readOnly={event.status === 'archived'} />
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <Empty title="No matching draw records">
                    Recorded draws will appear here. Use All draws to see other results on this
                    page.
                  </Empty>
                )}
              </section>
              <div className="pagination">
                <span>
                  Page {page} of {Math.max(1, Math.ceil(query.data.total / query.data.pageSize))} ·{' '}
                  {query.data.total} draw records
                </span>
                <div className="inline-actions">
                  <Button
                    aria-label="Previous draw page"
                    variant="outline"
                    size="icon"
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={16} />
                  </Button>
                  <Button
                    aria-label="Next draw page"
                    variant="outline"
                    size="icon"
                    disabled={page * query.data.pageSize >= query.data.total}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight size={16} />
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      ) : (
        <Empty title="No event yet">Create an event to begin.</Empty>
      )}
      {snapshot && <DrawSnapshot draw={snapshot} onClose={() => setSnapshot(null)} />}
    </>
  );
}
