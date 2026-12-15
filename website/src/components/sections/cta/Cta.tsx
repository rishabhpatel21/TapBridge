import { Button } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { CTA } from '@/content/cta';
import styles from './Cta.module.css';

export function Cta() {
  return (
    <section className={styles.section} aria-labelledby="cta-title">
      <Reveal className={styles.card}>
        <h2 id="cta-title" className={styles.title}>
          {CTA.title}
        </h2>
        <p className={styles.body}>{CTA.body}</p>
        <div className={styles.actions}>
          <Button href={CTA.primary.href} variant="ink" size="lg">
            {CTA.primary.label}
          </Button>
          <Button
            href={CTA.secondary.href}
            variant="secondary"
            size="lg"
            className={styles.secondary}
          >
            {CTA.secondary.label}
          </Button>
        </div>
      </Reveal>
    </section>
  );
}
