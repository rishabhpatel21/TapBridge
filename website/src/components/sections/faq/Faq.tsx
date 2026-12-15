'use client';

import { useId, useState } from 'react';
import { Reveal } from '@/components/ui/Reveal';
import { Section } from '@/components/ui/Section';
import { CONTACT_EMAIL } from '@/config/site';
import { FAQ } from '@/content/faq';
import { splitSentences, stepIndex } from '@/lib/faq';
import { FaqLabel } from './FaqLabel';
import styles from './Faq.module.css';

const { items } = FAQ;

/**
 * Help-center style FAQ: one answer open at a time, the open question in focus and the rest
 * dimmed. Chevrons and arrow keys step through the questions.
 */
export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const uid = useId();

  const toggle = (index: number) => setOpen((current) => (current === index ? null : index));
  const step = (direction: -1 | 1) =>
    setOpen((current) => stepIndex(current, direction, items.length));

  const atStart = open !== null && open <= 0;
  const atEnd = open !== null && open >= items.length - 1;

  return (
    <Section id="faq" labelledBy="faq-title">
      <div className={styles.layout}>
        <aside className={styles.rail}>
          <FaqLabel text={FAQ.label} />
          <p className={styles.contact}>
            <span>{FAQ.contactPrompt}</span>
            <a href={`mailto:${CONTACT_EMAIL}`} className={styles.contactLink}>
              {CONTACT_EMAIL}
            </a>
          </p>
        </aside>

        <div className={styles.main}>
          <h2 id="faq-title" className={styles.title}>
            {FAQ.title}
          </h2>
          <p className={styles.category}>
            <span>{FAQ.category}</span>
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M3 7l9 6 9-6" />
            </svg>
          </p>

          <Reveal>
            <ul className={`${styles.list} ${open !== null ? styles.focused : ''}`}>
              {items.map((item, index) => {
                const isOpen = open === index;
                const buttonId = `${uid}-q-${index}`;
                const panelId = `${uid}-a-${index}`;
                return (
                  <li
                    key={item.question}
                    className={`${styles.item} ${isOpen ? styles.itemOpen : ''}`}
                  >
                    <h3 className={styles.heading}>
                      <button
                        type="button"
                        id={buttonId}
                        className={styles.question}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggle(index)}
                      >
                        <span className={styles.questionText}>{item.question}</span>
                      </button>
                    </h3>
                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={buttonId}
                      className={`${styles.panel} ${isOpen ? styles.panelOpen : ''}`}
                    >
                      <div className={styles.panelInner}>
                        <div className={styles.answer}>
                          <span className={styles.rule} aria-hidden="true" />
                          <p className={styles.text}>
                            {splitSentences(item.answer).map((sentence, lineIndex) => (
                              <span
                                key={lineIndex}
                                className={styles.line}
                                style={{ '--i': lineIndex } as React.CSSProperties}
                              >
                                {sentence}{' '}
                              </span>
                            ))}
                          </p>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Reveal>
        </div>

        <div className={styles.nav}>
          <button
            type="button"
            className={styles.chevron}
            onClick={() => step(-1)}
            disabled={atStart}
            aria-label="Previous question"
          >
            <svg
              width="28"
              height="16"
              viewBox="0 0 28 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M2 14L14 3l12 11" />
            </svg>
          </button>
          <button
            type="button"
            className={styles.chevron}
            onClick={() => step(1)}
            disabled={atEnd}
            aria-label="Next question"
          >
            <svg
              width="28"
              height="16"
              viewBox="0 0 28 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M2 2l12 11L26 2" />
            </svg>
          </button>
        </div>
      </div>
    </Section>
  );
}
