/* Hallmark · genre: tactical · panel: supply (ports of entry, labs, where it's grown) */
import { useMemo } from 'react';
import type { Seizure } from '../types';
import { supplyKind, supplyLabel, type SupplyKind } from '../utils/supply';
import { PRODUCERS } from './map/geo';
import { formatHaul, haulWeight } from '../utils/haul';
import styles from './SupplyPanel.module.css';

interface Props {
  seizures: Seizure[];
  onClose: () => void;
  onSelect: (s: Seizure) => void;
  onProducer: (country: string) => void;
}

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : `${Math.round(kg * 10) / 10}KG`);
const sevClass = (kg: number) => (kg > 100 ? styles.crit : kg > 10 ? styles.high : styles.low);

const GROUPS: { kind: SupplyKind; title: string; sub: string }[] = [
  { kind: 'sea', title: 'SEA & PORTS', sub: 'Busts at sea (hand-curated) and in seaports' },
  { kind: 'air', title: 'AIR', sub: 'Busts at airports' },
  { kind: 'lab', title: 'LABS', sub: 'Clandestine drug factories raided' },
];

export function SupplyPanel({ seizures, onClose, onSelect, onProducer }: Props) {
  const groups = useMemo(() => {
    const byKind = new Map<SupplyKind, Seizure[]>();
    for (const s of seizures) {
      const k = supplyKind(s);
      if (!k) continue;
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k)!.push(s);
    }
    return GROUPS.map((g) => {
      const rows = (byKind.get(g.kind) ?? []).sort((a, b) => haulWeight(b) - haulWeight(a));
      return { ...g, rows, kg: rows.reduce((t, r) => t + (r.quantityKg || 0), 0) };
    }).filter((g) => g.rows.length);
  }, [seizures]);

  return (
    <div className={styles.panel} role="region" aria-label="Supply panel">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>SUPPLY</h2>
          <span className={styles.sub}>PORTS OF ENTRY // LABS // WHERE IT'S GROWN</span>
        </div>
        <button className={styles.close} onClick={onClose} aria-label="Close panel">✕</button>
      </div>

      <div className={styles.body}>
        <section>
          <h3><span>WHERE IT'S GROWN</span><span>ILLICIT CROPS</span></h3>
          <p className={styles.note}>Coca and opium under cultivation, latest survey per country</p>
          {PRODUCERS.map((p) => (
            <button key={p.country} type="button" className={styles.row} onClick={() => onProducer(p.country)}>
              <span className={styles.what}>{p.country}<small>{p.crop.toLowerCase()} · {p.year}</small></span>
              <b className={styles.crit}>{p.ha.toLocaleString('en-IN')} HA</b>
            </button>
          ))}
        </section>

        {groups.map((g) => (
          <section key={g.kind}>
            <h3><span>{g.title}</span><span>{g.rows.length} · {formatKg(g.kg)}</span></h3>
            <p className={styles.note}>{g.sub}</p>
            {g.rows.map((s) => (
              <button key={s.id} type="button" className={styles.row} onClick={() => onSelect(s)}>
                <span className={styles.what}>
                  {s.location.city}
                  <small>{s.date} · {s.drugType} · {supplyLabel(s, g.kind).toLowerCase()}</small>
                </span>
                <b className={sevClass(haulWeight(s))}>{formatHaul(s)}</b>
              </button>
            ))}
          </section>
        ))}

        <p className={styles.foot}>
          Airport, seaport and lab busts are picked out from each report's headline. Busts at sea are
          hand-curated from news reports and placed at approximate positions. Routes on the map are
          illustrative, from public reporting.
        </p>
      </div>
    </div>
  );
}
