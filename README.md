# Precise Clock

An online clock that shows the exact time and how accurate it is. It measures your device's error against a time server every minute, corrects it, and displays the remaining uncertainty in milliseconds. Live at [clock.scrubulate.com](https://clock.scrubulate.com).

It opens as an orange seven-segment LCD with tenths of a second, by itself. Settings can add the date, as SATURDAY DEC 19 2026 in the clock's segment digits and capitals, the time zone, an analog clock with a sweeping second hand and the Moon in its current phase as its face, and labelled readouts at the bottom: the live accuracy, the last sync and your device clock's error. Next.js 16 (App Router), built for Vercel.

- **Tap the menu key** (three bars) at the top right and choose *Settings* (or tap the stats at the bottom, or press `I`): what to show, time zone, 12/24-hour format, keep screen on, fullscreen, sync details and the analog accuracy stats. Choices are stored in this browser's `localStorage` only.
- **Settings → Show** turns each part of the screen on or off. One of the two clocks always stays on. Without the analog clock, the digital one is drawn larger in the middle.
- **Choose *About*** in the same menu (or press `?`) to read what the clock does, how accurate it is and how that was measured. The same text is at [`/about`](https://clock.scrubulate.com/about).
- **Tap the zone label** (or press `T`) to go straight to the time zones. Search by city, old or new names (Kiev/Kyiv), zone name ("japan", "jst", "cet") or offset ("+5:30").
- **Tap − or +** on the digital clock to show fewer or more digits after the seconds, from whole seconds to milliseconds. It starts at one (tenths) and remembers your choice. **Tap 24H** to switch between 24- and 12-hour time.
- **Tap the digital clock** (or press `C`) to change its color: orange, red or green, each as a backlit LCD or glowing on black like an LED clock.
- `S` syncs now, `F` or double-click toggles fullscreen. The EXIT key at the top left leaves it, like `Esc`.
- On iPhone, use *Share → Add to Home Screen* for a full-screen app (Safari on iPhone has no fullscreen API).
- On iPhone, Safari keeps the screen on only after a tap. After reloading the page or unlocking the phone, tap the clock once and *Keep screen on* takes hold again.

## What the figures mean

The readouts at the bottom, when shown (*Settings → Show → Accuracy, last sync and device clock*):

| Label | Example | Meaning |
| --- | --- | --- |
| **Atomic time** | ±13 ms | The furthest the time shown can be from UTC. It's a causal bound, not a statistical guess, so the real error is normally much smaller (see *Measured accuracy*), and it grows slowly between syncs. The dot beside it is green up to ±25 ms. The atomic clocks are those behind the data center's time service and the NTP servers that check it; if neither vouches for the server's clock, the label reads **Server time**. Before the first sync, after sleep, or if the server can't be reached, it says so instead. |
| **Last sync** | 12s ago | When the last sync finished. Syncs run every 60 s while the tab is visible. |
| **Device clock** | 1 ms slow | How far off your device's own clock is. "In use" means the clock is running on it until the next sync succeeds. |

Frame rate, missed frames and hand accuracy are in settings, under *Analog accuracy*.

## Analog accuracy

The hands only move when the screen is redrawn, so between frames they show a slightly old time. Settings measures this from the `requestAnimationFrame` timestamps (`lib/frame-stats.ts`).

- **Hand accuracy**: the furthest the hands were from true time in the last 10 s. It is the clock's ± plus the longest time one frame stayed on screen. On a steady 60 Hz screen that is about 17 ms, or 0.1° of the second hand; at 120 Hz it is about half that.
- **Frame rate**: frames drawn in the last second, next to the estimated refresh rate of the screen. Some browsers and power-saving modes cap pages below the real refresh rate, and the cap is what shows here.
- **Missed frames**: refreshes in the last 10 s that passed without a new frame. Each one leaves the hands in place for one more refresh.

## The Moon

The phase comes from the positions of the Sun and Moon (Meeus, *Astronomical Algorithms*, ch. 48) and is right to within an hour: 51 minutes at worst over 643 phases, see [docs/accuracy.md](docs/accuracy.md#the-moon). *New Moon*, *First Quarter*, *Full Moon* and *Last Quarter* are shown for about half a day either side of the exact moment. The picture is drawn as seen from the northern hemisphere, north up.

It is dimmed so that the hands stay readable at full moon, and redrawn every 10 minutes.

`public/moon.webp` holds the brightness and relief of the near side, so craters are shaded for the current direction of the Sun. It is built by `scripts/build-moon.mjs` from the [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) by NASA's Scientific Visualization Studio.

## How the time is obtained

```
 Cloudflare and NTP Pool time servers
                   | checked about
                   v every 5 minutes
+--------------------------------------+
|  OUR SERVER                          |
|  notes when each request arrives     |
|  and when each reply leaves          |
+--------------------------------------+
         ^                   |
 request |                   | reply
         |                   v
+--------------------------------------+
|  YOUR BROWSER, once a minute         |
|  each reply sets an earliest and a   |
|  latest possible time; keep the      |
|  range most of them agree on         |
+--------------------------------------+
         |                   |
  middle |                   | half the
         v                   v width
+-----------------+ +------------------+
|  CORRECTED TIME | |  ACCURACY (±)    |
|  your device +  | |  grows a little  |
|  the correction | |  until next sync |
+-----------------+ +------------------+
         |                   |
         v                   v
 hands and digits,  the strip at the
 every frame        bottom, each second
```

The clock corrects only what it shows; a web page can't set the device's own clock. Each new sync replaces the last correction at once. If a sync fails, the last good correction stays in use while it tries again, after 2 seconds at first and up to a minute later.

1. **Server timestamps** (`app/api/time/route.ts`, Node runtime). `process.hrtime` is anchored to the exact instant `Date.now()` ticks, bracketed by monotonic reads, so timestamps have ~10 µs resolution instead of 1 ms. `t1` is the first statement and `t2` the last, so all server work counts as hold time and is excluded from the round trip.
2. **Server clock verification** (`lib/server/ntp.ts`). Each warm instance runs SNTP against `time.cloudflare.com`, `0.pool.ntp.org` and `1.pool.ntp.org`. These are all non-leap-smearing sources; Google and AWS smear, and mixing the two kinds is discouraged. The results are fused with Marzullo's algorithm, which outvotes a bad server. On Vercel the platform clock is allowed 1 ms of error and only corrected if NTP proves it wrong (offset larger than the error bound). Anywhere else, such as a laptop running `npm run dev`, the server follows NTP and counts its uncertainty in the ±, so expect a larger figure there.
3. **Browser sync** (`lib/time-sync.ts`, `lib/browser.ts`). Each sync is a burst of 8 requests (6 thereafter). Each request is timed with the Resource Timing API (`requestStart`/`responseStart`). Those are network-stack timestamps, so DNS, TLS and main-thread delays drop out. Every exchange gives a hard interval for the clock offset: a reply can't arrive before it was sent. The intervals are intersected with Marzullo's algorithm. The midpoint is the estimate and the half-width is the displayed ±. The remaining error is only the asymmetry between the *fastest* outbound and return paths. On Vercel the function starts 15 to 20 ms after the request reaches the data center, which would count as asymmetry, so the arrival time in the `x-vercel-id` response header is used instead (with 3 ms allowed for that clock). Vercel doesn't document that part of the header; if it ever changes, the app goes back to the function's own timestamps.
4. **Between syncs**, time runs on the monotonic clock (`performance.now()`). After a few minutes the engine measures that clock's drift (ppm) and corrects for it. Until then it assumes 20 ppm when growing the ±.
5. **Sleep and clock changes.** macOS and iOS pause `performance.now()` during sleep. The engine detects this by comparing it with `Date.now()`. It falls back to the device clock (minus its measured error) for the moment until a fresh sync. It also resyncs when the tab returns or the network comes back, and stops polling while the tab is hidden.
6. **Display latency.** Each frame shows the time at which it will actually reach the screen (one frame after `requestAnimationFrame`).
7. **Cross-origin isolation** (COOP/COEP headers in `next.config.ts`) raises Chromium's timer resolution from 100 µs to 5 µs, which tightens every interval.

## Measured accuracy

Tested on December 15, 2026 from a home connection near Chicago, 25 to 30 ms from the server and back, against 16 NTP servers including NIST's:

| Clock | Off by | Limit it claimed |
| --- | --- | --- |
| This clock | 1 to 5 ms | ±14 to 19 ms |
| time.gov (2 readings) | 17 to 25 ms | not shown |
| time.is (4 readings) | 3 to 31 ms | ±32 to 53 ms |
| clock.zone (3 page loads) | 27 to 29 ms | ±86 to 180 ms |

Results elsewhere will differ, mostly with distance from each site's server. [docs/accuracy.md](docs/accuracy.md) has the method, every result and what they don't cover.

## Deploy to Vercel

```bash
npm install
npx vercel --prod        # or push to GitHub and import the repo in Vercel
```

- **Region.** `vercel.json` pins the function to `cle1` (Cleveland), the closest Vercel region to Chicago. Precision is roughly half the round trip to the function region, so pick the region nearest wherever you'll use it most.
- **Check NTP after deploying.** Open `https://<your-app>/api/time?debug`. If `ntp` is non-null, the server clock is NTP-verified. If `diagnostics.errors` shows timeouts, Vercel is blocking outbound UDP. The app then uses the platform clock and says so in settings; nothing else changes.
- **Optional env vars.** `NTP_SERVERS="host[:port],host"` overrides the sources. `NTP_DISABLE=1` turns NTP off. `SITE_URL="https://your-domain"` sets the address given to search engines and shared links; set it if you deploy your own copy.
- **Cost.** About 6 function invocations per minute per *visible* tab. An always-on display uses ~260k invocations a month, about a quarter of the Hobby plan's 1M. Raise `intervalMs` in `lib/time-sync.ts` to cut that.

## Caveats

- `Cross-Origin-Embedder-Policy: require-corp` blocks cross-origin resources that don't opt in. If you add third-party scripts, images or embeds later, they need CORP/CORS headers, or you can remove the two isolation headers and accept 100 µs timers. The Vercel toolbar on preview deployments is blocked for the same reason.
- Monitors and TVs add their own input lag on top of the one-frame compensation. A web page can't measure it, so hand accuracy doesn't include it.
- Firefox with `privacy.resistFingerprinting` coarsens timers heavily. The ± shows that honestly.

## Development

```bash
npm run dev        # http://localhost:3000
npm test           # 53 unit tests: interval fusion, sync engine (simulated network, drift, sleep), NTP client, frame stats, moon, zones
npm run typecheck
npm run build
```

```
app/api/time/route.ts     time endpoint
app/page.tsx, layout.tsx  static shell (served from the CDN)
app/about/page.tsx        the about page
app/robots.ts, sitemap.ts for search engines; the site's name and description are in lib/site.ts
components/Clock.tsx      render loop, date, stats strip, preferences, wake lock
components/AnalogFace.tsx the dial
components/Settings.tsx   settings panel with sync and accuracy stats
components/About.tsx      the text behind About in the menu and at /about
components/Panel.tsx      the sheet both of them open in
components/Menu.tsx       the menu key at the top right
components/DigitalFace.tsx the orange LCD
components/Moon.tsx       the face of the dial: the Moon and the name of its phase
components/ZonePicker.tsx zone search
lib/time-sync.ts          sync engine (framework-free)
lib/interval.ts           Marzullo interval fusion
lib/browser.ts            HTTP exchange with Resource Timing
lib/segments.ts           seven-segment digit shapes
lib/moon.ts               phase of the Moon and its shading
lib/frame-stats.ts        frame rate, missed frames, hand accuracy
lib/server/               high-resolution clock, SNTP client, NTP state
lib/tz.ts, format.ts, prefs.ts
tests/                    Vitest suites
docs/accuracy.md          how accuracy is measured
```

## License

[MIT](LICENSE). The Moon picture is built from NASA images, which are in the public domain.
