import { useEffect, useRef } from 'react';
import type { RaffleDraw } from '@wheel/shared';
import {
  settleRotation,
  wheelMotion,
  wheelSettleMs,
  wheelTickSpeed,
  winnerHoldMs,
  winnerSettle,
} from './wheelMotion';
const tau = Math.PI * 2;
const wheelLogo = new URL('../../components/logo.png', import.meta.url).href;
const emptyNames: string[] = [];
export function WheelCanvas({
  draw,
  serverOffset = 0,
  poolSize = 0,
  names,
  reducedMotion,
  namePicker = false,
  onSettled,
  onTick,
}: {
  draw: RaffleDraw | null;
  serverOffset?: number;
  poolSize?: number;
  names?: string[];
  reducedMotion?: boolean;
  namePicker?: boolean;
  onSettled?: (drawId: string) => void;
  onTick?: (speed: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    decoration = useRef<HTMLCanvasElement>(null),
    clockOffset = useRef(serverOffset);
  const labels = draw?.wheelNames ?? names ?? emptyNames,
    segments = labels.length || draw?.segments || Math.min(Math.max(poolSize, 12), 60);
  const previous = useRef<{
    id: string;
    rotation: number;
    frameAt: number;
    revealed: boolean;
    settleFrom: number;
    settleAt: number | null;
    settleTo: number;
    landedAt: number | null;
    notified: boolean;
  } | null>(null);
  // Rasterize names and decorations only when the roster, fonts or layout changes.
  // Animate the cached face while keeping the pointer and frame fixed above it.
  useEffect(() => {
    const el = canvas.current,
      overlay = decoration.current;
    if (!el || !overlay) return;
    let disposed = false;
    const logo = new Image();
    logo.onload = paint;
    logo.src = wheelLogo;
    function paint() {
      if (!el || !overlay || disposed) return;
      let context = el.getContext('2d');
      const fixed = overlay.getContext('2d');
      if (!context || !fixed) return;
      const size = el.clientWidth || 480,
        camera = el.closest('.projector-wheel-camera'),
        focusScale = camera
          ? Number(getComputedStyle(camera).getPropertyValue('--wheel-focus-scale'))
          : 1,
        scale = Math.max(1, focusScale || 1),
        dpr = Math.min(Math.min(window.devicePixelRatio || 1, 2) * scale, 3200 / size),
        pixels = Math.round(size * dpr),
        step = tau / segments;
      for (const layer of [el, overlay]) {
        if (layer.width !== pixels || layer.height !== pixels) {
          layer.width = pixels;
          layer.height = pixels;
        }
      }
      for (const layer of [context, fixed]) {
        layer.setTransform(dpr, 0, 0, dpr, 0, 0);
        layer.clearRect(0, 0, size, size);
      }
      const center = size / 2,
        radius = size * 0.455;
      context.save();
      context.translate(center, center);
      for (let i = 0; i < segments; i++) {
        const a = i * step,
          b = (i + 1) * step;
        context.beginPath();
        context.moveTo(0, 0);
        context.arc(0, 0, radius, a, b);
        context.closePath();
        context.fillStyle = ['#561c24', '#f0e2c9', '#8f2938', '#d0af73'][i % 4]!;
        context.fill();
        context.strokeStyle = '#b58e51';
        context.lineWidth = 0.5;
        context.stroke();
        context.save();
        context.rotate(a + step / 2);
        context.textAlign = 'right';
        context.textBaseline = 'middle';
        context.fillStyle = i % 4 === 1 || i % 4 === 3 ? '#4a3024' : '#f9edd6';
        context.font = `500 ${Math.max(1.5, Math.min(13, size / 38, step * radius * 0.55))}px Inter, sans-serif`;
        let label = labels[i] ?? `GUEST ${String(i + 1).padStart(2, '0')}`;
        const maxLabelWidth = radius * 0.68;
        if (context.measureText(label).width > maxLabelWidth) {
          while (label.length && context.measureText(`${label}…`).width > maxLabelWidth)
            label = label.slice(0, -1);
          label += '…';
        }
        context.fillText(label, radius - size * 0.025, 0);
        context.restore();
      }
      context.restore();
      context = fixed;
      context.beginPath();
      context.arc(center, center, radius, 0, tau);
      context.lineWidth = 5;
      context.strokeStyle = '#c9a45c';
      context.stroke();
      context.beginPath();
      context.arc(center, center, size * 0.095, 0, tau);
      context.fillStyle = '#fff6e6';
      context.fill();
      context.lineWidth = 3;
      context.stroke();
      if (logo.complete && logo.naturalWidth) {
        const diameter = size * 0.17;
        context.drawImage(logo, center - diameter / 2, center - diameter / 2, diameter, diameter);
      }
      context.save();
      const pointerTop = size * 0.022,
        pointerTip = size * 0.075,
        pointerWidth = size * 0.026,
        mountY = size * 0.018,
        gold = context.createLinearGradient(center - pointerWidth, 0, center + pointerWidth, 0);
      gold.addColorStop(0, '#a36c28');
      gold.addColorStop(0.32, '#ffe6a3');
      gold.addColorStop(0.5, '#fff7d7');
      gold.addColorStop(0.54, '#dcb468');
      gold.addColorStop(1, '#956022');
      context.shadowColor = '#efc66a80';
      context.shadowBlur = size * 0.006;
      context.shadowOffsetY = size * 0.003;
      context.beginPath();
      context.moveTo(center - pointerWidth, pointerTop);
      context.quadraticCurveTo(
        center,
        pointerTop - size * 0.008,
        center + pointerWidth,
        pointerTop,
      );
      context.lineTo(center, pointerTip);
      context.closePath();
      context.fillStyle = gold;
      context.fill();
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
      context.strokeStyle = '#4a2319';
      context.lineWidth = size * 0.006;
      context.lineJoin = 'round';
      context.stroke();
      context.strokeStyle = '#fff0c0';
      context.lineWidth = size * 0.002;
      context.stroke();
      // A central bevel keeps the point readable against both light and dark segments.
      context.beginPath();
      context.moveTo(center, pointerTop + size * 0.005);
      context.lineTo(center - pointerWidth * 0.66, pointerTop + size * 0.003);
      context.lineTo(center, pointerTip - size * 0.009);
      context.closePath();
      context.fillStyle = '#fff7d766';
      context.fill();
      context.beginPath();
      context.arc(center, mountY, size * 0.011, 0, tau);
      context.fillStyle = gold;
      context.fill();
      context.strokeStyle = '#fff0c0';
      context.lineWidth = size * 0.0015;
      context.stroke();
      const jewel = context.createRadialGradient(
        center - size * 0.002,
        mountY - size * 0.002,
        0,
        center,
        mountY,
        size * 0.0065,
      );
      jewel.addColorStop(0, '#ed9b91');
      jewel.addColorStop(0.35, '#a93e4c');
      jewel.addColorStop(1, '#4b1421');
      context.beginPath();
      context.arc(center, mountY, size * 0.0065, 0, tau);
      context.fillStyle = jewel;
      context.fill();
      context.restore();
    }
    const resize = new ResizeObserver(paint);
    resize.observe(el);
    document.fonts.addEventListener('loadingdone', paint);
    paint();
    return () => {
      disposed = true;
      logo.onload = null;
      resize.disconnect();
      document.fonts.removeEventListener('loadingdone', paint);
    };
  }, [labels, segments]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const reduced = reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      end = draw ? Date.parse(draw.revealAt) : 0;
    let frame = 0;
    function animate() {
      if (!el) return;
      // Ease small polling clock corrections instead of jumping the rotation.
      clockOffset.current += (serverOffset - clockOffset.current) * 0.08;
      const now = Date.now() + clockOffset.current,
        frameAt = performance.now(),
        motion = draw ? wheelMotion(draw, now, segments) : null,
        verified = !!draw && draw.status !== 'spinning' && !!draw.winner && now >= end;
      let rotation = draw ? (reduced ? 0 : motion!.rotation) : 0,
        settling = false,
        holding = false,
        notify = false,
        tickSpeed = 0;
      if (draw && motion) {
        const winnerTarget = verified
          ? wheelMotion(draw, now, segments, draw.winner!.segment).target
          : 0;
        if (previous.current?.id !== draw.id) {
          previous.current = {
            id: draw.id,
            rotation: verified ? winnerTarget : rotation,
            frameAt,
            revealed: verified,
            settleFrom: verified ? winnerTarget : rotation,
            settleAt: null,
            settleTo: winnerTarget,
            landedAt: null,
            notified: false,
          };
        }
        const last = previous.current;
        if (verified && draw.winner) {
          if (!last.revealed) {
            last.settleFrom = last.rotation;
            last.settleAt = frameAt;
            last.settleTo = winnerSettle(last.rotation, winnerTarget);
          }
          const elapsed = last.settleAt === null ? 1 : (frameAt - last.settleAt) / wheelSettleMs,
            amount = reduced ? 1 : Math.min(1, Math.max(0, elapsed));
          rotation = settleRotation(last.settleFrom, last.settleTo, amount);
          settling = amount < 1;
          if (!settling && !last.notified) {
            last.landedAt ??= frameAt;
            holding = frameAt - last.landedAt < winnerHoldMs;
            if (!holding) {
              last.notified = true;
              notify = true;
            }
          }
        }
        if (onTick && !reduced && (!verified || settling))
          tickSpeed = wheelTickSpeed(last.rotation, rotation, frameAt - last.frameAt);
        last.rotation = rotation;
        last.frameAt = frameAt;
        last.revealed = verified;
      } else previous.current = null;
      el.style.transform = `rotate(${rotation}rad)`;
      el.dataset.motion = !draw
        ? 'waiting'
        : !verified
          ? 'spinning'
          : settling
            ? 'settling'
            : 'settled';
      if (tickSpeed) onTick?.(tickSpeed);
      if (notify && draw) onSettled?.(draw.id);
      if ((draw && !verified) || settling || holding) frame = window.requestAnimationFrame(animate);
    }
    animate();
    return () => window.cancelAnimationFrame(frame);
  }, [draw, serverOffset, reducedMotion, segments, onSettled, onTick]);
  return (
    <div className="wheel-canvas-wrap">
      <canvas
        ref={canvas}
        className="wheel-face"
        role="img"
        aria-label={
          namePicker
            ? draw?.status === 'spinning'
              ? 'Name picker spinning; waiting for the saved result'
              : 'Name picker wheel with pasted names'
            : draw?.status === 'spinning'
              ? 'Participant name wheel spinning; waiting for the server-selected winner'
              : 'Raffle wheel with participant names'
        }
      />
      <canvas ref={decoration} className="wheel-decoration" aria-hidden="true" />
      <p className="wheel-accessible-note">
        {draw?.status === 'spinning'
          ? 'Spinning · result selected and saved by the server'
          : draw?.winner
            ? namePicker
              ? 'The picked name is displayed.'
              : 'The recorded winner is displayed.'
            : namePicker
              ? 'Your saved names appear on the wheel.'
              : 'Eligible participant names appear on the wheel.'}
      </p>
    </div>
  );
}
