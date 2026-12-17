import { useEffect, useRef, useState } from 'react';
import { Camera, Upload } from 'lucide-react';
import { Button } from '../../components/ui/button';

const photoTypes = 'image/jpeg,image/png';
const cameraError =
  'The live camera preview is unavailable. Open the device camera or choose a photo.';

export function RegistrationPhotoButtons({
  onPhoto,
  onError,
}: {
  onPhoto: (file: File) => void;
  onError: (message: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<'closed' | 'opening' | 'ready' | 'capturing' | 'fallback'>(
    'closed',
  );
  const cameraOpen = status === 'opening' || status === 'ready' || status === 'capturing';

  useEffect(() => {
    function closeOnPageHide() {
      session.current?.abort();
      session.current = null;
      setStatus('closed');
    }
    window.addEventListener('pagehide', closeOnPageHide);
    return () => {
      window.removeEventListener('pagehide', closeOnPageHide);
      session.current?.abort();
    };
  }, []);

  function closeCamera() {
    session.current?.abort();
    session.current = null;
    setStatus('closed');
  }

  function openDeviceCamera() {
    closeCamera();
    onError('');
    camera.current?.click();
  }

  function showDeviceCameraFallback(message = cameraError) {
    closeCamera();
    setStatus('fallback');
    onError(message);
  }

  async function openCamera() {
    if (session.current) return;
    const preview = video.current;
    // Chrome on iOS can expose the live camera API even when its preview fails.
    // Open the native capture input directly to preserve the user's tap.
    if (/CriOS\//.test(navigator.userAgent) || !navigator.mediaDevices?.getUserMedia || !preview) {
      openDeviceCamera();
      return;
    }
    const controller = new AbortController();
    session.current = controller;
    setStatus('opening');
    onError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
      });
      const stop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (preview.srcObject === stream) preview.srcObject = null;
      };
      if (controller.signal.aborted) {
        stop();
        return;
      }
      controller.signal.addEventListener('abort', stop, { once: true });
      const timeout = window.setTimeout(() => showDeviceCameraFallback(), 5000);
      controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), {
        once: true,
      });
      preview.srcObject = stream;
      await preview.play();
      window.clearTimeout(timeout);
      if (controller.signal.aborted) return;
      if (!preview.videoWidth || !preview.videoHeight) throw new Error(cameraError);
      setStatus('ready');
    } catch {
      if (controller.signal.aborted) return;
      showDeviceCameraFallback();
    }
  }

  function takePhoto() {
    const preview = video.current;
    const controller = session.current;
    if (!preview || !controller) return;
    const track = (preview.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (track?.readyState !== 'live' || track.muted || preview.readyState < 2) {
      showDeviceCameraFallback('The camera stopped. Open the device camera or choose a photo.');
      return;
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(preview.videoWidth, preview.videoHeight));
    canvas.width = Math.max(1, Math.round(preview.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(preview.videoHeight * scale));
    try {
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      // Preserve the live preview's orientation in the captured selfie.
      context.drawImage(preview, 0, 0, canvas.width, canvas.height);
      setStatus('capturing');
      canvas.toBlob(
        (blob) => {
          if (controller.signal.aborted) return;
          if (!blob) {
            showDeviceCameraFallback(
              'Could not save the selfie. Open the device camera or choose a photo.',
            );
            return;
          }
          closeCamera();
          onPhoto(new File([blob], 'selfie.jpg', { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.9,
      );
    } catch {
      showDeviceCameraFallback(
        'Could not save the selfie. Open the device camera or choose a photo.',
      );
    }
  }

  return (
    <>
      <video
        className="registration-camera-preview"
        ref={video}
        aria-label="Selfie camera preview"
        hidden={!cameraOpen}
        muted
        playsInline
        autoPlay
      />
      {status === 'opening' && <p role="status">Starting camera…</p>}
      <div className="inline-actions wrap">
        {!cameraOpen ? (
          <Button
            type="button"
            variant="outline"
            onClick={status === 'fallback' ? openDeviceCamera : () => void openCamera()}
          >
            <Camera size={16} />
            {status === 'fallback' ? 'Open device camera' : 'Take a selfie'}
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={status !== 'ready'}
              onClick={takePhoto}
            >
              <Camera size={16} />
              Capture photo
            </Button>
            <Button type="button" variant="outline" onClick={closeCamera}>
              Cancel camera
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            closeCamera();
            upload.current?.click();
          }}
        >
          <Upload size={16} />
          Choose photo
        </Button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="user"
        aria-label="Take a selfie with the device camera"
        className="registration-file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPhoto(file);
          e.target.value = '';
        }}
      />
      <input
        ref={upload}
        type="file"
        accept={photoTypes}
        aria-label="Choose registration photo"
        className="registration-file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPhoto(file);
          e.target.value = '';
        }}
      />
    </>
  );
}
