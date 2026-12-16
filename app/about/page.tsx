import type { Metadata } from 'next';
import Link from 'next/link';
import About from '@/components/About';

export const metadata: Metadata = {
  title: { absolute: 'Online Clock Accuracy Test vs. time.gov, time.is, clock.zone' },
  description:
    'How accurate are online clocks? In our tests this one was off by 1 to 5 ms, time.gov by 17 to 25, time.is by 3 to 31 and clock.zone by about 28. See the method.',
  alternates: { canonical: '/about' },
};

export default function AboutPage() {
  return (
    <main className="about-page">
      <article>
        <p>
          <Link href="/">← Back to the clock</Link>
        </p>
        <h1>How accurate is this clock?</h1>
        <About heading="h2" />
      </article>
    </main>
  );
}
