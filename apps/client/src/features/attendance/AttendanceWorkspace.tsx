import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, History, Plus, Search, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import type { AttendanceEntry } from '@wheel/shared';
import { useEvents } from '../../hooks/useEvents';
import { useDepartments } from '../../hooks/useDepartments';
import { useAuth } from '../../hooks/useAuth';
import { useEventConnection } from '../../hooks/useEventConnection';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { api, ApiError } from '../../services/api';
import { eventDate } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { Loading, ErrorState, Empty } from '../../components/Feedback';
import { RegistrationForm } from './RegistrationForm';
import { HistoryDialog } from './HistoryDialog';
import { AttendanceQr } from '../overview/AttendanceQr';
import { ImportDialog } from '../participants/ImportDialog';

export function AttendanceWorkspace({ station = false }: { station?: boolean }) {
  const events = useEvents(),
    departments = useDepartments(),
    auth = useAuth(),
    refresh = useWorkspaceRefresh();
  const [eventId, setEventId] = useState(''),
    [search, setSearch] = useState(''),
    [draft, setDraft] = useState(''),
    [department, setDepartment] = useState(''),
    [status, setStatus] = useState('all'),
    [page, setPage] = useState(1),
    [registering, setRegistering] = useState(false),
    [importing, setImporting] = useState(false),
    [history, setHistory] = useState<AttendanceEntry | null>(null);
  const event =
      events.data?.items.find((item) => item.id === eventId) ??
      events.data?.items.find((item) => item.status === 'active') ??
      events.data?.items[0],
    isAdmin = auth.user?.role === 'admin',
    connected = useEventConnection(event?.status === 'active' ? event.code : undefined);
  const query = useQuery({
    queryKey: ['attendance-entries', event?.id, search, department, status, page],
    enabled: !!event,
    queryFn: () =>
      api<{ items: AttendanceEntry[]; total: number; pageSize: number }>(
        `/attendance/${event!.id}/entries?${new URLSearchParams({ search, department, status, page: String(page) })}`,
      ),
    refetchInterval: 15000,
  });
  if (events.isPending) return <Loading />;
  const accessDenied = events.error instanceof ApiError && [401, 403].includes(events.error.status);
  if (events.error && (!events.data || !registering || accessDenied))
    return <ErrorState error={events.error} />;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{station ? 'Registration station' : 'Attendance'}</h1>
          <p>Registration and check-in, saved together.</p>
        </div>
        {event && (
          <div className="inline-actions wrap">
            <AttendanceQr
              key={event.id}
              code={event.code}
              open={event.status === 'active' && event.registrationOpen && event.selfServiceEnabled}
              buttonLabel="Show registration QR code"
            />
            {isAdmin && (
              <>
                <Button
                  variant="outline"
                  disabled={event.status === 'archived'}
                  onClick={() => setImporting(true)}
                >
                  <Upload size={16} />
                  Import roster
                </Button>
                <Button
                  disabled={event.status !== 'active' || !event.registrationOpen}
                  onClick={() => setRegistering(true)}
                >
                  <Plus size={16} />
                  Register attendance
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {!event ? (
        <Empty title="No events yet">Create an event to start registration.</Empty>
      ) : (
        <>
          <div className="event-selection">
            <label>
              Event
              <select
                value={event.id}
                onChange={(e) => {
                  setEventId(e.target.value);
                  setPage(1);
                  setRegistering(false);
                  setImporting(false);
                  setHistory(null);
                }}
              >
                {events.data.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.status}
                  </option>
                ))}
              </select>
            </label>
            {event.status === 'active' && (
              <span className={`connection ${connected ? 'connected' : ''}`}>
                <span />
                {connected ? 'Live attendance connected' : 'Reconnecting…'}
              </span>
            )}
            {event.status === 'archived' && <span className="phase-tag">Archived · Read only</span>}
          </div>
          {(event.status !== 'active' || !event.registrationOpen) && (
            <p className="notice">
              Registration is closed. An administrator can open registration for the active event in
              Events.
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
                    aria-label="Search attendance by name"
                    placeholder="Search name…"
                    maxLength={100}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                </div>
                <Button variant="outline">Search</Button>
              </form>
              <span className="muted">{query.data?.total ?? '…'} attendance records</span>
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
                  {departments.data?.items.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Attendance status
                <select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">All records</option>
                  <option value="present">Present</option>
                  <option value="voided">Voided</option>
                </select>
              </label>
              {isAdmin && (
                <Button asChild variant="outline">
                  <a href={`/api/attendance/${event.id}/export?recordedOnly=true&status=${status}`}>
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
                        <th>PHOTO</th>
                        <th>NAME</th>
                        <th>DEPARTMENT</th>
                        <th>GROUP</th>
                        <th>CHECKED IN</th>
                        <th>REGISTRATION</th>
                        <th>STATUS</th>
                        <th>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.items.map((item) => (
                        <tr key={item.attendanceId}>
                          <td>
                            {item.photoUrl ? (
                              <a
                                href={item.photoUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`View photo of ${item.name}`}
                              >
                                <img
                                  className="attendance-photo"
                                  src={item.photoUrl}
                                  alt={`Photo of ${item.name}`}
                                  loading="lazy"
                                />
                              </a>
                            ) : (
                              <span className="muted">No photo</span>
                            )}
                          </td>
                          <td>
                            <strong>{item.name}</strong>
                          </td>
                          <td>{item.department ?? '—'}</td>
                          <td>{item.group ?? '—'}</td>
                          <td>
                            {eventDate(item.checkedInAt, { hour: 'numeric', minute: '2-digit' })}
                          </td>
                          <td>
                            {item.method === 'self_service' ? 'Self-registration' : 'Event team'}
                          </td>
                          <td>
                            <span
                              className={`status-tag ${item.status === 'present' ? '' : 'neutral'}`}
                            >
                              {item.status === 'present' ? 'Present' : 'Voided'}
                            </span>
                          </td>
                          <td>
                            {isAdmin && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Attendance history for ${item.name}`}
                                onClick={() => setHistory(item)}
                              >
                                <History size={16} />
                              </Button>
                            )}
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
              <Empty title="No attendance records">
                Guests appear here as soon as they register.
              </Empty>
            )}
          </section>
          {registering && (
            <Modal title="Register attendance" onClose={() => setRegistering(false)}>
              {events.error && <p role="status">Connection interrupted. Reconnecting…</p>}
              <RegistrationForm
                eventId={event.id}
                onSuccess={async () => {
                  await refresh();
                  setRegistering(false);
                }}
              />
            </Modal>
          )}
          {importing && <ImportDialog eventId={event.id} onClose={() => setImporting(false)} />}
          {history && (
            <HistoryDialog
              eventId={event.id}
              participant={{ id: history.id, firstName: history.name, lastName: '' }}
              onClose={() => setHistory(null)}
              readOnly={event.status === 'archived'}
            />
          )}
        </>
      )}
    </>
  );
}
