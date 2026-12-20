import type { Metadata } from 'next';
import Clock from '@/components/Clock';
import { REPO_URL, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

/** Tells search engines what this is, since the clock itself is drawn in the browser. */
const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: SITE_NAME,
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  applicationCategory: 'UtilitiesApplication',
  operatingSystem: 'Any',
  browserRequirements: 'Requires JavaScript',
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  sameAs: REPO_URL,
  featureList: [
    'Exact time with milliseconds, synchronized to UTC every minute',
    'Live accuracy figure in milliseconds',
    'Shows how fast or slow your device’s clock is',
    'Seven-segment display in six colors, with up to three digits after the seconds',
    'All world time zones',
  ],
};

export default function Page() {
  return (
    <>
      <h1 className="sr-only">Precise Clock: the exact time with milliseconds, synced to UTC</h1>
      <Clock />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
    </>
  );
}
