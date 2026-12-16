# How accuracy is measured

This clock was about **1 ms** from the reference in our test, and claims to be within about **±13 ms**. This page explains what those two numbers are, how the test was done and what it doesn't cover.

## Two different numbers

| | What it is | Where it comes from |
| --- | --- | --- |
| **Claimed limit (±)** | The furthest the time shown can be from UTC | Worked out live, on every device, at every sync |
| **Measured error** | How far it actually was from a reference | A test on one day, described below |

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

## The test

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

## What the test doesn't show

- **Other places.** The server is in Cleveland. From another continent the round trip is several times longer, and both the limit and the likely error grow with it.
- **Better than about 2 ms.** The 16 servers differed from each other by a few milliseconds, and the reference itself moved by about 1 ms during the test. Agreement closer than that is partly luck.
- **Lopsided connections.** If a home connection is slower in one direction, the clock and the reference are both shifted the same way, and this test can't see it.
- **The screen.** A 60 Hz screen redraws every 17 ms, and monitors add a delay of their own that a web page can't measure. The *Hand accuracy* figure includes the first but not the second.
- **Other clocks, beyond one reading.** See below.

## Compared with time.is

One side-by-side reading on the same Mac, on the evening of December 15, 2026. The reference, read within two minutes, put the Mac 1.6 to 1.9 ms slow.

| | Said the Mac was | Difference from the reference | Claimed limit |
| --- | --- | --- | --- |
| This clock, with the arrival stamp (median of 10 syncs) | 2.3 ms slow | about 1 ms | ±13 to 15 ms |
| This clock, without it (as shown on the page) | 8 ms slow | about 6 ms | ±22 ms |
| time.is (as shown on the page) | 18 ms off | about 16 ms | ±53 ms |

All three were within their own limits. A single reading from one place doesn't show how either site does in general, and time.is doesn't allow automated visits, so this can't be repeated by a script.

## Check it yourself

On a Mac, or on Linux with `sntp` installed:

```bash
sntp time.nist.gov
```

The first number is how far your computer's clock is **behind**, in seconds: `+0.002` means 2 ms slow. Compare it with **Device clock** on the page. Run it a few times, at least 4 seconds apart, which is the limit NIST asks for.
