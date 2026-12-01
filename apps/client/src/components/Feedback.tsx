import { AlertCircle, LoaderCircle } from 'lucide-react';
import { Button } from './ui/button';
export function Loading() {
  return (
    <div className="feedback" role="status">
      <LoaderCircle className="animate-spin" size={20} /> Loading event data…
    </div>
  );
}
export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="feedback error" role="alert">
      <AlertCircle size={22} />
      <div>
        <strong>Unable to load this view</strong>
        <p>{error.message}</p>
        {retry && (
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
export function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}
