import { Disc3, FileChartColumn, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/button';
const plans = {
  wheel: {
    title: 'Wheel Picker',
    phase: 'Phase 3',
    Icon: Disc3,
    text: 'The raffle engine comes next: server-selected winners, immutable participant snapshots, synchronized Canvas animation, winner confirmation and audited redraws.',
  },
  winners: {
    title: 'Winners',
    phase: 'Phase 3',
    Icon: Trophy,
    text: 'Confirmed winners, prize claims and preserved redraw history will appear here after the transaction-safe raffle engine is implemented.',
  },
  reports: {
    title: 'Reports',
    phase: 'Phase 5',
    Icon: FileChartColumn,
    text: 'Attendance CSV exports are available from the Attendance page. Participant master lists, winners, prize distribution and unclaimed-prize reports follow in Phase 5, with printable and PDF reports afterward.',
  },
};
export function Planned({ feature }: { feature: keyof typeof plans }) {
  const { title, phase, Icon, text } = plans[feature];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">UPCOMING CAPABILITY</span>
          <h1>{title}</h1>
        </div>
        <span className="phase-tag">{phase}</span>
      </div>
      <section className="panel planned-panel">
        <span className="planned-icon">
          <Icon size={34} strokeWidth={1.4} />
        </span>
        <h2>A considered foundation. More to come.</h2>
        <p>{text}</p>
        <p className="muted">
          Event and attendance management are ready. The next phase adds raffle operations.
        </p>
        <Button asChild variant="outline">
          <Link to={feature === 'reports' ? '/admin/attendance' : '/admin'}>
            {feature === 'reports' ? 'Open attendance exports' : 'Return to overview'}
          </Link>
        </Button>
      </section>
    </>
  );
}
