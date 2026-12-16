import type { Metadata } from 'next';
import Link from 'next/link';
import About from '@/components/About';

export const metadata: Metadata = {
  title: { absolute: 'Online Clock Accuracy Test: This Clock, time.is, clock.zone' },
  description:
    'How accurate are online clocks? In our tests this one was off by 1 to 5 ms, time.is by 3 to 16 ms and clock.zone by about 28 ms. See the method and its limits.',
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
