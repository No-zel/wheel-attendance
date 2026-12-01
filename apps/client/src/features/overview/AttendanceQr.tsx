import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
export function AttendanceQr({ code, open }: { code: string; open: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState('');
  const url = `${window.location.origin}/attendance/${encodeURIComponent(code)}`;
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: { dark: '#561c24', light: '#fffcf7' },
    })
      .then((value) => {
        if (active) setImage(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <>
      <Button variant="outline" onClick={() => dialog.current?.showModal()}>
        <QrCode size={16} />
        Attendance QR
      </Button>
      <dialog ref={dialog} className="qr-dialog" aria-labelledby="qr-title">
        <div className="panel-heading">
          <h2 id="qr-title">Welcome your guests</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close QR code"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </Button>
        </div>
        <p className="muted">Scan to open the event attendance page.</p>
        {image ? (
          <img src={image} alt="QR code for the event attendance page" width="240" height="240" />
        ) : (
          <p>Generating QR code…</p>
        )}
        <label htmlFor="attendance-link">Attendance link</label>
        <input id="attendance-link" value={url} readOnly onFocus={(e) => e.target.select()} />
        <p className="notice">
          {open
            ? 'Guests register with their name, department and photo. Attendance is saved immediately.'
            : 'Registration is currently closed.'}{' '}
          Use the server’s LAN address when sharing with other devices.
        </p>
      </dialog>
    </>
  );
}
