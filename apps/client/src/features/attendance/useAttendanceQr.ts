import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function useAttendanceQr(code: string) {
  const url = `${window.location.origin}/attendance/${encodeURIComponent(code)}`;
  const [qr, setQr] = useState<{ url: string; image: string | null }>();

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(url, {
      width: 480,
      margin: 4,
      color: { dark: '#561c24', light: '#fffcf7' },
    })
      .then((image) => {
        if (active) setQr({ url, image });
      })
      .catch(() => {
        if (active) setQr({ url, image: null });
      });
    return () => {
      active = false;
    };
  }, [url]);

  return { url, image: qr?.url === url ? qr.image : undefined };
}
