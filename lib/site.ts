/** Facts about the site, shared by the pages, the metadata and the structured data. */

export const SITE_NAME = 'Precise Clock';
/** Vercel sets the variable to the production domain, so copies of this project get their own. */
export const SITE_URL = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? 'precise-clock.vercel.app'}`;
export const REPO_URL = 'https://github.com/plabradorjr/precise-clock';
export const ACCURACY_DOC_URL = `${REPO_URL}/blob/main/docs/accuracy.md`;
/** The heading of the same name in that document. */
export const COMPARISON_DOC_URL = `${ACCURACY_DOC_URL}#compared-with-other-online-clocks`;

export const SITE_TITLE = 'Precise Clock: The Online Clock That Shows How Accurate It Is';
export const SITE_DESCRIPTION =
  'Exact time with milliseconds, checked against a time server every minute. Off by 1 to 5 ms in our tests, with the full method published. Free and open source.';
