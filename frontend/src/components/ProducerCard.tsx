import type { Seizure } from '../types';
import { CROP_DRUG, formatHa, type Producer } from './map/geo';
import styles from './ProducerCard.module.css';

/* The card that opens with a producer country's crop landmark: how much it
   grows and makes, where it goes, what the drug does to a person, and what of
   it has been seized in India on this map. Every figure links its source. */

interface Props {
  producer: Producer;
  seizures: Seizure[];
  onClose: () => void;
}

const kgLabel = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)} T` : `${Math.round(kg)} KG`);

export function ProducerCard({ producer: p, seizures, onClose }: Props) {
  const drug = CROP_DRUG[p.crop];
  const kinds: Seizure['drugType'][] = p.crop === 'COCA' ? ['cocaine'] : ['heroin', 'opium'];
  const inIndia = seizures.filter((s) => kinds.includes(s.drugType));
  const kg = inIndia.reduce((t, s) => t + (s.quantityKg || 0), 0);

  return (
    <aside className={styles.card} aria-label={`${p.country}: ${drug.drug.toLowerCase()} source file`}>
      <header className={styles.head}>
        <span>SOURCE FILE</span>
        <b>{p.country.toUpperCase()}</b>
        <button type="button" aria-label="Close" onClick={onClose}>×</button>
      </header>
      <div className={styles.body}>
      <div className={styles.tag}>{p.crop} → {drug.drug}</div>

      <dl className={styles.stats}>
        <div>
          <dt>GROWN</dt>
          <dd><a href={p.url} target="_blank" rel="noreferrer noopener">{formatHa(p.ha)}</a><small>{p.year}</small></dd>
        </div>
        <div>
          <dt>MAKES</dt>
          {p.output ? (
            <dd>
              <a href={p.output.url} target="_blank" rel="noreferrer noopener">~{p.output.tons.toLocaleString('en-IN')} T</a>
              <small>{p.output.what} · {p.output.year}</small>
            </dd>
          ) : (
            <dd className={styles.none}>NOT PUBLISHED<small>area only</small></dd>
          )}
        </div>
        <div>
          <dt>SEIZED IN INDIA</dt>
          <dd>{kgLabel(kg)}<small>{inIndia.length} {inIndia.length === 1 ? 'bust' : 'busts'} on this map</small></dd>
        </div>
      </dl>

      <section>
        <h3>WHERE IT GOES</h3>
        <ul>{p.goesTo.map((g) => <li key={g}>{g}</li>)}</ul>
        <a className={styles.src} href={p.goesToUrl} target="_blank" rel="noreferrer noopener">SOURCE ↗</a>
      </section>

      <section>
        <h3>WHAT {drug.drug} DOES TO A PERSON</h3>
        <p>{drug.madeFrom}</p>
        <ul>{drug.does.map((d) => <li key={d}>{d}</li>)}</ul>
        <h4>THE DANGER</h4>
        <ul className={styles.risk}>{drug.risks.map((d) => <li key={d}>{d}</li>)}</ul>
        <a className={styles.src} href={drug.url} target="_blank" rel="noreferrer noopener">NIDA ↗</a>
      </section>
      </div>
    </aside>
  );
}
