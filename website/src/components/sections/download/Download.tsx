'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Reveal } from '@/components/ui/Reveal';
import { DOWNLOAD, PLATFORMS } from '@/content/download';
import { GITHUB_URL } from '@/config/site';
import { LogoMark } from '@/components/ui/Logo';
import styles from './Download.module.css';

export function Download() {
  const [active, setActive] = useState(0);
  const uid = useId();
  const platform = PLATFORMS[active] ?? PLATFORMS[0]!;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (active + step + PLATFORMS.length) % PLATFORMS.length;
    setActive(next);
    document.getElementById(`${uid}-tab-${next}`)?.focus();
  }

  return (
    <Section id="download" labelledBy="download-title">
      <SectionHeading id="download-title" eyebrow={DOWNLOAD.eyebrow} title={DOWNLOAD.title} />
      <Reveal className={styles.wrap}>
        <div
          className={styles.tabs}
          role="tablist"
          aria-label="Operating system"
          onKeyDown={onKeyDown}
        >
          {PLATFORMS.map((item, index) => (
            <button
              key={item.id}
              id={`${uid}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-controls={`${uid}-panel`}
              tabIndex={index === active ? 0 : -1}
              className={`${styles.tab} ${index === active ? styles.tabActive : ''}`}
              onClick={() => setActive(index)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          id={`${uid}-panel`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${active}`}
          className={styles.card}
          data-cursor="frame"
          data-spotlight=""
        >
          <LogoMark size={56} />
          <div className={styles.info}>
            <h3 className={styles.cardTitle}>{platform.title}</h3>
            <p className={styles.meta}>{platform.requirement}</p>
          </div>
          <button type="button" className={styles.disabled} disabled>
            {DOWNLOAD.status}
          </button>
        </div>

        <div className={styles.phone}>
          <h3 className={styles.phoneTitle}>{DOWNLOAD.phoneTitle}</h3>
          <ul className={styles.stores}>
            {DOWNLOAD.stores.map((store) => (
              <li key={store} className={styles.store}>
                <span>{store}</span>
                <span className={styles.soon}>{DOWNLOAD.status}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className={styles.note}>
          {DOWNLOAD.statusNote}{' '}
          <a href={GITHUB_URL} rel="noopener noreferrer" className={styles.noteLink}>
            View on GitHub
          </a>
        </p>
      </Reveal>
    </Section>
  );
}
