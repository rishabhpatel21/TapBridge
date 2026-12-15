import { Reveal } from '@/components/ui/Reveal';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { FEEDBACK } from '@/content/feedback';
import styles from './Feedback.module.css';

/** Built but hidden behind FEATURE_FLAGS.showFeedback until real quotes exist. */
export function Feedback() {
  return (
    <Section id="feedback" labelledBy="feedback-title">
      <SectionHeading id="feedback-title" eyebrow={FEEDBACK.eyebrow} title={FEEDBACK.title} />
      <ul className={styles.grid}>
        {FEEDBACK.quotes.map((item, index) => (
          <Reveal as="li" key={index} delay={index * 80} className={styles.card}>
            <blockquote className={styles.quote}>{item.quote}</blockquote>
            <p className={styles.author}>
              {item.author}
              <span className={styles.role}>{item.role}</span>
            </p>
          </Reveal>
        ))}
      </ul>
      <p className={styles.status}>{FEEDBACK.status}</p>
    </Section>
  );
}
