import { ACCURACY_DOC_URL, COMPARISON_DOC_URL, HOW_IT_WORKS_URL, MOON_MAP_URL, REPO_URL } from '@/lib/site';

interface Props {
  /** Level of the section headings: h2 on the page, h3 inside the panel. */
  heading: 'h2' | 'h3';
}

/** Measured on December 15, 2026; docs/accuracy.md has the readings behind each row. */
const COMPARISON = [
  { clock: 'This clock', off: '1 to 5 ms', limit: '±14 to 19 ms' },
  { clock: 'time.gov', off: '17 to 25 ms', limit: 'not shown' },
  { clock: 'time.is', off: '3 to 31 ms', limit: '±32 to 53 ms' },
  { clock: 'clock.zone', off: '27 to 29 ms', limit: '±86 to 180 ms' },
];

/** From the time servers to the screen, 40 characters wide. The README has the same drawing. */
const WORKFLOW = ` Cloudflare and NTP Pool time servers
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
 hands and digits,  the line at the top,
 every frame        each second`;

/** What the clock does, how accurate it is and how that was measured. Shown in the panel and at /about. */
export default function About({ heading: H }: Props) {
  return (
    <div className="about">
      <H>How accurate is it?</H>
      <p>
        During{" "}
        <a href={COMPARISON_DOC_URL} target="_blank" rel="noopener">
          our small test
        </a>
        , this online clock was more accurate than time.gov, time.is, and
        clock.zone.
      </p>
      <p>
        <strong>Off by 1 to 5 milliseconds in our tests.</strong> The ± on the
        clock is the most it could be off. It grows with your distance from our
        server in Ohio. Your screen can add up to 17 ms more.
      </p>

      <H>Not your device’s clock</H>
      <p>
        Many online clocks just show your computer’s or phone’s own time, so
        they are only as right as the device. This one doesn’t rely on it.
        Every minute it measures how far your device’s clock is off and
        corrects for it. Settings shows by how much.
      </p>

      <H id="how-it-compares">How it compares</H>
      <table>
        <thead>
          <tr>
            <th scope="col">Clock</th>
            <th scope="col">Off by</th>
            <th scope="col">Its own limit</th>
          </tr>
        </thead>
        <tbody>
          {COMPARISON.map((c) => (
            <tr key={c.clock}>
              <th scope="row">{c.clock}</th>
              <td>{c.off}</td>
              <td>{c.limit}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        This was the most accurate of the four online clocks we tested, in a
        small test near Chicago: one evening, one computer and a few readings
        each. A clock with a server closer to you may do better. time.gov runs
        on the official US atomic clocks; its gap comes from the trip to your
        browser.
      </p>

      <H>How we tested it</H>
      <p>
        On December 15, 2026 we compared it with 16 public time servers,
        including the US government’s. That comparison is good to about 2 ms.{" "}
        <a href={ACCURACY_DOC_URL} target="_blank" rel="noopener">
          Full method and results
        </a>
      </p>

      <H>How it works</H>
      <ol>
        <li>
          Your browser asks our server for the time several times, and notes
          when each question left and each answer arrived.
        </li>
        <li>
          An answer can’t arrive before it was sent, so each one narrows down
          what the true time can be. The clock shows the middle of what is left.
        </li>
        <li>
          Our server gets its time from atomic clocks, through its data
          center’s time service. Every few minutes it is checked against public
          NTP time servers from Cloudflare and the NTP Pool, and corrected if
          it has drifted.
        </li>
      </ol>
      <pre
        role="img"
        aria-label="Diagram: our server is checked against public time servers. Your browser exchanges requests with it once a minute and finds the range the true time must be in. The middle gives the corrected time, shown by the hands and digits. Half the width gives the accuracy, shown at the top."
      >
        {WORKFLOW}
      </pre>
      <p>
        <a href={HOW_IT_WORKS_URL} target="_blank" rel="noopener">
          Read more on how it works in the code
        </a>
      </p>

      <H>The Moon is real too</H>
      <p>
        Its surface comes from{" "}
        <a href={MOON_MAP_URL} target="_blank" rel="noopener">
          NASA photos
        </a>
        , over 100,000 of them, taken by the Lunar Reconnaissance Orbiter and
        joined into one map. The clock adds the light and shadow live, from
        where the Sun is now.
      </p>
      <p>
        <strong>The phase is right to within an hour.</strong> We checked 643
        new, quarter and full moons from 2024 to 2036 against the US Naval
        Observatory, and the furthest was 51 minutes off. The share that is lit
        was within half a percentage point of NASA’s figures. It is drawn the
        way it looks from the northern hemisphere.
      </p>

      <p>
        No ads, tracking or cookies. The code is open source:{" "}
        <a href={REPO_URL} target="_blank" rel="noopener">
          read it on GitHub
        </a>
        .
      </p>
    </div>
  );
}
