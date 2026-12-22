import { useEffect, useState } from 'react';
import type { Seizure } from '../types';
import { countdown, type Watch } from '../utils/newYearWatch';
import { formatHaul, drugLabel } from '../utils/haul';
import { shortDay } from '../utils/freshness';
import styles from './NewYearWatch.module.css';

/* The festival map's NEW YEAR WATCH strip: the countdown to midnight IST,
   this party season against the last, and the latest bust (click to open it). */

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : kg >= 10 ? `${Math.round(kg)}KG` : `${Math.round(kg * 10) / 10}KG`);
const total = (recs: Seizure[]) => recs.reduce((t, s) => t + (s.quantityKg || 0), 0);

interface Props {
  watch: Watch;
  onSelect: (s: Seizure) => void;
  /** In the festival panel instead of floating over the map. */
  inline?: boolean;
}

export function NewYearWatch({ watch, onSelect, inline = false }: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const { year, deadline } = watch.window;
  const left = countdown(deadline, now);
  const latest = watch.now[0];
  const live = latest && watch.live.has(latest.id);

  return (
    <section className={inline ? `${styles.watch} ${styles.inline}` : styles.watch} aria-label="New Year watch">
      <header className={styles.head}>
        <span className={styles.title}>NEW YEAR WATCH</span>
        {left ? (
          <span className={styles.clock} aria-label={`Time to midnight on 1 January ${year + 1}, IST`}>
            <small>T-</small>{left}<small> TO {year + 1}</small>
          </span>
        ) : (
          <span className={styles.clock}>HAPPY {year + 1}<small> · SEASON CLOSES 05 JAN</small></span>
        )}
      </header>

      <div className={styles.seasons}>
        <div>
          <i className={styles.beam} aria-hidden="true" />
          <span>THIS SEASON</span>
          <b>{watch.now.length} {watch.now.length === 1 ? 'BUST' : 'BUSTS'} · {formatKg(total(watch.now))}</b>
        </div>
        <div>
          <i className={styles.ghost} aria-hidden="true" />
          <span>LAST SEASON</span>
          <b>{watch.last.length} {watch.last.length === 1 ? 'BUST' : 'BUSTS'} · {formatKg(total(watch.last))}</b>
        </div>
      </div>

      {latest && (
        <button type="button" className={styles.latest} onClick={() => onSelect(latest)}>
          <span className={live ? styles.live : styles.tag}>{live ? 'JUST IN' : 'LATEST'}</span>
          <span className={styles.latestText}>
            {latest.location.city.toUpperCase()} · {formatHaul(latest)} {drugLabel(latest)} · {shortDay(latest.date)}
          </span>
        </button>
      )}
      <p className={styles.note}>PARTY DRUGS ONLY · 1 DEC TO 5 JAN · TOWERS = KG SEIZED IN EACH CITY</p>
    </section>
  );
}
