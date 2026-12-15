import { Button } from '@/components/ui/Button';
import { HERO } from '@/content/hero';
import { DeviceScene } from './DeviceScene';
import styles from './Hero.module.css';

export function Hero() {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.copy}>
        <p className={styles.chip}>
          <span className={styles.dot} aria-hidden="true" />
          {HERO.chip}
        </p>
        <h1 id="hero-title" className={styles.title}>
          {HERO.title}
        </h1>
        <p className={styles.subtitle}>{HERO.subtitle}</p>
        <div className={styles.actions}>
          <Button href={HERO.primaryCta.href} size="lg">
            {HERO.primaryCta.label}
          </Button>
          <Button href={HERO.secondaryCta.href} size="lg" variant="secondary">
            {HERO.secondaryCta.label}
          </Button>
        </div>
        <p className={styles.note}>{HERO.note}</p>
      </div>
      <div className={styles.stage}>
        <DeviceScene />
      </div>
    </section>
  );
}
