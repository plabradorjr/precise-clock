/** Facts about the site, shared by the pages, the metadata and the structured data. */

export const SITE_NAME = 'Precise Clock';
/** The main address, for search engines and shared links. Set SITE_URL to change it in a copy of this project. */
export const SITE_URL = process.env.SITE_URL ?? 'https://clock.scrubulate.com';
export const REPO_URL = 'https://github.com/plabradorjr/precise-clock';
/** The README section of the same name. */
export const HOW_IT_WORKS_URL = `${REPO_URL}#how-the-time-is-obtained`;
export const ACCURACY_DOC_URL = `${REPO_URL}/blob/main/docs/accuracy.md`;
/** The heading of the same name in that document. */
export const COMPARISON_DOC_URL = `${ACCURACY_DOC_URL}#compared-with-other-online-clocks`;

export const MOON_MAP_URL = 'https://science.nasa.gov/svs/cgi-moon-kit/';

export const SITE_TITLE = 'Precise Clock: The Online Clock That Shows How Accurate It Is';
export const SITE_DESCRIPTION =
  'Exact time with milliseconds from atomic clocks, not your device’s clock. Synced every minute and checked against NTP time servers. Off by 1 to 5 ms in our tests.';
