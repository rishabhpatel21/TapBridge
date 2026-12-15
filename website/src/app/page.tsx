import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';
import { Download } from '@/components/sections/download/Download';
import { Features } from '@/components/sections/features/Features';
import { Hero } from '@/components/sections/hero/Hero';
import { HowItWorks } from '@/components/sections/how-it-works/HowItWorks';

export default function HomePage() {
  return (
    <>
      <SiteNav />
      <main id="main">
        <Hero />
        <Download />
        <HowItWorks />
        <Features />
      </main>
      <SiteFooter />
    </>
  );
}
