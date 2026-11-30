# CLAUDE.md

Guidance for Claude Code working in this repository. Read this first.

## What this is
Pool Plant Simulator: a single-file browser app (`index.html`) simulating the free-chlorine and pH control loops for three pools at Pelican Park Recreation Centre, plus a deterministic PID auto-tuner. It started in a claude.ai chat. This file carries that chat's context over.

## How to work on it
- **Run the app:** open `index.html` in a browser. There's no build step and no dependencies.
- **Run the tuner:** `node tools/tune.js [spa leisure lap] [--no-d-compare]`. It loads the model and defaults straight out of `index.html`, so there's one source of truth.
- **Structure:** `<script id="core">` in `index.html` holds the model and tuner (pure functions, no DOM). The second `<script>` holds the UI. The auto-tune Web Worker is built from the core script's text, so the core must stay DOM-free and self-contained.
- **Determinism:** the tuner uses seeded RNG (mulberry32, seeds 11 and 29). The same inputs must give identical gains. Check this after any core change by running the tuner twice and comparing.
- **Design:** calm and uncluttered, built around progressive disclosure. Chlorine is DPD pink (`--dpd`), pH is phenol-red orange (`--phenol`), and pool teal (`--water`) is for controls and the actual-water line. The font is Atkinson Hyperlegible Next. Show one chart at a time; extra layers are opt-in tick boxes. Don't add visual clutter.
- **The owner** works in pool plant operations, not as a professional developer. Explain control-theory choices in plain language.

A browser simulator of the free-chlorine and pH control loops for the three pools at Pelican Park Recreation Centre (Hastings, Victoria). It models a ProMinent Dulcomarin II controller, ProCal calcium hypochlorite granule feeders and CO₂ pH control. It also includes a deterministic auto-tuner that searches for PID settings.

Live page: https://claude.ai/artifact/FtAhKbUBxrSVUE6jzCURwa

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app in one file. `<script id="core">` holds the model and tuner. The second script holds the UI. |
| `tools/tune.js` | Command-line tuner. Runs the same core and defaults as the page. `node tools/tune.js [spa leisure lap] [--no-d-compare]` |

To run the page, open `index.html` in a browser. There's no build step and no dependencies. The only external request is the Atkinson Hyperlegible Next font from Google Fonts.

## The real plant (what's known)

| | Spa | Leisure pool | 25 m pool |
|---|---|---|---|
| Volume | 12 m³ | 76 m³ | 660 m³ |
| Chlorine feeder | ProCal | ProCal, full size (not Mini) | ProCal, same size as the leisure unit |
| CO₂ flow when solenoid open | 8 L/min | 10 L/min | 10 L/min |
| Chlorine control | P, set point 4.2, Xp 6 | P, set point 2.5, Xp 3 | P, set point and Xp not checked (2.5 and 3 assumed) |
| Alarm lines (read off trend screens) | 3.0 and 7.1 | about 1.0 and 5.4 | 0.9 and 5.9 |

**Relay module, spa (DXMaP):** P2 is PWM acid (the CO₂ solenoid) and P3 is PWM disinfectant (the ProCal). Both use a 60 s cycle with a 5 s minimum ON time. P1 is the system alarm and P4 is UV enable.

**Chlorine probes:** CLE 3.0, used on the 0–10 ppm range. CTE total chlorine module, with combined chlorine displayed.

**Change history**
- 23 Nov 2026: spa Xp changed from 3.8 to 6. Swings dropped from about 3.1–6.3 mg/L to about 3.1–3.9.
- 26 Nov 2026: spa set point raised from 4.0 to 4.2, to lift the troughs off the 3.0 alarm line.
- 29 Nov 2026: leisure Xp changed from 1.5 to 3.0. Before the change it cycled from about 1.7 to 4.6, peaking at 6.1. The first peak after the change was about 4.0.
- 29 Nov 2026: 25 m pool checked and found steady at about 2.3–2.5. No change made.

## The model, in brief

- **Controller:** Dulcomarin form, u = basic + Kp·(e + ∫e/Tn + Tv·d(−PV)/dt), with Kp = 100/Xp. Modes are P, PID, two-point and manual. Integral anti-windup is applied, and output is clamped 0–100%.
- **PWM:** ON times shorter than Min. ON accumulate and are released as one minimum pulse.
- **Chlorine path:** transport dead time, then two-stage dissolution, then pool mixing, then sample-line delay and probe lag.
- **Demand:** constant background (mg/L/h), plus a term proportional to level (%/h), plus bathers × g/h ÷ volume.
- **pH:** carbonate buffer, pH = pK1 + log(HCO₃⁻/CO₂). Alkalinity sets HCO₃⁻. CO₂ dosing goes in through the mixing lag, aeration strips CO₂ out towards equilibrium with air, hypochlorite arriving is a base, and chlorine consumed releases acid.
- **Probes:** the chlorine probe responds to HOCl, with sensitivity drift. The pH probe has offset drift. pH compensation divides by the HOCl fraction at the measured pH.
- **Randomness:** seeded with mulberry32, so tuner runs are reproducible.

**Calibration:** the spa model reproduces the old Xp 3.8 swing (about 3.0–5.9) but is more pessimistic than the real spa about the Xp 6 improvement. Feeder rates, lags, background demand, drift rates, alkalinity and the pH settings are estimates.

## Auto-tuner

- **Test day:** 24 hours, after a 4-hour warm-up that isn't scored. Bathers follow a fixed daily profile scaled to each pool's peak (spa 8, leisure 45, 25 m 90), plus a 3 pm rush at 1.5× peak for 20 minutes.
- **Plant versions:** as modelled; slower lags (×1.5) with a stronger feeder (×1.3); weaker feeder (×0.7) with busier water (×1.3); noisy probes. Two seeds each.
- **Score:** chlorine score = mean |C − SP| / SP + 20 × time below the low alarm + 5 × time above the high alarm + a chatter penalty. pH score = mean |pH − SP| / 0.1 + 20 × time outside ±0.3 + a chatter penalty. The overall score is ½(mean + worst) across plant versions.
- **Search:** a log-space grid over Kp, Ki and Kd (including an "off" floor for I and D), then a pattern search.
- **Tuning order:** currently chlorine first, then pH.

**Findings so far (model only, not yet tried on the real plant)**
- I is needed on every loop.
- D gives a large improvement on the spa and leisure chlorine loops, roughly halving the score or better, and that holds with noisy probes. On the 25 m pool D is about zero (Tv ≈ 0 makes no difference). D is about zero on pH.
- Naive volume scaling of Xp (leisure ≈ 8.7 × the 25 m pool's) wasn't supported. The tuned ratio was about 1.2.
- Tuned settings, re-run 30 Nov 2026 after the anti-windup fix (all minutes):
  - Chlorine: spa Xp 10.0, Tn 42, Tv 22. Leisure Xp 9.3, Tn 54, Tv 28. 25 m Xp 7.5, Tn 439, Tv off.
  - pH: spa Xp 0.22, Tn 103. Leisure Xp 0.17, Tn 119. 25 m still runs to the gain bound (Xp 0.02, Tn about 1280).
  - Earlier chlorine results (before the fix): spa Xp 23.5, Tn 25, Tv 30. Leisure Xp 9.3, Tn 63, Tv 30. 25 m Xp 5.6, Tn 329, Tv 8.
- Check the Dulcomarin's units for Tn and Tv. These assume minutes.

## Open items

1. **The tuner chases probe drift on pH.** Default drift is on (pH 0.01 per day), so the pH tune can run to the gain bound (Xp about 0.02). Since the anti-windup fix (30 Nov 2026) this only happens on the 25 m pool. The spa and leisure pH tunes now settle well inside the bounds. Drift is a calibration problem, not a tuning one. Consider zeroing drift during tuning, or scoring against the probe as well as the true value.
2. **Tuning order:** switch to pH first, then chlorine, with an option to change compensation between the two, to match the real-world procedure. Add a pH probe calibration-error version of the plant to the stress test.
3. **System identification:** fit the plant numbers to real Dulcomarin archive data (the SD card logs). Replay the recorded output % into the model and fit the dead time, dissolution and mixing times, feeder strength, background and bather demand, CO₂ strength and aeration loss. Validate on a day the fit hasn't seen. Attendance by hour, DPD logs and the ProCal plate ratings would help.
4. Confirm the 25 m pool's real set point and Xp, the pH set points and Xp, alkalinity, and whether pH compensation is enabled on each Cl free module.
5. **Real-world rollout order:** calibrate the pH probe, check the pH loop, decide on compensation, calibrate the chlorine probe against DPD, then tune chlorine. Make one change at a time and give each a day of trend.
