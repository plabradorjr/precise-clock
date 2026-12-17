# How accuracy is measured

This clock was **1 to 5 ms** from the reference in our tests, and claims to be within **±13 to 19 ms**. This page explains what those two numbers are, how the test was done and what it doesn't cover.

## Two different numbers

| | What it is | Where it comes from |
| --- | --- | --- |
| **Claimed limit (±)** | The furthest the time shown can be from UTC | Worked out live, on every device, at every sync |
| **Measured error** | How far it actually was from a reference | Tests on one day, described below |

The limit is always larger. It assumes the worst: that all of the unexplained network delay was in one direction.

## The claimed limit

The browser asks the server for the time and notes, on its own timer, when the request left (`t0`) and when the reply arrived (`t3`). The server notes when it received the request (`t1`) and when it replied (`t2`).

A message can't arrive before it was sent, so the difference between UTC and the browser's timer must lie between two values:

- at least `t2 − t3`
- at most `t1 − t0`

Each exchange gives one such range. A sync makes 6 to 8 exchanges and keeps the range that most of them agree on (Marzullo's algorithm). The clock uses the middle of it, and the ± is half its width. That comes to roughly half the fastest round trip, so it depends on how far away the server is.

The range is widened for every known source of error:

| Source | Allowance |
| --- | --- |
| Browser timer resolution | Measured on each device; 0.005 ms in Chrome |
| Server timestamp resolution | 0.01 ms |
| Server clock, on Vercel | 1 ms |
| Server clock, anywhere else | The uncertainty of its own NTP check, or 50 ms without one |
| Clock that stamps arrivals at the data center | 3 ms, plus 1 ms because the stamp is in whole milliseconds |
| Time since the last sync | 20 parts per million (1.2 ms a minute) until the device's own drift has been measured |

### The arrival stamp

On Vercel the time function starts 15 to 20 ms after the request reaches the data center. Counting that as network delay pushed the result off by several milliseconds, because it only happens on the way in. The `x-vercel-id` response header includes the time the request arrived, so the clock uses that in place of `t1`.

Vercel doesn't document this. If the header is missing, has another format or contradicts the other timestamps, it is ignored and `t1` is used. The 3 ms allowance comes from 400 requests answered by 81 different machines, where the slowest clock was about 2 ms behind.

## The first test: finding and fixing an error

**When and where:** December 15, 2026, from one Mac on a home connection near Chicago, about 25 ms from the server in Cleveland and back.

**The idea:** the clock and a reference both report how wrong the same computer's clock is. The gap between their answers is the clock's error. The computer's own clock doesn't need to be right.

**The reference:** 16 public NTP servers, among them NIST, Apple, Google, Cloudflare, Facebook and the NTP Pool. Each was asked 6 times, about 4 seconds apart, keeping its fastest reply. The reference is the median of the 8 servers with the shortest round trips. It was read before and after each comparison.

**The clock:** the same sync code the page runs, in Chrome, against the live server. Each result is the median of 10 separate syncs.

| Round | Version | Clock's answer | Reference, before and after | Difference |
| --- | --- | --- | --- | --- |
| 1 | With the arrival stamp | 2.8 ms slow | 1.1 and 2.1 ms slow | 1.2 ms |
| 2 | With the arrival stamp | 1.7 ms slow | 2.1 and 2.1 ms slow | 0.4 ms |
| 1 | Without it | 8.0 ms slow | 1.1 and 2.1 ms slow | 6.4 ms |
| 2 | Without it | 9.6 ms slow | 2.1 and 2.1 ms slow | 7.4 ms |

## The second test: the live site

Later the same evening, with the arrival stamp live on precise-clock.vercel.app. The connection was a little slower by then, 28 to 30 ms there and back. Two things were checked.

**Its syncs**, the same way as before. A positive number means the Mac was fast.

| Round | Clock's answer, median of 10 | Reference, before and after | Difference | Furthest single sync |
| --- | --- | --- | --- | --- |
| 1 | +0.6 ms | 0.0 and −1.3 ms | 1.2 ms | 3.6 ms |
| 2 | −0.5 ms | −1.3 and −0.6 ms | 0.5 ms | 5.5 ms |

**Its digits.** The time on the page was read at 300 frames in a row, adding one 60 Hz frame for the trip to the screen. Over three page loads the digits were 4.7, 3.4 and 2.5 ms behind the reference. Reading the page takes a moment, so part of that is the test itself.

## What the tests don't show

- **Other places.** The server is in Cleveland. From another continent the round trip is several times longer, and both the limit and the likely error grow with it.
- **Better than about 2 ms.** The 16 servers differed from each other by a few milliseconds, and the reference itself moved by about 1 ms during the test. Agreement closer than that is partly luck.
- **Lopsided connections.** If a home connection is slower in one direction, the clock and the reference are both shifted the same way, and this test can't see it.
- **The screen.** A 60 Hz screen redraws every 17 ms, and monitors add a delay of their own that a web page can't measure. The *Hand accuracy* figure includes the first but not the second.
- **Other clocks in general.** The comparison below is a handful of readings from one place.

## Compared with other online clocks

Same Mac, same evening, each set against the reference read within two minutes.

| Clock | Off by | Limit it claimed | What was read |
| --- | --- | --- | --- |
| This clock | 1 to 5 ms | ±14 to 19 ms | 20 syncs, the digits over 3 page loads, and the 3 rounds below |
| [time.gov](https://www.time.gov) | 17 to 25 ms | Doesn't show one | Its own "Your clock is off by", twice, by a person |
| [time.is](https://time.is) | 3 to 31 ms | ±32 to 53 ms | Its own "difference from Time.is", 4 times, by a person |
| [clock.zone](https://clock.zone) | 27 to 29 ms | ±86 to 180 ms | The digits over 3 page loads |

### Side by side

[time.gov](https://www.nist.gov/pml/time-and-frequency-division/about-timegov) and [time.is](https://time.is/robots.txt) don't permit use by other software, so a person opened them next to this clock and took screenshots. Each figure is how far the site said the Mac's clock was off: minus is slow, plus is fast.

| Time | Reference | This clock | time.gov | time.is |
| --- | --- | --- | --- | --- |
| 7:38 pm | −1.6 to −1.9 ms | −8 ms (±22) * | not read | −18 ms (±53) |
| 8:14 pm | −0.7 to −1.0 ms | +1 ms (±17) | not read | +2 ms (±37) |
| 8:19 pm | −2.1 to −3.5 ms | −2 ms (±15) | +22 ms | +28 ms (±51) |
| 8:20 pm | −2.1 to −3.5 ms | −1 ms (±14) | +20 ms | +10 ms (±32) |

\* Before the arrival stamp went live, so not counted in the 1 to 5 ms above.

### Notes

- **time.gov** doesn't say whether plus means fast or slow, so its range covers both: 23 to 25 ms off if plus is fast, 17 to 19 ms if it is slow. This is no reflection on NIST's clocks, which are far more exact than anything measured here. The page assumes the trip to the server takes as long as the trip back, and the gap comes from the network and the browser.
- **time.is** varied the most between visits. At 8:14 pm it was as close as this clock, given that the reference is only good to about 2 ms.
- **clock.zone** was read exactly the way this clock's digits were, and ran behind. It shows hundredths of a second, which by itself puts it 5 ms behind on average. Its "Your clock offset: −360 s" is not an error: it matches Chicago's time zone in minutes.
- Every clock that shows a limit stayed within it.
- These are a few readings from one place. The server nearest to you matters most, so the order could differ elsewhere.

## The Moon

Checked on December 16, 2026 against two independent sources.

**When each phase happens.** The moment the clock's math reaches each new moon, quarter and full moon was compared with the times published by the [US Naval Observatory](https://aa.usno.navy.mil/data/MoonPhases), for all 643 of them from 2024 to 2036.

| | Difference |
| --- | --- |
| Median | 14 minutes |
| 90% of them | within 32 minutes |
| Worst (last quarter, April 30, 2035) | 51 minutes |

**How much is lit.** Compared with [NASA's Horizons system](https://ssd.jpl.nasa.gov/horizons/) at 2,503 moments, every 7 hours through 2026 and 2027. The median difference was 0.08 percentage points and the worst was 0.32. Rounded to a whole percent, the clock shows the same figure 92% of the time and is otherwise one off.

**The picture.** The surface is NASA's [CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit/), whose color map was adapted from a composite of over 100,000 images taken by the Lunar Reconnaissance Orbiter, with heights from its laser altimeter. The light and shadow are calculated, with the relief exaggerated 3.5 times so that craters show at this size, and the whole picture is dimmed to keep the hands readable.

What it leaves out: it is always drawn north up, as from the northern hemisphere, without the tilt you see at your own location or the Moon's slight wobble. It is redrawn every 10 minutes. The names *New Moon*, *First Quarter*, *Full Moon* and *Last Quarter* are shown for about half a day either side of the exact moment.

## Check it yourself

On a Mac, or on Linux with `sntp` installed:

```bash
sntp time.nist.gov
```

The first number is how far your computer's clock is **behind**, in seconds: `+0.002` means 2 ms slow. Compare it with **Device clock** on the page. Run it a few times, at least 4 seconds apart, which is the limit NIST asks for.
