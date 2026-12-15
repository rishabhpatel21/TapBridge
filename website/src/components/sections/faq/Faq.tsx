import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { FAQ } from '@/content/faq';
import styles from './Faq.module.css';

/** Native <details> keeps the accordion keyboard and screen-reader friendly. */
export function Faq() {
  return (
    <Section id="faq" labelledBy="faq-title">
      <SectionHeading id="faq-title" eyebrow={FAQ.eyebrow} title={FAQ.title} />
      <div className={styles.list}>
        {FAQ.items.map((item, index) => (
          <details key={item.question} className={styles.item} open={index === 0}>
            <summary className={styles.summary}>
              <span>{item.question}</span>
              <span className={styles.plus} aria-hidden="true" />
            </summary>
            <p className={styles.answer}>{item.answer}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
