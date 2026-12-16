import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS } from '@/content/screens';
import styles from './Screens.module.css';

const { slides } = SCREENS;

/**
 * A bento grid of app screens. Portrait phones take a tall cell and sideways phones a wide one,
 * so every screen shows at once with no carousel to operate.
 */
export function Screens() {
  return (
    <Section id="screens" labelledBy="screens-title">
      <SectionHeading id="screens-title" eyebrow={SCREENS.eyebrow} title={SCREENS.title} />

      <ul className={styles.grid}>
        {slides.map((slide) => (
          <li key={slide.src} className={styles.cell} data-shape={slide.shape ?? 'portrait'}>
            <figure className={styles.card}>
              <PhoneFrame
                src={slide.src}
                alt={slide.alt}
                shape={slide.shape}
                className={styles.phone}
              />
              <figcaption className={styles.label}>{slide.caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </Section>
  );
}
