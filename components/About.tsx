import type { ReactNode } from 'react';
import { ACCURACY_DOC_URL, REPO_URL } from '@/lib/site';
import { DEFAULT_CONFIG } from '@/lib/time-sync';

interface Props {
  /** Level of the section headings: h2 on the page, h3 inside the panel. */
  heading: 'h2' | 'h3';
  /** The current accuracy on this device, where it is known. */
  live?: ReactNode;
}

/** What the clock does, how accurate it is and how that was measured. Shown in the panel and at /about. */
export default function About({ heading: H, live }: Props) {
  return (
    <div className="about">
      <p className="about-lead">
        Most clocks ask you to trust them. This one shows how far off it could be, and how we tested it.
      </p>
      <p>
        An ordinary clock shows whatever your device thinks the time is. Every minute, this one asks a time server, works
        out how wrong your device is, and shows the corrected time.
      </p>
      {live}

      <H>How accurate is it?</H>
      <p>
        <strong>It was off by about 1 millisecond in our test.</strong> A millisecond is a thousandth of a second; the blink of an eye
        takes a hundred or more.
      </p>
      <p>
        The ± figure on the clock is the limit, not the usual error: the furthest the time shown can be from UTC, the
        world’s reference time. It is roughly half the time a message takes to reach our server in Cleveland, Ohio, and
        come back. That is about ±13 ms near Chicago, and more from farther away.
      </p>
      <p>
        Your screen adds a little. Most screens redraw 60 times a second, so what you see can be up to 17 ms old.
      </p>

      <H>Where the time comes from</H>
      <ol>
        <li>
          <strong>The server.</strong> Its clock is kept in step by the data center and checked against public time
          servers run by Cloudflare and the NTP Pool. We allow it 1 ms of error.
        </li>
        <li>
          <strong>The question.</strong> Your browser asks the server for the time {DEFAULT_CONFIG.firstBurst} times
          when you open the page, then {DEFAULT_CONFIG.burst} times every minute. It notes exactly when each question
          left and each answer arrived.
        </li>
        <li>
          <strong>The math.</strong> An answer can’t arrive before it was sent, so each one sets an earliest and a latest
          possible time. The true time is where they all overlap. The clock shows the middle of that overlap, and the ±
          is half its width.
        </li>
        <li>
          <strong>In between.</strong> The clock runs on a steady timer in your device that isn’t affected when the
          device’s own clock is changed. After a few minutes it also corrects for that timer running fast or slow.
        </li>
      </ol>

      <H>How we measured the accuracy</H>
      <p>
        On December 15, 2026 we compared this clock with 16 public time servers, including those of NIST, which keeps
        official time in the United States. We asked both how wrong the same computer’s clock was. The gap between the
        two answers is this clock’s error: about 1 ms, over 20 checks.
      </p>
      <p>
        That was one computer on one home connection near Chicago, about 25 ms from the server there and back, and the
        comparison itself is only good to about 2 ms. Expect a larger error from farther away.{' '}
        <a href={ACCURACY_DOC_URL} target="_blank" rel="noopener">
          Full method and results
        </a>
      </p>

      <H>Is it an atomic clock?</H>
      <p>
        No. It is a web page that follows time servers, and those get their time from atomic clocks and GPS, directly or
        through other servers.
      </p>

      <H>Privacy</H>
      <p>
        No ads, no tracking and no cookies. Your settings stay in this browser.{' '}
        <a href={REPO_URL} target="_blank" rel="noopener">
          Read the code on GitHub
        </a>
      </p>
    </div>
  );
}
