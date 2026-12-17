import { useId, useRef } from 'react';
import { QrCode, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useAttendanceQr } from '../attendance/useAttendanceQr';
export function AttendanceQr({
  code,
  open,
  buttonLabel = 'Attendance QR',
}: {
  code: string;
  open: boolean;
  buttonLabel?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const linkId = useId();
  const { url, image } = useAttendanceQr(code);
  return (
    <>
      <Button variant="outline" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <QrCode size={16} />
        {buttonLabel}
      </Button>
      <dialog ref={dialog} className="qr-dialog" aria-labelledby={titleId}>
        <div className="panel-heading">
          <h2 id={titleId}>Attendance registration</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close QR code"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </Button>
        </div>
        <p className="muted">Scan with your phone to open registration.</p>
        {image ? (
          <img src={image} alt="QR code for the event attendance page" width="240" height="240" />
        ) : image === null ? (
          <p role="status">The QR code is unavailable. Use the attendance link.</p>
        ) : (
          <p>Generating QR code…</p>
        )}
        <label htmlFor={linkId}>Attendance link</label>
        <input id={linkId} value={url} readOnly onFocus={(e) => e.target.select()} />
        {open && (
          <div className="inline-actions">
            <Button asChild>
              <a href={url} target="_blank" rel="noreferrer">
                Open registration
              </a>
            </Button>
          </div>
        )}
        <p className="notice">
          {open
            ? 'Guests register with their name, department and photo. Attendance is saved immediately.'
            : 'Self-registration is currently unavailable.'}{' '}
          Use the server’s LAN address when sharing with other devices.
        </p>
      </dialog>
    </>
  );
}
