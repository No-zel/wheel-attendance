import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { ParticipantSummary } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
interface Credentials {
  identifier: string;
  credential: string;
  qrToken: string;
  eventCode: string;
}
export function CredentialsDialog({
  eventId,
  participant,
  onClose,
}: {
  eventId: string;
  participant: ParticipantSummary;
  onClose: () => void;
}) {
  const [credentials, setCredentials] = useState<Credentials | null>(null),
    [image, setImage] = useState(''),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const url = credentials
    ? `${window.location.origin}/attendance/${credentials.eventCode}#token=${credentials.qrToken}`
    : '';
  useEffect(() => {
    let active = true;
    if (url)
      void QRCode.toDataURL(url, { width: 220, margin: 2 })
        .then((image) => {
          if (active) setImage(image);
        })
        .catch(() => setError('QR image could not be generated. Use the link instead.'));
    return () => {
      active = false;
    };
  }, [url]);
  async function issue() {
    setPending(true);
    setError('');
    try {
      setCredentials(
        await api<Credentials>(`/participants/${participant.id}/credentials`, {
          method: 'POST',
          body: JSON.stringify({ eventId }),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title={`Check-in credentials · ${participant.firstName}`} onClose={onClose}>
      <div className="editor-form">
        {!credentials ? (
          <>
            <p>
              Issue private check-in credentials for{' '}
              <strong>
                {participant.firstName} {participant.lastName}
              </strong>
              . This replaces any previous code and QR link for this event.
            </p>
            <p className="notice">
              Share only with this participant. Credentials are shown once and cannot be recovered.
              Use your server’s LAN address before sharing links.
            </p>
            <div className="modal-actions">
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  void issue();
                }}
                disabled={pending}
              >
                {pending ? 'Issuing…' : 'Issue new credentials'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="notice">
              Save these now. Closing this window clears the credentials from this view.
            </p>
            <label>
              Employee or guest ID
              <input readOnly value={credentials.identifier} onFocus={(e) => e.target.select()} />
            </label>
            <label>
              Individual check-in code
              <input readOnly value={credentials.credential} onFocus={(e) => e.target.select()} />
            </label>
            {image && (
              <img
                className="credential-qr"
                src={image}
                width={220}
                height={220}
                alt="Individual check-in QR code"
              />
            )}
            <label>
              Private QR link
              <input readOnly value={url} onFocus={(e) => e.target.select()} />
            </label>
            <div className="modal-actions">
              <Button onClick={onClose}>Done</Button>
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
