import { useQuery } from '@tanstack/react-query';
import { Database, LockKeyhole, Network } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
export function Settings() {
  const { user } = useAuth();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api<{ database: string }>('/health'),
    refetchInterval: 30000,
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">WORKSPACE DETAILS</span>
          <h1>Settings</h1>
          <p>Your account and local connection.</p>
        </div>
      </div>
      <div className="settings-grid">
        <section className="panel settings-card">
          <LockKeyhole size={22} />
          <h2>Your session</h2>
          <dl>
            <dt>Name</dt>
            <dd>{user?.name}</dd>
            <dt>Email</dt>
            <dd>{user?.email}</dd>
            <dt>Role</dt>
            <dd>{user?.role.replaceAll('_', ' ')}</dd>
            <dt>Session lifetime</dt>
            <dd>8 hours</dd>
          </dl>
          <p className="muted">Contact your server administrator to update account details.</p>
        </section>
        <section className="panel settings-card">
          <Database size={22} />
          <h2>Local infrastructure</h2>
          <dl>
            <dt>PostgreSQL</dt>
            <dd>
              {health.isPending
                ? 'Checking…'
                : health.error
                  ? 'Unavailable'
                  : health.data?.database}
            </dd>
            <dt>Application origin</dt>
            <dd className="break-all">{window.location.origin}</dd>
            <dt>Event timezone</dt>
            <dd>Asia/Manila (UTC+8)</dd>
            <dt>Runtime assets</dt>
            <dd>Hosted locally</dd>
          </dl>
          <p className="muted">
            <Network size={14} /> Deployment and backup instructions are in the project README.
          </p>
        </section>
      </div>
    </>
  );
}
