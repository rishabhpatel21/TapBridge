import { Reveal } from '@/components/ui/Reveal';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SECURITY } from '@/content/security';
import styles from './Security.module.css';

const { diagram } = SECURITY;
const CARD_CURSOR = { 'data-cursor': 'frame', 'data-spotlight': '' } as const;

export function Security() {
  return (
    <Section id="security" labelledBy="security-title">
      <SectionHeading
        id="security-title"
        eyebrow={SECURITY.eyebrow}
        title={SECURITY.title}
        description={SECURITY.description}
      />
      <Reveal className={styles.diagram} data={CARD_CURSOR}>
        <div className={styles.node}>
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="7" y="2" width="10" height="20" rx="2.5" />
            <path d="M11 18h2" />
          </svg>
          <span>{diagram.phone}</span>
        </div>
        <div className={styles.link} aria-hidden="true">
          <span className={styles.line} />
          <span className={styles.pill}>{diagram.link}</span>
          <span className={styles.line} />
        </div>
        <div className={styles.node}>
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8M12 16v4" />
          </svg>
          <span>{diagram.pc}</span>
        </div>
        <p className={styles.note}>{diagram.note}</p>
      </Reveal>

      <ul className={styles.points}>
        {SECURITY.points.map((point, index) => (
          <Reveal as="li" key={point.title} delay={index * 70} className={styles.point}>
            <h3 className={styles.pointTitle}>{point.title}</h3>
            <p className={styles.pointBody}>{point.body}</p>
          </Reveal>
        ))}
      </ul>
    </Section>
  );
}
