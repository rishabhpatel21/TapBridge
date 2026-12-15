import { FeatureIcon } from '@/components/ui/FeatureIcon';
import { Reveal } from '@/components/ui/Reveal';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { FEATURES } from '@/content/features';
import styles from './Features.module.css';

const STAGGER_MS = 70;
const CARD_CURSOR = { 'data-cursor': 'frame', 'data-spotlight': '' } as const;

export function Features() {
  return (
    <Section id="features" labelledBy="features-title">
      <SectionHeading id="features-title" eyebrow={FEATURES.eyebrow} title={FEATURES.title} />
      <ul className={styles.grid}>
        {FEATURES.items.map((feature, index) => (
          <Reveal
            as="li"
            key={feature.title}
            delay={(index % 4) * STAGGER_MS}
            className={styles.card}
            data={CARD_CURSOR}
          >
            <span className={styles.icon}>
              <FeatureIcon name={feature.icon} />
            </span>
            <h3 className={styles.title}>{feature.title}</h3>
            <p className={styles.body}>{feature.body}</p>
          </Reveal>
        ))}
      </ul>
    </Section>
  );
}
