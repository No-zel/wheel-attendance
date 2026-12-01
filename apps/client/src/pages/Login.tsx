import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Gift, LockKeyhole, Sparkles } from 'lucide-react';
import type { User } from '@wheel/shared';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import { Button } from '../components/ui/button';
import { Loading, ErrorState } from '../components/Feedback';
export const homeFor = (user: User) =>
  user.role === 'admin' ? '/admin' : user.role === 'registration_staff' ? '/station' : '/operator';
export function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  if (auth.loading) return <Loading />;
  if (auth.error) return <ErrorState error={auth.error} retry={auth.refresh} />;
  if (auth.user) return <Navigate to={homeFor(auth.user)} replace />;
  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(e.currentTarget);
    try {
      const result = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      });
      client.setQueryData(['auth'], result.user);
      navigate(homeFor(result.user), { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="login-page">
      <section className="login-story">
        <div className="login-wordmark">
          <Gift size={27} /> Wheel-attendance
        </div>
        <div className="login-story-content">
          <span className="eyebrow gold">
            <Sparkles size={15} /> CHRISTMAS EDITION
          </span>
          <h1>
            Good company.
            <br />
            Great memories.
            <br />
            <em>A little magic.</em>
          </h1>
          <p>
            Every guest welcomed.
            <br />
            Every celebration remembered.
          </p>
          <div className="story-rule" />
        </div>
        <span className="login-footnote">YOUR PEOPLE. YOUR EVENT. ALL TOGETHER.</span>
      </section>
      <section className="login-form-wrap">
        <form
          className="login-form"
          onSubmit={(e) => {
            void submit(e);
          }}
        >
          <span className="section-kicker">THE EVENT CONSOLE</span>
          <h2>Welcome back.</h2>
          <p className="muted">Sign in to bring your event together.</p>
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            placeholder="you@your-organization.com"
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={256}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button className="login-submit" disabled={pending} type="submit">
            {pending ? 'Signing in…' : 'Sign in to workspace'}
            <ArrowRight size={17} />
          </Button>
          <div className="login-security">
            <LockKeyhole size={15} />
            <span>
              Private access for your event team.
              <br />
              Contact your administrator for an account.
            </span>
          </div>
        </form>
        <p className="login-local">Built for your local network. Ready for your celebration.</p>
      </section>
    </div>
  );
}
