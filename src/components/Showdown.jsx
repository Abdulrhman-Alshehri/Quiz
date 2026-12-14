import { useEffect, useMemo, useRef, useState } from 'react';
import { GlassCard } from '@/components/liquid-glass';
import { Leaderboard } from './Leaderboard';

// The big-screen results reveal, as a showdown: a build-up, then third place,
// second place, a drum roll, first place with confetti, and then everyone else.
// It plays once each time the screen enters a results phase (a chapter's results,
// or the end of the session). With reduced motion, or when nobody has scored yet,
// everything is shown at once.

// When each step starts, in ms from the start of the show.
export const SHOWDOWN = { third: 2600, second: 4800, drum: 6800, first: 8800, rest: 10600 };
/** How long phones keep a player's rank back, so they do not spoil the reveal. */
export const SHOWDOWN_MS = SHOWDOWN.first + 600;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Milliseconds since `key` was first seen on this page, ticking while the show runs. */
export function useShowClock(key, until) {
  const started = useRef(new Map());
  if (key && !started.current.has(key)) started.current.set(key, performance.now());
  const t0 = key ? started.current.get(key) : 0;
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!key) return undefined;
    let raf;
    const tick = () => {
      rerender((n) => n + 1);
      if (performance.now() - t0 < until) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [key, t0, until]);
  return key ? performance.now() - t0 : until;
}

/** A number that counts up from 0 once `run` turns true. */
function CountUp({ value, run, ms = 1100 }) {
  const [shown, setShown] = useState(run ? 0 : value);
  useEffect(() => {
    if (!run) return undefined;
    if (prefersReducedMotion()) {
      setShown(value);
      return undefined;
    }
    let raf;
    const t0 = performance.now();
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, run, ms]);
  return <>{(run ? shown : 0).toLocaleString('en-US')}</>;
}

/** Confetti in the brand colours, drawn on one canvas for a few seconds. */
function Confetti({ run }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!run || prefersReducedMotion()) return undefined;
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    };
    resize();
    const colours = ['#ffffff', '#cfe0ff', '#9db6de', '#f59e0b', '#fbbf24', '#16a34a', '#4d84d6'];
    const W = canvas.width;
    const H = canvas.height;
    const bits = Array.from({ length: 180 }, (_, i) => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.25,
      y: H * 0.45,
      vx: (Math.random() - 0.5) * 22 * dpr,
      vy: -(8 + Math.random() * 18) * dpr,
      size: (6 + Math.random() * 8) * dpr,
      spin: Math.random() * Math.PI,
      vs: (Math.random() - 0.5) * 0.3,
      colour: colours[i % colours.length],
    }));
    let raf;
    const t0 = performance.now();
    const frame = () => {
      const t = performance.now() - t0;
      ctx.clearRect(0, 0, W, H);
      const fade = Math.max(0, 1 - Math.max(0, t - 3200) / 1200);
      for (const b of bits) {
        b.vy += 0.5 * dpr;
        b.vx *= 0.985;
        b.vy *= 0.985;
        b.x += b.vx;
        b.y += b.vy;
        b.spin += b.vs;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(b.x, b.y);
        ctx.rotate(b.spin);
        ctx.fillStyle = b.colour;
        ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
        ctx.restore();
      }
      if (fade > 0) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  return <canvas ref={ref} className="showdown__confetti" aria-hidden="true" />;
}

function Place({ row, place, shown }) {
  return (
    <li className={`showdown__place showdown__place--${place}${shown ? ' is-shown' : ''}`} aria-hidden={!shown}>
      <div className="showdown__card-wrap">
        {row && (
          <GlassCard material="tinted" className="showdown__card rounded-[20px] bg-white">
            <span className="showdown__name">
              <bdi>{row.displayName}</bdi>
            </span>
            <span className="showdown__pts">
              <CountUp value={row.totalPoints || 0} run={shown} />
            </span>
            <span className="showdown__meta">{row.correctCount} صحيحة</span>
          </GlassCard>
        )}
      </div>
      <div className="showdown__step">
        <span className="showdown__rank">{place}</span>
      </div>
    </li>
  );
}

/**
 * rows: the leaderboard (top N, ranked). playKey: changes each time a new results phase
 * starts, which replays the show. title and kicker: what the results are of.
 */
export function Showdown({ rows = [], total = 0, playKey, title, kicker }) {
  const scored = rows.some((r) => (r.totalPoints || 0) > 0);
  const instant = !scored || prefersReducedMotion();
  const elapsed = useShowClock(instant ? null : playKey, SHOWDOWN.rest + 200);
  const at = (step) => instant || elapsed >= SHOWDOWN[step];

  const [first, second, third] = rows;
  const rest = useMemo(() => rows.slice(3), [rows]);
  const stage = at('first') ? 'first' : at('drum') ? 'drum' : at('second') ? 'second' : at('third') ? 'third' : 'build';

  return (
    <section className={`showdown is-${stage}${instant ? ' is-instant' : ''}`} aria-live="polite">
      <div className="showdown__lights" aria-hidden="true" />
      <header className="showdown__head">
        {kicker && <p className="showdown__kicker">{kicker}</p>}
        <h1 className="showdown__title">{title}</h1>
      </header>

      {!scored ? (
        <p className="showdown__empty">لم يسجل أحد نقاطًا بعد.</p>
      ) : (
        <>
          <p className="showdown__tease" aria-hidden={stage !== 'build' && stage !== 'drum'}>
            {stage === 'build' ? 'من سيصعد إلى المنصة؟' : stage === 'drum' ? 'والمركز الأول…' : ''}
          </p>
          <ol className="showdown__podium" aria-label="المراكز الثلاثة الأولى">
            {second && <Place row={second} place={2} shown={at('second')} />}
            {first && <Place row={first} place={1} shown={at('first')} />}
            {third && <Place row={third} place={3} shown={at('third')} />}
          </ol>
          <Confetti run={at('first') && !instant} />
          {rest.length > 0 && (
            <div className={`showdown__rest${at('rest') ? ' is-shown' : ''}`}>
              <Leaderboard rows={rest} total={Math.max(0, total - 3)} compact onBlue />
            </div>
          )}
        </>
      )}
    </section>
  );
}
