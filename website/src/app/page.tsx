import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';

export default function HomePage() {
  return (
    <>
      <SiteNav />
      <main id="main">
        <h1>TapBridge</h1>
      </main>
      <SiteFooter />
    </>
  );
}
