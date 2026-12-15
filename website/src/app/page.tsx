import { JsonLd } from '@/components/seo/JsonLd';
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
import { FEATURE_FLAGS, getSiteUrl } from '@/config/site';
import { FAQ } from '@/content/faq';
import { faqJsonLd, softwareJsonLd, websiteJsonLd } from '@/lib/seo';

export default function HomePage() {
  const siteUrl = getSiteUrl();
  return (
    <>
      <JsonLd data={websiteJsonLd(siteUrl)} />
      <JsonLd data={softwareJsonLd(siteUrl)} />
      <JsonLd data={faqJsonLd(FAQ.items)} />
      <SiteNav />
      <main id="main">
        <Hero />
        <Download />
        <HowItWorks />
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
