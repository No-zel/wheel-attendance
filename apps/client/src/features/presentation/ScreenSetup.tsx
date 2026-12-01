import type { ScreenSettings } from './model';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { Maximize, Volume2 } from 'lucide-react';
export function ScreenSetup({
  settings,
  update,
  onClose,
  onFullscreen,
  onSound,
  onTest,
  soundReady,
  soundError,
  motionRequired,
  fullscreenError,
}: {
  settings: ScreenSettings;
  update: (patch: Partial<ScreenSettings>) => void;
  onClose: () => void;
  onFullscreen: () => void;
  onSound: () => void;
  onTest: () => void;
  soundReady: boolean;
  soundError: string;
  motionRequired: boolean;
  fullscreenError: string;
}) {
  return (
    <Modal title="Set up this screen" onClose={onClose}>
      <div className="editor-form screen-setup">
        <p>
          These controls affect this display only. Draws, confirmations and claims stay in the event
          console.
        </p>
        <div className="inline-actions wrap">
          <Button variant="outline" onClick={onFullscreen}>
            <Maximize size={15} />
            Toggle fullscreen
          </Button>
          <Button variant="outline" onClick={onSound}>
            <Volume2 size={15} />
            {soundReady ? 'Mute this screen' : 'Enable sound on this screen'}
          </Button>
        </div>
        <p className="muted" role="status">
          {soundReady
            ? 'Sound is on. Ticks play during a spin; a short chime marks a new reveal.'
            : settings.sound
              ? 'Sound needs a click or the M key after refresh.'
              : 'Sound is off by default.'}
        </p>
        <label>
          Sound volume · {settings.volume}%
          <input
            aria-label="Sound volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
          />
        </label>
        <Button variant="ghost" disabled={!soundReady} onClick={onTest}>
          Test reveal chime
        </Button>
        <fieldset>
          <legend>Visual effects</legend>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.particles}
              onChange={(e) => update({ particles: e.target.checked })}
              disabled={motionRequired}
            />
            Subtle festive particles
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.confetti}
              onChange={(e) => update({ confetti: e.target.checked })}
              disabled={motionRequired}
            />
            Confetti on a new winner reveal
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.reduceMotion}
              onChange={(e) => update({ reduceMotion: e.target.checked })}
            />
            Reduce motion on this screen
          </label>
          {motionRequired && (
            <p className="muted">
              Your system’s reduced-motion preference is active. Decorative motion is disabled.
            </p>
          )}
        </fieldset>
        <p className="muted">
          Keyboard: S opens settings · F toggles fullscreen · M toggles sound. Escape exits
          fullscreen. Settings are saved on this device; sound always needs activation in a new tab.
        </p>
        {soundError && (
          <p className="form-error" role="alert">
            {soundError}
          </p>
        )}
        {fullscreenError && (
          <p className="form-error" role="alert">
            {fullscreenError}
          </p>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>Start presentation</Button>
        </div>
      </div>
    </Modal>
  );
}
