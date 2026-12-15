import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Sparkles, Volume2, VolumeX } from 'lucide-react';
import { usePublicEvent } from '../events/usePublicEvent';
import { useRaffleState } from '../raffle/useRaffleState';
import { useWheelResult } from '../raffle/useWheelResult';
import { ApiError } from '../../services/api';
import { useNetworkOnline, useReducedMotion, useScreenSettings } from './useScreenSettings';
import { usePresentationAudio } from './usePresentationAudio';
import { presentationPhase } from './model';
import { FestiveOrnaments } from './FestiveOrnaments';
import { PresentationEffects } from './PresentationEffects';
import { ScreenSetup } from './ScreenSetup';
import { RaffleStage } from './RaffleStage';
import { AttendanceToast } from './AttendanceToast';
import { PrizeAnnouncement } from './PrizeAnnouncement';
import './presentation.css';
function PresentationScreen({ code, namePicker = false }: { code: string; namePicker?: boolean }) {
  const eventQuery = usePublicEvent(code),
    event = eventQuery.data?.event,
    state = useRaffleState(undefined, event?.code, namePicker ? 1000 : 2000, namePicker),
    online = useNetworkOnline(),
    systemMotion = useReducedMotion(),
    { settings, update } = useScreenSettings(namePicker ? `name-picker:${code}` : code);
  const unavailable = [eventQuery.error, state.error].some(
      (e) => e instanceof ApiError && e.status === 404,
    ),
    draw = unavailable ? null : (state.data?.draw ?? null),
    wheel = useWheelResult(draw),
    phase = presentationPhase(wheel.presented),
    offset = state.data?.serverOffset ?? 0,
    reduced = systemMotion || settings.reduceMotion;
  const sound = usePresentationAudio(settings.volume),
    [setup, setSetup] = useState(
      () => new URLSearchParams(window.location.search).get('setup') === '1',
    ),
    [fullscreenError, setFullscreenError] = useState('');
  const fresh = online && !eventQuery.error && !state.error && state.fetchStatus !== 'paused',
    interrupted = !online || !!eventQuery.error || !!state.error;
  const closeSetup = useCallback(() => {
    setSetup(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('setup');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const fullscreen = useCallback(() => {
    setFullscreenError('');
    if (document.fullscreenElement) {
      void document
        .exitFullscreen()
        .catch(() => setFullscreenError('Could not leave fullscreen. Press Escape.'));
      return;
    }
    if (!document.documentElement.requestFullscreen) {
      setFullscreenError('Fullscreen is unavailable. Use your browser’s fullscreen command.');
      return;
    }
    void document.documentElement
      .requestFullscreen()
      .catch(() =>
        setFullscreenError('Fullscreen was blocked. Try the fullscreen button on this screen.'),
      );
  }, []);
  const { ready, mute, enable } = sound;
  const toggleSound = useCallback(() => {
    if (ready) {
      mute();
      update({ sound: false });
    } else {
      void enable().then((active) => {
        if (active) update({ sound: true });
      });
    }
  }, [ready, mute, enable, update]);
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
      )
        return;
      if (setup) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        setSetup(true);
      } else if (key === 'f') {
        e.preventDefault();
        fullscreen();
      } else if (key === 'm') {
        e.preventDefault();
        toggleSound();
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [fullscreen, toggleSound, setup]);
  const soundLabel = sound.ready
    ? 'Sound on'
    : settings.sound
      ? 'Sound needs activation · press M'
      : 'Sound off';
  return (
    <main
      className="presentation-screen"
      data-theme={event?.theme ?? 'christmas'}
      data-phase={phase}
      data-motion={reduced ? 'reduced' : 'full'}
      data-sound={sound.ready ? 'on' : 'off'}
    >
      <FestiveOrnaments classic={event?.theme === 'classic'} />
      {event && !unavailable && !namePicker && <AttendanceToast code={event.code} />}
      <PrizeAnnouncement
        selection={state.data?.selectedPrizeId}
        waiting={state.data?.waiting}
        enabled={!!event && !unavailable && fresh && phase === 'waiting' && !setup}
      />
      <PresentationEffects
        code={namePicker ? `name-picker:${code}` : code}
        draw={wheel.presented}
        serverOffset={offset}
        particles={settings.particles}
        confetti={settings.confetti}
        reducedMotion={reduced}
        fresh={fresh}
        soundReady={sound.ready}
        onChime={sound.reveal}
      />
      <div className="projector-frame">
        {event && !unavailable ? (
          <>
            <header className="projector-header">
              {event.logoUrl && (
                <img className="projector-event-logo" src={event.logoUrl} alt="Event logo" />
              )}
              <div>
                <h1>{event.name}</h1>
              </div>
            </header>
            {state.isPending ? (
              <div className="projector-connecting" role="status">
                <Sparkles size={28} />
                <h2>Preparing a little magic…</h2>
                <p>Connecting to your event’s live draw.</p>
              </div>
            ) : (
              <RaffleStage
                draw={draw}
                onSettled={wheel.onSettled}
                onTick={sound.tick}
                waiting={state.data?.waiting}
                phase={phase}
                serverOffset={offset}
                reducedMotion={reduced}
                namePicker={namePicker}
              />
            )}
            <footer className="projector-footer">
              <span className="projector-screen-audio">
                {sound.ready ? <Volume2 size={12} /> : <VolumeX size={12} />} {soundLabel}
              </span>
              <span className="projector-key-help">
                S settings <b>·</b> F fullscreen <b>·</b> M sound
              </span>
            </footer>
          </>
        ) : (
          <section className="projector-connecting" role="status">
            <Sparkles size={30} />
            <h1>{unavailable ? 'This event is unavailable.' : 'Connecting to the celebration…'}</h1>
            <p>
              {unavailable
                ? 'Check the event link with your event team.'
                : 'The display will recover automatically when the local server is available.'}
            </p>
          </section>
        )}
      </div>
      {interrupted && event && !unavailable && (
        <div className="projector-recovery" role="status">
          {draw?.winner ? 'Showing the last verified result.' : 'Waiting for a verified result.'}{' '}
          Reconnecting automatically.
        </div>
      )}
      {(fullscreenError || sound.error) && !setup && (
        <p className="projector-device-notice" role="status">
          {fullscreenError || sound.error} Press S for screen settings.
        </p>
      )}
      {setup && (
        <ScreenSetup
          settings={settings}
          update={update}
          onClose={closeSetup}
          onFullscreen={fullscreen}
          onSound={toggleSound}
          onTest={sound.reveal}
          soundReady={sound.ready}
          soundError={sound.error}
          motionRequired={systemMotion}
          fullscreenError={fullscreenError}
        />
      )}
    </main>
  );
}
export function PresentationPage({ namePicker = false }: { namePicker?: boolean }) {
  const { eventCode } = useParams();
  return (
    <PresentationScreen
      key={`${namePicker}:${eventCode}`}
      code={eventCode ?? ''}
      namePicker={namePicker}
    />
  );
}
