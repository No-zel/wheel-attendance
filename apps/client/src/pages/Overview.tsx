import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowDownToLine,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardCheck,
  Gift,
  MapPin,
  Monitor,
  Radio,
  Sparkles,
  Ticket,
  Trophy,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import type { Overview as OverviewData } from '@wheel/shared';
import { api } from '../services/api';
import { eventDate } from '../lib/utils';
import { useEventConnection } from '../hooks/useEventConnection';
import { Button } from '../components/ui/button';
import { Loading, ErrorState, Empty } from '../components/Feedback';
import { AttendanceQr } from '../features/overview/AttendanceQr';
export function Overview() {
  const query = useQuery({
    queryKey: ['overview'],
    queryFn: () => api<OverviewData>('/admin/overview'),
    refetchInterval: 30000,
  });
  const connected = useEventConnection(query.data?.event?.code);
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
    );
  const { event, stats, recentAttendance, recentWinners, departments } = query.data;
  if (!event)
    return (
      <Empty title="Your next celebration starts here">
        No active event. Run the development seed on a new database, or configure an event in the
        next implementation phase.
      </Empty>
    );
  const rate = stats.participants ? Math.round((stats.present / stats.participants) * 100) : 0;
  const metrics = [
    {
      label: 'Total participants',
      value: stats.participants,
      Icon: Users,
      detail: 'Assigned to this event',
      tone: 'burgundy',
    },
    {
      label: 'Checked in',
      value: stats.present,
      Icon: UserCheck,
      detail: `${rate}% attendance so far`,
      tone: 'green',
    },
    {
      label: 'Not yet arrived',
      value: stats.absent,
      Icon: UserX,
      detail: 'A warm welcome awaits',
      tone: 'neutral',
    },
    {
      label: 'Raffle eligible',
      value: stats.eligible,
      Icon: Ticket,
      detail: 'Based on current event rules',
      tone: 'gold',
    },
  ];
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="page-heading">
        <div>
          <div className="breadcrumb">
            Workspace <ChevronRight size={13} /> Overview
          </div>
          <h1>Event overview</h1>
          <p>A little planning. A memorable celebration.</p>
        </div>
        <span className={`connection ${connected ? 'connected' : ''}`}>
          <span />
          {connected ? 'Live · Server connected' : 'Connecting to live updates…'}
        </span>
      </div>
      <section className="event-banner">
        <div className="banner-content">
          <span className="eyebrow gold">
            <Sparkles size={14} /> THE SEASON OF TOGETHERNESS
          </span>
          <h2>{event.name}</h2>
          <div className="event-meta">
            <span>
              <CalendarDays size={14} />
              {eventDate(event.startsAt)}
            </span>
            <span>
              <MapPin size={14} />
              {event.venue}
            </span>
            <span className="event-status">
              <span />
              Active event
            </span>
          </div>
        </div>
        <div className="banner-ornament" aria-hidden="true">
          <span className="ornament-line" />
          <div className="ornament-ball">
            <Sparkles size={32} />
          </div>
          <span className="ornament-star">✧</span>
        </div>
        <Button asChild className="banner-button" variant="outline">
          <Link to="/admin/events">
            View event
            <ArrowRight size={15} />
          </Link>
        </Button>
      </section>
      <div className="section-row">
        <h2>At a glance</h2>
        <span>Live event numbers</span>
      </div>
      <section className="metrics-grid" aria-label="Event statistics">
        {metrics.map(({ label, value, Icon, detail, tone }) => (
          <div className="metric-card" key={label}>
            <div className="metric-top">
              <span>{label}</span>
              <span className={`metric-icon ${tone}`}>
                <Icon size={18} />
              </span>
            </div>
            <strong>{value.toLocaleString()}</strong>
            <p>
              {tone === 'green' && <span className="tiny-dot" />}
              {detail}
            </p>
          </div>
        ))}
      </section>
      <div className="dashboard-grid">
        <div className="dashboard-main">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>
                  Recent check-ins <span className="live-pill">LIVE</span>
                </h2>
                <p>The latest arrivals, all in one place.</p>
              </div>
              <Link className="text-link" to="/admin/attendance">
                View all
                <ArrowRight size={14} />
              </Link>
            </div>
            {recentAttendance.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>PARTICIPANT</th>
                      <th>DEPARTMENT</th>
                      <th>CHECK-IN TIME</th>
                      <th>STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentAttendance.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <div className="person-cell">
                            <span className="person-avatar">
                              {row.name
                                .split(' ')
                                .slice(0, 2)
                                .map((p) => p[0])
                                .join('')}
                            </span>
                            <div>
                              <strong>{row.name}</strong>
                              <small>
                                {row.station ??
                                  (row.method === 'self_service'
                                    ? 'Self-service'
                                    : 'Registration staff')}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>{row.department ?? 'Guest'}</td>
                        <td className="time-cell">
                          {eventDate(row.checkedInAt, {
                            month: undefined,
                            day: undefined,
                            year: undefined,
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td>
                          <span className="status-tag">
                            <Check size={12} />
                            Present
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="The welcome desk is ready">
                Check-ins will appear here once attendance begins.
              </Empty>
            )}
            <div className="panel-footer">
              <span>
                <span className="tiny-dot" /> {stats.present} guests welcomed
              </span>
              <span>Times shown in Asia/Manila</span>
            </div>
          </section>
          <section className="panel department-panel">
            <div className="panel-heading">
              <div>
                <h2>Attendance by department</h2>
                <p>A quick look at who’s here.</p>
              </div>
              <span className="subtle-icon">
                <Users size={18} />
              </span>
            </div>
            <div className="department-grid">
              {departments.map((d) => (
                <div className="department" key={d.name}>
                  <div>
                    <span>{d.name}</span>
                    <strong>
                      {d.present}
                      <small> / {d.total}</small>
                    </strong>
                  </div>
                  <div className="progress-track">
                    <span style={{ width: `${d.total ? (d.present / d.total) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="dashboard-aside">
          <section className="panel celebration-panel">
            <div className="panel-heading">
              <h2>
                <Gift size={17} /> A little Christmas luck
              </h2>
            </div>
            <div className="prize-summary">
              <div>
                <strong>{stats.prizes}</strong>
                <span>Total prize units</span>
              </div>
              <div>
                <strong>{stats.claimed}</strong>
                <span>Claimed prizes</span>
              </div>
            </div>
            <div className="raffle-note">
              <Sparkles size={17} />
              <p>{stats.eligible} guests meet the event’s current raffle rules.</p>
            </div>
            <Button asChild>
              <Link to="/admin/prizes">
                Explore the prize list
                <ArrowRight size={15} />
              </Link>
            </Button>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>Event shortcuts</h2>
            </div>
            <div className="quick-actions">
              <Link to="/station">
                <span>
                  <ClipboardCheck size={17} />
                  Registration station
                </span>
                <ChevronRight size={15} />
              </Link>
              <a href={`/display/${event.code}`} target="_blank" rel="noreferrer">
                <span>
                  <Monitor size={17} />
                  Open event display
                </span>
                <ChevronRight size={15} />
              </a>
              <Link to="/admin/reports">
                <span>
                  <ArrowDownToLine size={17} />
                  Reports & exports
                </span>
                <ChevronRight size={15} />
              </Link>
            </div>
            <div className="qr-action">
              <AttendanceQr
                code={event.code}
                open={
                  event.status === 'active' && event.registrationOpen && event.selfServiceEnabled
                }
              />
            </div>
          </section>
          <section className="panel winners-panel">
            <div className="panel-heading">
              <h2>Winner’s circle</h2>
              <Trophy size={17} />
            </div>
            {recentWinners.length ? (
              recentWinners.map((winner) => (
                <div className="winner-row" key={winner.id}>
                  <strong>{winner.name}</strong>
                  <span>{winner.prize}</span>
                </div>
              ))
            ) : (
              <div className="winner-empty">
                <span>
                  <Trophy size={23} />
                </span>
                <strong>The best surprises are ahead.</strong>
                <p>
                  Confirmed winners will appear here
                  <br />
                  when the raffle gets underway.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
      <div className="dashboard-note">
        <Radio size={14} />
        <span>Your event, in sync. Live updates reconnect automatically.</span>
      </div>
    </motion.div>
  );
}
