import { useMemo } from 'react';
import { formatMonth, type Timeline, type TimelineSpeed } from '../hooks/useTimeline';
import styles from './TimelineBar.module.css';

/* HUD scrubber under the globe: play/pause, a month slider with a per-month
   bar chart behind it, speed, and the month on screen. */

const SPEEDS: TimelineSpeed[] = [1, 2, 4];

export function TimelineBar({ timeline }: { timeline: Timeline }) {
  const { months, counts, index, month, playing, togglePlay, scrub, speed, setSpeed, reducedMotion, close } = timeline;
  const last = months.length - 1;
  // Square-root heights, so a quiet month still shows next to a busy one.
  const peak = Math.sqrt(Math.max(1, ...counts));
  const total = useMemo(() => counts.slice(0, index + 1).reduce((a, b) => a + b, 0), [counts, index]);
  const added = counts[index] ?? 0;

  if (!month) {
    return (
      <section className={styles.bar} aria-label="Timeline playback">
        <span className={styles.empty}>NO DATED SEIZURES MATCH THE FILTERS</span>
        <button type="button" className={styles.close} onClick={close} aria-label="Close timeline">✕</button>
      </section>
    );
  }

  return (
    <section className={styles.bar} aria-label="Timeline playback" data-playing={playing ? '' : undefined}>
      {!reducedMotion && (
        <button
          type="button"
          className={styles.play}
          onClick={togglePlay}
          aria-label={playing ? 'Pause' : index >= last ? 'Replay' : 'Play'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}

      <div className={styles.readout}>
        <span className={styles.month}>{formatMonth(month)}</span>
        <span className={styles.count}>
          {total.toLocaleString()} <span className={styles.dim}>SEIZURES</span>
          {added > 0 && <span className={styles.added}> +{added}</span>}
        </span>
      </div>

      <div className={styles.track}>
        <div className={styles.histogram} aria-hidden="true">
          {counts.map((c, i) => (
            <span
              key={months[i]}
              className={styles.col}
              data-state={i === index ? 'now' : i < index ? 'past' : 'future'}
              style={{ height: c ? `${Math.max(12, (Math.sqrt(c) / peak) * 100)}%` : undefined }}
            />
          ))}
        </div>
        <input
          type="range"
          className={styles.slider}
          min={0}
          max={last}
          step={1}
          value={index}
          onChange={(e) => scrub(Number(e.target.value))}
          aria-label="Month"
          aria-valuetext={`${formatMonth(month)}, ${total} seizures so far`}
        />
        <div className={styles.ends} aria-hidden="true">
          <span>{formatMonth(months[0])}</span>
          <span>{formatMonth(months[last])}</span>
        </div>
      </div>

      {!reducedMotion && (
        <div className={styles.speeds} role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={styles.speed}
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
      )}

      <button type="button" className={styles.close} onClick={close} aria-label="Close timeline">✕</button>
    </section>
  );
}

function PlayIcon() {
  return (
    <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
      <path d="M0 0 L10 6 L0 12 Z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
      <rect x="0" y="0" width="3" height="12" fill="currentColor" />
      <rect x="7" y="0" width="3" height="12" fill="currentColor" />
    </svg>
  );
}

export default TimelineBar;
