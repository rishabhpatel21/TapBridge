import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';
import { Download } from '@/components/sections/download/Download';
import { Hero } from '@/components/sections/hero/Hero';

export default function HomePage() {
  return (
    <>
      <SiteNav />
      <main id="main">
        <Hero />
        <Download />
      </main>
      <SiteFooter />
    </>
  );
}
