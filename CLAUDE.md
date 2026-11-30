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

**Method (rebuilt 30 Nov 2026 after a review against the textbooks):** maximise disturbance rejection subject to a robustness limit. This is Åström and Hägglund's MIGO idea (*Advanced PID Control*, 2006), with the full simulator as the measure of performance.
- **Linear analysis** (`linModel`, `loopL`, `robust`): the plant is linearised as an integrator with a leak, plus dead time, first-order lags, the PWM as a zero-order hold, and the controller exactly as `pidStep` samples it (including the 0.7/0.3 D filter). This gives Ms (peak sensitivity), gain and phase margins, and a Nyquist stability check. It was validated against the simulator: for every Cl and pH loop, P-only control at 0.7× the predicted ultimate gain settles, and at 1.4× it cycles.
- **Textbook start** (`simc`): SIMC (Skogestad 2003) on a half-rule reduction, with τc = θ, converted from series to the Dulcomarin's parallel form. SIMC was chosen over IMC/lambda because Ti = min(τ1, 4(τc+θ)) suits lag-dominant plants like pools. Ziegler–Nichols and Cohen–Coon aim for quarter-amplitude decay (Ms around 3), which is too fragile here.
- **Constraint** (`LIMITS.ms`, default 2.0, set in the UI as Cautious 1.6 / Standard 2.0 / None): Ms on the modelled plant must not exceed the limit, and every stress version must be stable. Infeasible settings are rejected before any simulation.
- **Search:** SIMC start (backed off until feasible) plus the best feasible point of the coarse grid, each followed by a pattern search along "Xp alone (Tn and Tv held)", "Tn alone" and "Tv alone", stopping at 0.02 decades.
- **Validation:** each result is re-scored on unseen seeds (101, 202, 303) and an unseen "Longer delays" version (td and ts ×2, tp ×1.5).
- **Order:** pH first, then chlorine with the tuned pH settings (`tunePool`).
- **Score:** as before, but time past an alarm line is counted across a ±5%-of-SP band (±0.02 for pH) rather than all-or-nothing, so the score is smooth in the gains. Probe drift is zeroed while scoring, because no gains can fix an error the probe can't see.
- **Speed:** `tools/tune.js` uses `vm.runInThisContext`, which is about 15× faster than the old sandbox. All three pools take about 25 s in Node and about 20 s in the browser (previously about 5 minutes).

**Test day and plant versions (unchanged):** 24 hours after a 4-hour warm-up. Bathers follow the daily profile scaled to each pool's peak (spa 8, leisure 45, 25 m 90), plus a 3 pm rush at 1.5× peak for 20 minutes. Versions: as modelled; slower (×1.5) and stronger (×1.3); weaker (×0.7) and busier (×1.3); noisy probes. Two seeds each. The overall score is ½(mean + worst).

**Why the old tuner was replaced**
- It had no robustness check. Its spa chlorine result (Xp 10, Tn 42, Tv 22) is linearly unstable (gain margin 0.7). It only scored well as a limit cycle swinging about 2.5–6.4 mg/L, and on the unseen plant its score went from 0.54 to 1.36. Leisure and 25 m had Ms 3.2 and 3.8.
- The score was jagged: the all-or-nothing alarm count gave two basins, a lucky spike inside the cycling region and a real smooth optimum. The coordinate pattern search found the spike.
- **The current P-only settings cycle in the model** (gain margin: spa 0.59, leisure 0.47, 25 m 0.71). P-only ultimate Xp is about 10 (spa), 6.3 (leisure) and 4.2 (25 m). This matches the real history: raising Xp reduced the swings.

**Results, 30 Nov 2026, Standard (Ms ≤ 2.0); model only, not tried on the real plant (Tn and Tv in minutes):**

| | Xp | Tn | Tv | Score (old tuned → new) | Unseen days | Ms / gain margin |
|---|---|---|---|---|---|---|
| Spa pH | 0.25 | 89 | off | 0.148 → 0.155 | 0.157 | 1.95 / 2.6 |
| Spa Cl | 23.7 | 33 | 15.0 | 0.54 (cycles) → 0.74 | 0.84 (old 1.36) | 1.98 / 2.1 |
| Leisure pH | 0.063 | 271 | 1.7 | 0.278 → 0.196 | 0.215 | 1.99 / 5.1 |
| Leisure Cl | 12.7 | 60 | 24.9 | 0.094 → 0.107 | 0.108 | 1.99 / 2.2 |
| 25 m pH | 0.020 | 341 | off | 0.167 → 0.151 | 0.155 | 2.00 / 8.4 |
| 25 m Cl | 11.1 | 153 | 13.9 | 0.074 → 0.060 | 0.061 | 1.98 / 3.7 |

- D matters on every chlorine loop. The best settings without D score 3.03 / 0.257 / 0.095. D is about zero on pH.
- With "None" (rule out cycling only), spa Cl reaches about 0.48, but with Ms 3.7. The spa's remaining dips below 3.0 come from dead time (about 15 min effective) against a 1.2 mg/L margin to the alarm. No PID setting removes them. Set point, alarm or feeder location are the levers.
- 25 m pH wants Xp 0.02, the Kp bound, because the CO₂ is weak for 660 m³. Check the Dulcomarin's minimum pH Xp.
- Volume scaling of Xp still isn't supported (tuned leisure/25 m ratio about 1.1, against 8.7 by volume).
- Check the Dulcomarin's units for Tn and Tv (these assume minutes), and its D filter. The model's D filter is a guess, and the D benefit depends on it.

## Open items

1. ~~Tuner chasing probe drift~~: done 30 Nov 2026 (drift is zeroed while scoring).
2. **Tuning order:** pH-first done 30 Nov 2026. Still open: an option to change compensation between the two loops. A pH calibration-error plant version was left out, because like drift it is an offset that gains can't fix.
3. **System identification:** fit the plant numbers to real Dulcomarin archive data (the SD card logs). Replay the recorded output % into the model and fit the dead time, dissolution and mixing times, feeder strength, background and bather demand, CO₂ strength and aeration loss. Validate on a day the fit hasn't seen. Attendance by hour, DPD logs and the ProCal plate ratings would help.
4. Confirm the 25 m pool's real set point and Xp, the pH set points and Xp, alkalinity, and whether pH compensation is enabled on each Cl free module.
5. **Real-world rollout order:** calibrate the pH probe, check the pH loop, decide on compensation, calibrate the chlorine probe against DPD, then tune chlorine. Make one change at a time and give each a day of trend.
6. **Real-plant identification for the tuner:** a bump test in manual mode (step the output about 10% and log the probe) gives k, the dead time and the lags directly, so the SIMC and Ms analysis can run on measured numbers. Relay auto-tuning (Åström and Hägglund 1984) is the alternative if a bump test isn't practical.
