import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';
import { Cta } from '@/components/sections/cta/Cta';
import { Download } from '@/components/sections/download/Download';
import { Faq } from '@/components/sections/faq/Faq';
import { Features } from '@/components/sections/features/Features';
import { Feedback } from '@/components/sections/feedback/Feedback';
import { Hero } from '@/components/sections/hero/Hero';
import { HowItWorks } from '@/components/sections/how-it-works/HowItWorks';
import { Screens } from '@/components/sections/screens/Screens';
import { Security } from '@/components/sections/security/Security';
import { Together } from '@/components/sections/together/Together';
import { FEATURE_FLAGS } from '@/config/site';

export default function HomePage() {
  return (
    <>
      <SiteNav />
      <main id="main">
        <Hero />
        <Download />
        <HowItWorks />
        <Together />
        <Features />
        <Security />
        <Screens />
        {FEATURE_FLAGS.showFeedback ? <Feedback /> : null}
        <Faq />
        <Cta />
      </main>
      <SiteFooter />
    </>
  );
}
