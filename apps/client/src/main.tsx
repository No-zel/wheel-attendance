import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Role } from '@wheel/shared';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/playfair-display/latin-400.css';
import '@fontsource/playfair-display/latin-500.css';
import '@fontsource/playfair-display/latin-400-italic.css';
import './styles/index.css';
import { AuthProvider, useAuth, useLogout } from './hooks/useAuth';
import { Login, homeFor } from './pages/Login';
import { AdminLayout } from './layouts/AdminLayout';
import { Overview } from './pages/Overview';
import { Events } from './features/events/EventsWorkspace';
import { AttendanceWorkspace } from './features/attendance/AttendanceWorkspace';
import { Prizes } from './features/prizes/PrizesWorkspace';
import { WheelWorkspace } from './features/raffle/WheelWorkspace';
import { NamePickerWorkspace } from './features/name-picker/NamePickerWorkspace';
import {
  QuestionGameWorkspace,
  QuestionGameProjector,
} from './features/question-game/QuestionGame';
import { BingoWorkspace, BingoProjector } from './features/bingo/Bingo';
import { JudgingWorkspace, JudgePhone, JudgingProjector } from './features/judging/Judging';
import { AudienceVotePhone } from './features/judging/AudienceVoting';
import { WinnersWorkspace } from './features/raffle/WinnersWorkspace';
import { Settings } from './pages/Settings';
import { Planned } from './pages/Planned';
import { PublicEvent } from './pages/PublicEvent';
import { PresentationPage } from './features/presentation/PresentationPage';
import {
  ChristmasWelcomeProjector,
  ChristmasWelcomeWorkspace,
} from './features/presentation/ChristmasWelcome';
import { ErrorState, Loading } from './components/Feedback';
import { Button } from './components/ui/button';
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15000 } } });
function Protected({ roles }: { roles: Role[] }) {
  const auth = useAuth();
  if (auth.loading) return <Loading />;
  if (auth.error) return <ErrorState error={auth.error} retry={auth.refresh} />;
  if (!auth.user) return <Navigate to="/login" replace />;
  if (!roles.includes(auth.user.role)) return <Navigate to={homeFor(auth.user)} replace />;
  return <Outlet />;
}
function StaffLayout() {
  const auth = useAuth();
  const logout = useLogout();
  const [error, setError] = React.useState('');
  return (
    <div className="staff-layout">
      <header>
        <Link
          to={
            auth.user?.role === 'admin'
              ? '/admin'
              : auth.user?.role === 'raffle_operator'
                ? '/operator'
                : '/station'
          }
        >
          Wheel-attendance <span>Event team</span>
        </Link>
        <Button
          variant="outline"
          onClick={() => {
            void logout().catch((e: Error) => setError(e.message));
          }}
        >
          Sign out
        </Button>
      </header>
      {error && <p role="alert">{error}</p>}
      <main>
        <Outlet />
      </main>
    </div>
  );
}
function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />
      <Route element={<Protected roles={['admin']} />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Overview />} />
          <Route path="events" element={<Events />} />
          <Route path="participants" element={<Navigate to="/admin/attendance" replace />} />
          <Route path="attendance" element={<AttendanceWorkspace />} />
          <Route path="welcome" element={<ChristmasWelcomeWorkspace />} />
          <Route path="prizes" element={<Prizes />} />
          <Route path="wheel" element={<WheelWorkspace />} />
          <Route path="name-picker" element={<NamePickerWorkspace />} />
          <Route path="question-game" element={<QuestionGameWorkspace />} />
          <Route path="bingo" element={<BingoWorkspace />} />
          <Route path="judging" element={<JudgingWorkspace />} />
          <Route path="winners" element={<WinnersWorkspace />} />
          <Route path="reports" element={<Planned feature="reports" />} />
          <Route path="settings" element={<Settings />} />
        </Route>
      </Route>
      <Route element={<Protected roles={['admin', 'registration_staff']} />}>
        <Route path="/display/welcome/:eventId" element={<ChristmasWelcomeProjector />} />
        <Route element={<StaffLayout />}>
          <Route path="/station" element={<AttendanceWorkspace station />} />
        </Route>
      </Route>
      <Route element={<Protected roles={['raffle_operator']} />}>
        <Route element={<StaffLayout />}>
          <Route path="/operator" element={<WheelWorkspace />} />
          <Route path="/operator/winners" element={<WinnersWorkspace />} />
          <Route path="/operator/prizes" element={<Prizes />} />
        </Route>
      </Route>
      <Route path="/attendance/:eventCode" element={<PublicEvent />} />
      <Route path="/display/:eventCode" element={<PresentationPage />} />
      <Route path="/display/name-picker/:eventCode" element={<PresentationPage namePicker />} />
      <Route path="/display/question-game/:eventCode" element={<QuestionGameProjector />} />
      <Route path="/display/bingo/:eventCode" element={<BingoProjector />} />
      <Route path="/display/judging" element={<JudgingProjector />} />
      <Route path="/display/judging/:eventCode" element={<JudgingProjector />} />
      <Route path="/judge" element={<JudgePhone />} />
      <Route path="/vote" element={<AudienceVotePhone />} />
      <Route path="/vote/:eventCode" element={<AudienceVotePhone />} />
      <Route
        path="*"
        element={
          <div className="empty">
            <h1>Page not found</h1>
            <Link to="/">Return to workspace</Link>
          </div>
        }
      />
    </Routes>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
