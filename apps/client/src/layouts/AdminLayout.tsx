import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  CalendarDays,
  ChartNoAxesCombined,
  CircleHelp,
  ClipboardCheck,
  Gift,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Settings,
  Sparkles,
  Trophy,
  X,
  Disc3,
  UsersRound,
  Grid3X3,
} from 'lucide-react';
import { useAuth, useLogout } from '../hooks/useAuth';
import { Button } from '../components/ui/button';
import { useEvents } from '../hooks/useEvents';
const navigation = [
  ['Overview', '/admin', LayoutDashboard],
  ['Events', '/admin/events', CalendarDays],
  ['Attendance', '/admin/attendance', ClipboardCheck],
  ['Christmas Welcome', '/admin/welcome', Sparkles],
  ['Wheel Picker', '/admin/wheel', Disc3],
  ['Name Picker', '/admin/name-picker', UsersRound],
  ['Question Game', '/admin/question-game', CircleHelp],
  ['Bingo', '/admin/bingo', Grid3X3],
  ['Dance Judging', '/admin/judging', ClipboardCheck],
  ['Prizes', '/admin/prizes', Gift],
  ['Winners', '/admin/winners', Trophy],
  ['Reports', '/admin/reports', ChartNoAxesCombined],
  ['Settings', '/admin/settings', Settings],
] as const;
export function AdminLayout() {
  const events = useEvents();
  const current = events.data?.items.find((e) => e.status === 'active');
  const { user } = useAuth();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="app-shell" data-theme={current?.theme ?? 'christmas'}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {open && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={`sidebar ${open ? 'is-open' : ''}`}>
        <button
          className="mobile-close"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        >
          <X />
        </button>
        <div className="sidebar-event">
          <Sparkles size={15} />
          <div>
            {current?.theme === 'classic' ? 'Classic Edition' : 'Christmas Edition'}
            <span>Gather. Celebrate. Remember.</span>
          </div>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          {navigation.map(([label, to, Icon]) => (
            <NavLink key={to} end={to === '/admin'} to={to} onClick={() => setOpen(false)}>
              <Icon size={18} />
              {label}
              {label === 'Wheel Picker' && <span className="nav-dot" />}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link to="/station" onClick={() => setOpen(false)}>
            <ClipboardCheck size={17} /> Registration station
          </Link>
          <Link to="/admin/settings">
            <CircleHelp size={17} /> Local network workspace
          </Link>
          <div className="sidebar-profile">
            <span className="avatar">{user?.name.charAt(0)}</span>
            <div>
              <strong>{user?.name}</strong>
              <small>Administrator</small>
            </div>
            <button
              aria-label="Sign out"
              onClick={() => {
                void logout().catch((e: Error) => setError(e.message));
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </div>
      </aside>
      <div className="workspace">
        <main id="main" className="main-content">
          <Button
            variant="ghost"
            size="icon"
            className="mobile-menu"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </Button>
          <Outlet />
        </main>
        <footer className="workspace-footer">
          <span>
            Wheel-attendance <span className="footer-dot">·</span> Made for moments together
          </span>
          <span>
            <Monitor size={13} /> Private LAN workspace
          </span>
        </footer>
      </div>
    </div>
  );
}
