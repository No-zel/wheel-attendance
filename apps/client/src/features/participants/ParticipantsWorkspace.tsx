import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  Plus,
  Upload,
  Pencil,
  KeyRound,
  History,
  UserPlus,
  Trash2,
  Download,
} from 'lucide-react';
import type { ParticipantSummary, Station, AttendanceResult } from '@wheel/shared';
import { useEvents } from '../../hooks/useEvents';
import { useAuth } from '../../hooks/useAuth';
import { useDepartments } from '../../hooks/useDepartments';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { useEventConnection } from '../../hooks/useEventConnection';
import { api } from '../../services/api';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { ParticipantEditor } from './ParticipantEditor';
import { ImportDialog } from './ImportDialog';
import { CredentialsDialog } from './CredentialsDialog';
import { AssignDialog } from './AssignDialog';
import { HistoryDialog } from '../attendance/HistoryDialog';
import { StationsDialog } from '../attendance/StationsDialog';
export function Participants({
  attendance = false,
  station = false,
}: {
  attendance?: boolean;
  station?: boolean;
}) {
  const events = useEvents(),
    departments = useDepartments(),
    auth = useAuth(),
    refresh = useWorkspaceRefresh();
  const isAdmin = auth.user?.role === 'admin';
  const [selectedId, setSelectedId] = useState(''),
    [search, setSearch] = useState(''),
    [draft, setDraft] = useState(''),
    [department, setDepartment] = useState(''),
    [attendanceFilter, setAttendanceFilter] = useState('all'),
    [page, setPage] = useState(1),
    [stationSelections, setStationSelections] = useState<Record<string, string>>({}),
    [scanner, setScanner] = useState('');
  const [editor, setEditor] = useState<ParticipantSummary | 'new' | null>(null),
    [importing, setImporting] = useState(false),
    [assigning, setAssigning] = useState(false),
    [credentials, setCredentials] = useState<ParticipantSummary | null>(null),
    [history, setHistory] = useState<ParticipantSummary | null>(null),
    [stationsOpen, setStationsOpen] = useState(false),
    [removing, setRemoving] = useState<ParticipantSummary | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const event =
      events.data?.items.find((e) => e.id === selectedId) ??
      events.data?.items.find((e) => e.status === 'active') ??
      events.data?.items[0],
    readOnly = event?.status === 'archived';
  const connected = useEventConnection(event?.status === 'active' ? event.code : undefined);
  const stations = useQuery({
      queryKey: ['stations', event?.id],
      enabled: !!event && (attendance || station),
      queryFn: () => api<{ items: Station[] }>(`/attendance/${event!.id}/stations`),
    }),
    stats = useQuery({
      queryKey: ['attendance-stats', event?.id],
      enabled: !!event && (attendance || station),
      queryFn: () => api<{ total: number; present: number }>(`/attendance/${event!.id}/stats`),
      refetchInterval: 15000,
    });
  const selectedStation = event ? (stationSelections[event.id] ?? '') : '';
  const stationId =
    stations.data?.items.find((s) => s.id === selectedStation && s.active)?.id ?? '';
  const query = useQuery({
    queryKey: ['participants', event?.id, search, department, attendanceFilter, page],
    enabled: !!event,
    queryFn: () =>
      api<{ items: ParticipantSummary[]; total: number; pageSize: number }>(
        `/participants?${new URLSearchParams({ eventId: event!.id, search, department, page: String(page), attendance: attendanceFilter })}`,
      ),
  });
  async function checkIn(participantId?: string) {
    if (!event) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      let token = scanner.trim();
      if (!participantId && token.includes('://')) {
        const link = new URL(token);
        if (link.pathname !== `/attendance/${event.code}`)
          throw new Error('This QR link belongs to another event.');
        token = new URLSearchParams(link.hash.slice(1)).get('token') ?? '';
      }
      const result = await api<AttendanceResult>(`/attendance/${event.id}/check-in`, {
        method: 'POST',
        body: JSON.stringify(participantId ? { participantId, stationId } : { token, stationId }),
      });
      setMessage(
        result.alreadyCheckedIn
          ? 'Already checked in. No duplicate record was added.'
          : 'Checked in successfully.',
      );
      setScanner('');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    if (!event || !removing) return;
    setPending(true);
    setError('');
    try {
      await api(`/participants/${removing.id}/assignment`, {
        method: 'DELETE',
        body: JSON.stringify({ eventId: event.id }),
      });
      await refresh();
      setRemoving(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (events.isPending) return <Loading />;
  if (events.error) return <ErrorState error={events.error} />;
  const title = station ? 'Registration station' : attendance ? 'Attendance' : 'Participants';
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          {(attendance || station) && <p>A warm welcome, one guest at a time.</p>}
        </div>
        {isAdmin && !attendance && !station && !readOnly && event && (
          <div className="inline-actions wrap">
            <Button variant="outline" onClick={() => setAssigning(true)}>
              <UserPlus size={15} />
              Assign existing
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <Upload size={15} />
              Import
            </Button>
            <Button onClick={() => setEditor('new')}>
              <Plus size={15} />
              Add participant
            </Button>
          </div>
        )}
      </div>
      {!event ? (
        <Empty title="No events yet">Create an event to start adding participants.</Empty>
      ) : (
        <>
          <div className="event-selection">
            <label>
              Event
              <select
                value={event.id}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setPage(1);
                  setError('');
                  setMessage('');
                  setScanner('');
                }}
              >
                {events.data.items.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {e.status}
                  </option>
                ))}
              </select>
            </label>
            {event.status === 'active' && (
              <span className={`connection ${connected ? 'connected' : ''}`}>
                <span />
                {connected ? 'Live updates connected' : 'Reconnecting…'}
              </span>
            )}
            {readOnly && <span className="phase-tag">Archived · Read only</span>}
          </div>
          {(attendance || station) && (
            <section className="panel station-console">
              <div className="station-progress">
                <div>
                  <strong>{stats.data?.present ?? '…'}</strong>
                  <span>of {stats.data?.total ?? '…'} guests checked in</span>
                </div>
                <div className="progress-track">
                  <span
                    style={{
                      width: `${stats.data?.total ? (stats.data.present / stats.data.total) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
              <div className="station-controls">
                <label>
                  Registration station
                  <select
                    value={stationId}
                    onChange={(e) =>
                      setStationSelections({ ...stationSelections, [event.id]: e.target.value })
                    }
                  >
                    <option value="">Select your station</option>
                    {stations.data?.items
                      .filter((s) => s.active)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
                {isAdmin && !readOnly && (
                  <Button variant="outline" onClick={() => setStationsOpen(true)}>
                    Manage stations
                  </Button>
                )}
                <form
                  className="scanner-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void checkIn();
                  }}
                >
                  <label>
                    Keyboard QR scanner
                    <input
                      aria-label="Keyboard QR scanner"
                      value={scanner}
                      onChange={(e) => setScanner(e.target.value)}
                      autoComplete="off"
                      placeholder="Scan a private QR link or token, then Enter"
                      disabled={readOnly}
                    />
                  </label>
                  <Button
                    disabled={
                      pending ||
                      !stationId ||
                      !scanner ||
                      !event.registrationOpen ||
                      event.status !== 'active'
                    }
                  >
                    Check in QR
                  </Button>
                </form>
              </div>
              {(!event.registrationOpen || event.status !== 'active') && (
                <p className="notice">
                  Registration is closed for this event. An administrator can open the active event
                  from Events.
                </p>
              )}
              {stations.error && (
                <p className="form-error" role="alert">
                  {stations.error.message}
                </p>
              )}
              {stats.error && (
                <p className="form-error" role="alert">
                  Attendance totals are unavailable. {stats.error.message}
                </p>
              )}
            </section>
          )}
          {message && (
            <p className="success-message" role="status">
              {message}
            </p>
          )}
          {error && !removing && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <section className="panel">
            <div className="directory-toolbar">
              <form
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  setSearch(draft);
                  setPage(1);
                }}
              >
                <div className="search-input">
                  <Search size={17} />
                  <input
                    aria-label="Search by name or employee ID"
                    placeholder="Search name or employee ID…"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={100}
                  />
                </div>
                <Button variant="outline">Search</Button>
              </form>
              <span className="muted">{query.data?.total ?? '…'} participants</span>
            </div>
            <div className="directory-filters">
              <label>
                Department
                <select
                  value={department}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All departments</option>
                  {departments.data?.items.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Attendance status
                <select
                  value={attendanceFilter}
                  onChange={(e) => {
                    setAttendanceFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Everyone</option>
                  <option value="present">Present</option>
                  <option value="absent">Absent / voided</option>
                </select>
              </label>
              {isAdmin && (attendance || station) && (
                <Button asChild variant="outline">
                  <a href={`/api/attendance/${event.id}/export?status=${attendanceFilter}`}>
                    <Download size={15} />
                    Export attendance CSV
                  </a>
                </Button>
              )}
            </div>
            {query.isPending ? (
              <Loading />
            ) : query.error ? (
              <ErrorState
                error={query.error}
                retry={() => {
                  void query.refetch();
                }}
              />
            ) : query.data.items.length ? (
              <>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>EMPLOYEE ID</th>
                        <th>PARTICIPANT</th>
                        <th>DEPARTMENT</th>
                        <th>STATUS</th>
                        <th>ATTENDANCE</th>
                        <th>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.items.map((p) => (
                        <tr key={p.id}>
                          <td className="mono">{p.employeeId ?? 'Guest'}</td>
                          <td>
                            <strong>
                              {p.firstName} {p.middleName} {p.lastName}
                            </strong>
                            <small className="table-subtext">{p.position}</small>
                          </td>
                          <td>{p.department ?? 'Guest'}</td>
                          <td>{p.status}</td>
                          <td>
                            <span className={`status-tag ${p.present ? '' : 'neutral'}`}>
                              {p.present && <Check size={12} />}{' '}
                              {p.present ? 'Present' : 'Not present'}
                            </span>
                          </td>
                          <td>
                            <div className="row-actions">
                              {(attendance || station) && !readOnly && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={
                                    pending ||
                                    p.present ||
                                    p.status !== 'active' ||
                                    !stationId ||
                                    !event.registrationOpen ||
                                    event.status !== 'active'
                                  }
                                  onClick={() => {
                                    void checkIn(p.id);
                                  }}
                                >
                                  {p.present ? 'Checked in' : 'Mark present'}
                                </Button>
                              )}
                              {isAdmin && (
                                <>
                                  {!readOnly && !attendance && !station && (
                                    <>
                                      <Button
                                        aria-label={`Edit ${p.firstName} ${p.lastName}`}
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => setEditor(p)}
                                      >
                                        <Pencil size={15} />
                                      </Button>
                                      <Button
                                        aria-label={`Credentials for ${p.firstName} ${p.lastName}`}
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => setCredentials(p)}
                                      >
                                        <KeyRound size={15} />
                                      </Button>
                                      <Button
                                        aria-label={`Remove ${p.firstName} ${p.lastName} from event`}
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => {
                                          setRemoving(p);
                                          setError('');
                                        }}
                                      >
                                        <Trash2 size={15} />
                                      </Button>
                                    </>
                                  )}
                                  <Button
                                    aria-label={`Attendance history for ${p.firstName} ${p.lastName}`}
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => setHistory(p)}
                                  >
                                    <History size={15} />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="pagination">
                  <span>
                    Page {page} of {Math.max(1, Math.ceil(query.data.total / query.data.pageSize))}
                  </span>
                  <div className="inline-actions">
                    <Button
                      aria-label="Previous page"
                      size="icon"
                      variant="outline"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                    >
                      <ChevronLeft size={17} />
                    </Button>
                    <Button
                      aria-label="Next page"
                      size="icon"
                      variant="outline"
                      disabled={page * query.data.pageSize >= query.data.total}
                      onClick={() => setPage(page + 1)}
                    >
                      <ChevronRight size={17} />
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <Empty title="No matching participants">
                Try another search or filter, or add participants to this event.
              </Empty>
            )}
          </section>
          {editor && (
            <ParticipantEditor
              eventId={event.id}
              participant={editor === 'new' ? undefined : editor}
              onClose={() => setEditor(null)}
            />
          )}{' '}
          {importing && <ImportDialog eventId={event.id} onClose={() => setImporting(false)} />}{' '}
          {assigning && <AssignDialog eventId={event.id} onClose={() => setAssigning(false)} />}{' '}
          {credentials && (
            <CredentialsDialog
              eventId={event.id}
              participant={credentials}
              onClose={() => setCredentials(null)}
            />
          )}{' '}
          {history && (
            <HistoryDialog
              eventId={event.id}
              participant={history}
              onClose={() => setHistory(null)}
              readOnly={readOnly}
            />
          )}{' '}
          {stationsOpen && (
            <StationsDialog eventId={event.id} onClose={() => setStationsOpen(false)} />
          )}{' '}
          {removing && (
            <Modal title="Remove participant from this event?" onClose={() => setRemoving(null)}>
              <div className="editor-form">
                <p>
                  This removes the event assignment for{' '}
                  <strong>
                    {removing.firstName} {removing.lastName}
                  </strong>
                  . The master profile is retained. Participants with attendance or raffle history
                  must be deactivated instead.
                </p>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="modal-actions">
                  <Button variant="outline" onClick={() => setRemoving(null)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      void remove();
                    }}
                    disabled={pending}
                  >
                    {pending ? 'Removing…' : 'Remove assignment'}
                  </Button>
                </div>
              </div>
            </Modal>
          )}
        </>
      )}
    </>
  );
}
