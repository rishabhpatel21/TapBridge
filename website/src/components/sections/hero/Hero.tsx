import Image from 'next/image';
import { Button } from '@/components/ui/Button';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Reveal } from '@/components/ui/Reveal';
import { HERO, HERO_TILES } from '@/content/hero';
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

      <Reveal className={styles.stage} delay={150}>
        <div className={styles.laptop}>
          <Image
            src="/screens/desktop-pair-dark.webp"
            alt="The TapBridge desktop app showing a pairing QR code"
            width={1024}
            height={640}
            priority
            sizes="(max-width: 900px) 92vw, 720px"
            className={`${styles.shot} ${styles.shotDark}`}
          />
          <Image
            src="/screens/desktop-pair-light.webp"
            alt=""
            aria-hidden="true"
            width={1024}
            height={640}
            sizes="(max-width: 900px) 92vw, 720px"
            className={`${styles.shot} ${styles.shotLight}`}
          />
        </div>
        <div className={styles.phone}>
          <PhoneFrame src="/screens/home.webp" alt="The TapBridge phone app home screen" priority />
        </div>
        <ul className={styles.tiles} aria-hidden="true">
          {HERO_TILES.map((tile, index) => (
            <li
              key={tile.label}
              className={styles.tile}
              style={{ animationDelay: `${index * 0.6}s` }}
            >
              {tile.letter}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}
