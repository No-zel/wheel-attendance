interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  color: string;
  size: number;
}
const fraction = (index: number) => {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};
export function createFestiveScene(canvas: HTMLCanvasElement, ambient: boolean, reduced: boolean) {
  const context = canvas.getContext('2d');
  let frame = 0,
    disposed = false,
    width = 0,
    height = 0,
    last = 0,
    lastPaint = 0,
    elapsed = 0,
    burstAge = 0;
  let pieces: Piece[] = [];
  const colors = ['#d4b479', '#f8e9c9', '#b76b73', '#8eaa83'];
  function size() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const scale = Math.min(
      window.devicePixelRatio || 1,
      1.5,
      1920 / Math.max(width, 1),
      1080 / Math.max(height, 1),
    );
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context?.setTransform(scale, 0, 0, scale, 0, 0);
  }
  function paint(time: number) {
    frame = 0;
    if (disposed || !context || document.hidden || reduced) return;
    const dt = Math.min(0.05, (time - (last || time)) / 1000);
    last = time;
    elapsed += dt;
    burstAge += dt;
    const interval = pieces.length ? 16 : 33;
    if (time - lastPaint >= interval) {
      lastPaint = time;
      context.clearRect(0, 0, width, height);
      if (ambient) {
        for (let i = 0; i < 26; i++) {
          const x = (fraction(i + 1) * width + Math.sin(elapsed * 0.13 + i) * 16 + width) % width,
            y =
              ((fraction(i + 81) * height + elapsed * (3 + fraction(i + 32) * 7)) % (height + 20)) -
              10;
          context.beginPath();
          context.arc(x, y, 0.7 + fraction(i + 19) * 1.4, 0, Math.PI * 2);
          context.fillStyle = `rgba(221,190,131,${0.12 + fraction(i + 42) * 0.24})`;
          context.fill();
        }
      }
      for (const piece of pieces) {
        piece.x += piece.vx * dt;
        piece.y += piece.vy * dt;
        piece.vy += 65 * dt;
        piece.vx *= Math.pow(0.985, dt * 60);
        piece.angle += piece.spin * dt;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.angle);
        context.globalAlpha = Math.min(1, Math.max(0, (5 - burstAge) / 1.3));
        context.fillStyle = piece.color;
        context.fillRect(-piece.size / 2, -piece.size / 2, piece.size, piece.size * 0.48);
        context.restore();
      }
      if (burstAge > 5 || pieces.every((p) => p.y > height + 30)) pieces = [];
      canvas.dataset.effect = pieces.length ? 'celebrating' : ambient ? 'ambient' : 'idle';
    }
    if (ambient || pieces.length) frame = window.requestAnimationFrame(paint);
  }
  function start() {
    if (!frame && !disposed && !reduced && !document.hidden) {
      last = 0;
      frame = window.requestAnimationFrame(paint);
    }
  }
  const resize = new ResizeObserver(() => {
    size();
    start();
  });
  resize.observe(canvas);
  const visibility = () => {
    if (document.hidden) {
      window.cancelAnimationFrame(frame);
      frame = 0;
      pieces = [];
      context?.clearRect(0, 0, width, height);
    } else start();
  };
  document.addEventListener('visibilitychange', visibility);
  size();
  canvas.dataset.effect = reduced ? 'reduced' : ambient ? 'ambient' : 'idle';
  start();
  return {
    celebrate() {
      if (disposed || reduced || document.hidden) return;
      burstAge = 0;
      pieces = Array.from({ length: 112 }, (_, i) => {
        const right = i % 2 === 0;
        return {
          x: right ? width * 0.85 : width * 0.15,
          y: height * 0.1,
          vx: (right ? -1 : 1) * (20 + fraction(i + 22) * 145),
          vy: 25 + fraction(i + 44) * 90,
          angle: fraction(i + 77) * 6.28,
          spin: (fraction(i + 12) - 0.5) * 5,
          color: colors[i % colors.length]!,
          size: 4 + fraction(i + 65) * 5,
        };
      });
      canvas.dataset.bursts = String(Number(canvas.dataset.bursts ?? 0) + 1);
      start();
    },
    dispose() {
      disposed = true;
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      context?.clearRect(0, 0, width, height);
    },
  };
}
