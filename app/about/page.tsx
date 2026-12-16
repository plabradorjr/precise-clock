import type { Metadata } from 'next';
import Link from 'next/link';
import About from '@/components/About';

export const metadata: Metadata = {
  title: 'How Accurate Is This Clock?',
  description:
    'About 1 ms from 16 reference time servers in our test. How this online clock gets the exact time, what its ± figure means, and how the accuracy was measured.',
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
