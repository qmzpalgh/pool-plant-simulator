# CLAUDE.md

Guidance for Claude Code working in this repository. Read this first.

## What this is
Pool Plant Simulator: a single-file browser app (`index.html`) simulating the free-chlorine and pH control loops for three pools at Pelican Park Recreation Centre, plus a deterministic PID auto-tuner. It started in a claude.ai chat. This file carries that chat's context over.

## Current validation status

See [README.md](README.md) for the model changes, commands and assumptions. Run `node --test tests/*.test.js` and compare two runs of `node tools/tune.js` after core changes. All recorded fit statistics, gains, timings and cost results below are historical. The current model needs a fresh fit and independent checks using the site exports. The default leisure and lap delivery rates are unverified. The spa rate is fixed in the calibration search unless a new measurement is supplied.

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
| `tools/test-data.js` | Cleans and summarises the water-test and bather-count exports in `Pool Test Data/` and `Bather Data/` (wrong-pool rows moved by plant-room temperature, robust statistics, probe-fault list). Leisure bathers = Leisure Recreation + Leisure GOswim + Toddler. The exports contain staff names: never print them. `node tools/test-data.js [--rows]` |
| `tools/year-ab.js` | Year-long A/B cost comparison, current settings vs tuned, using common random numbers. `node tools/year-ab.js leisure [--years n] [--variant 1-4] [--k1 n] [--cl-price $/kg] [--co2-price $/kg] [--real-probe]` |

To run the page, open `index.html` in a browser. There's no build step and no dependencies. The only external request is the Atkinson Hyperlegible Next font from Google Fonts.

## The real plant (what's known)

| | Spa | Leisure pool | 25 m pool |
|---|---|---|---|
| Volume | 12 m³ | 76 m³ | 660 m³ |
| Chlorine feeder | ProCal | ProCal, full size (not Mini) | ProCal, same size as the leisure unit |
| CO₂ flow when solenoid open | 8 L/min | 10 L/min | 10 L/min |
| Chlorine control | P, set point 4.2, Xp 6 | P, set point 2.5, Xp 3 | P, set point 2.5, **Xp 1.0** (read from the logs) |
| Alarm lines (read off trend screens) | 3.0 and 7.1 | about 1.0 and 5.4 | 0.9 and 5.9 |

**Relay module, spa (DXMaP):** P2 is PWM acid (the CO₂ solenoid) and P3 is PWM disinfectant (the ProCal). Both use a 60 s cycle with a 5 s minimum ON time. P1 is the system alarm and P4 is UV enable.

**Chlorine probes:** CLE 3.0, used on the 0–10 ppm range. CTE total chlorine module, with combined chlorine displayed.

**Change history**
- 23 Nov 2026: spa Xp changed from 3.8 to 6. Swings dropped from about 3.1–6.3 mg/L to about 3.1–3.9.
- 26 Nov 2026: spa set point raised from 4.0 to 4.2, to lift the troughs off the 3.0 alarm line.
- 29 Nov 2026: leisure Xp changed from 1.5 to 3.0. Before the change it cycled from about 1.7 to 4.6, peaking at 6.1. The first peak after the change was about 4.0.
- 29 Nov 2026: 25 m pool checked and found steady at about 2.3–2.5. No change made.
- Late Dec 2026 (reported 26 Dec): **spa** spout set vertical as the manual says, catch test about 10 g/min (0.6 kg/h, from 18 g/min), Xp 8, basic load 5%, set point assumed still 4.0. Operator reports it sits around set point when empty with a small oscillation, dips slightly with bathers and never gets close to 3.0. The model gives an empty mean of 3.87 and a lowest reading of 3.06 with 3-4 bathers, so it is slightly pessimistic.
- Nov 2026 (fixed by 30 Nov): **spa only.** An overnight backwash took the balance tank below its low-level alarm, which shut the spa plant down. Chlorine fell to 0.00 (21 Nov, 8:25 am), then overshot to 12.7 mg/L after the restart, because the feeder runs hard on a near-zero reading through about 15 min of dead time. The service contractor, Roejen, fixed the overnight shutdowns.
- Nov 2026, **cause unknown:** morning probe dropouts in the leisure pool (23 Nov) and 25 m pool (21 and 28 Nov). The probe read 0.07–0.77 while DPD read 3.9–6.6 and climbing, and the leisure pool reached pH 8.23. Most likely sample flow to the probe stopped while the circulation and feeder kept running: two of the three had plant-room temperature 1–3 °C low, and on 16 Nov the 25 m probe stuck until its sample filter was cleaned. `tools/test-data.js` flags these as probe faults.

## Controller logs (Nov 2026) and what they changed

`Controller Data/November/{1,2,3}/YYMMDDn.txt` (1 = 25 m, 2 = leisure, 3 = spa; git-ignored) hold pH, free Cl, temperature and the controller's output % every 5 minutes. The output is the exact P-controller output, so the settings in force each day can be read back by regression of output on reading. `tools/controller-data.js` loads them (and the bather counts as a function of time). Probe readings of 0.00 and 10.0 are probe faults or range limits; temperature has -3275/3276 sensor-fault values.

**Settings recovered from the logs** (all P-only):
- Spa Cl: Xp 2.0 (1-3 Nov), 3.8 (5-22 Nov), 6 (from 23 Nov); set point 4.0, then 4.2 from 27 Nov. Leisure Cl: Xp 1.5, then 3.0 from 29 Nov; set point 2.5. 25 m Cl: **Xp 1.0**, set point 2.5 all month (it was assumed to be 3).
- pH, all month: spa set point 7.55, Xp 0.5; leisure 7.5, Xp 0.5; 25 m 7.5, Xp 0.25. (The model had assumed 7.4.) The 25 m acid output sits near 31% all night, which is the P-control offset.
- Real temperatures: spa 37, leisure 33, 25 m 30 (the model had 38, 30, 28).
- Every chlorine loop cycles on the real plant, with about 1.3-1.8 h between peaks. This matches the tuner's finding that the old P-only settings are past the stability limit.

**Plant fitted to all post-closure logs (Sep 2025 - Dec 2026)** (`tools/calibrate.js`: runs every post-closure P-control regime simultaneously at night, weighted by √n, matching mean level, swing, cycle rate and mean output; `tools/calibrate-day.js` for gb across post-closure days; `tools/calibrate-ph.js` for pH across all post-closure nights). Skips the 2025 closure, Aug 2025 commissioning transients and Friday super-chlorination nights; checks P-law compliance per night/day and reconstructs spa logging-fault rows (`ucl == cl`, Oct 2025 - Oct 2026) from the verified P-law.
- **Chlorine pH compensation has been OFF on all three pools** the whole time (stated by the operator, who works on the plant; take it as fact). The chlorine reading therefore follows pH (about 11% per 0.1 pH near pH 7.5), and the model default is `comp: off`, with a fixed calibration reference initially estimated from the original target. Recalibration updates it from simulated water pH. A change in target leaves it alone. The log checks for this were mixed (the spa reading follows pH about half as strongly as theory, the leisure reading not at all, the 25 m too noisy to say), so treat the model's pH-to-reading link as an open question, not a contradiction. Run any calibration script with `--comp-on` to compare. Fits done with compensation on needed a feeder about 30% weaker and gave about half the level-dependent demand.
- Spa (174 clean 21:00–05:00 nights — stopping at 05:00 skips the daily 05:30 ProCal acid wash that caused a −0.062 pH dip & +0.31 mg/L Cl probe spike — across 4 regimes: Xp 10/4.0 [150 n], 2.0/4.0 [12 n], 3.8/4.0 [8 n], 6.0/4.2 [4 n]; 222 clean days): feeder pinned to the weighed 18 g/min (**1.08 kg/h**), dead time **11.1 min**, fast ProCal 10 L mixing-chamber dissolution **0.7 min**, spa/balance-tank mixing **7.2 min**, probe **1.0 min**, background demand **0.12 mg/L/h** plus **51.5%/h** with level (no longer hitting the 60% bound), jets-on stripping `jetCl` **0.2 mg/L/h** and `jetAir` **+4.5×** CO₂ aeration whenever bathers are in (`s.b > 0`), and realistic `gb` **4.7 g/bather-h** (with 7-week bather counts). Unconstrained `cap` also fell to 1.46 kg/h with the clean 8 h window.
- Daily ProCal acid washes visible in all 15 months of logs: spa **05:30 & 17:30** (−0.062 / −0.029 pH, +0.31 mg/L Cl probe jump confirming `comp: off`), leisure & 25 m **06:30, 12:30 & 22:30**.
- Leisure (336 clean nights across 3 regimes: Xp 1.0/2.5 [247 n], 1.5/2.5 [86 n], 3.0/2.5 [3 n]; 381 clean days): feeder 3.20 kg/h (down from 4.34 on Nov-only; operator's guess is ~24 g/min = 1.4 kg/h), dead time 7.4 min, dissolution 4.7, mixing 5.9, probe 0.8, z0 0.32, 17.8%/h, gb **4.4**, splashing aeration `bAir` 0.04/bather (matching night 8.8% → day 11.4% acid output). Nails both main regimes (Xp 1.0 mean 2.70/SD 0.24/0.56 pk/h vs 2.66/0.23/0.56; Xp 1.5 mean 2.57/SD 0.17/0.30 vs 2.60/0.23/0.33).
- 25 m (373 clean nights at Xp 1.0/2.5; 392 clean days): feeder 7.77 kg/h (down from 20.8 on Nov-only, which had forced cycling on a small Nov peak blip; over 15 months median pk/h is 0.00 and SD is 0.04), dead time 5.0 min, dissolution 8.6, mixing 21.8, probe 1.5, z0 0.14, 7.4%/h, gb **7.8**, splashing aeration `bAir` 0.035/bather (matching night 14.3% → day 20.6% acid output). Still weakly pinned at night because it doesn't cycle, though cap 7.77 reproduces both night SD (0.04 vs 0.04) and daytime SD (0.09 vs 0.12).
- **Feed rates to measure:** the feeder has a test mode (100% for 1 minute): catch and weigh the granules for each pool. Measured so far: spa 18 g/min. The fitted strength is only meaningful together with the volume and probe scale, so a measured rate is the best way to check them.
- pH (367 clean 21:00–05:00 spa nights across SP 7.50 and 7.55, 347 leisure nights, 373 25 m nights; matching mean pH, acid output % AND pH SD, with real median Total Alkalinity **70 / 64 / 110 mg/L** from 168 Oct–Dec 2026 water tests and `abs` bounded to physical inline-diffuser range 30–100%): CO2 absorbed **60 / 85 / 85%** and CO2 loss to air **0.60 / 0.40 / 0.04** per hour (excluding the 05:30 spa acid wash cut apparent spa night pH SD by 30% and halved pH fit cost). Over the full 15 months, 25 m night acid output sits at median 14.1% (Nov 2026's 30.7% was an outlier month).
- **7-week water tests & bather counts (19 Oct – 7 Dec 2026, 1,059 completed forms, ~260 Cl pairs/pool):** `BATHERS` in `index.html` and weekend ratios in `tools/year-ab.js` (`0.99 / 2.34 / 0.74`) now use the full 7-week dataset. `tools/year-ab.js --real-probe` models the observed slow probe-vs-DPD drift (daily AR(1), `rho = 0.75`, SDs `Cl 18 / 19 / 22%`, `pH 0.10 / 0.08 / 0.08`).
- **Regulatory pH constraint:** Government faecal-contamination procedures specify **pH < 7.50**. Do not recommend nudging pH set points above 7.50 to save CO₂; keep pH set points at **7.45–7.50** in all cost/squeeze-and-shift comparisons.
- Not fitted from the logs: probe noise, the HOCl compensation. An all-day replay fit (`tools/identify.js`, `identify-night.js`) was tried and abandoned; it ran the lags to their bounds.
- **Weekly super-chlorination** (liquid chlorine added directly, probes closed) is done on Friday nights, but not every week. In November the logs show it on the 25 m pool on 13, 20 and 27 Nov (output 0% while the reading falls from 2.4 to 0.6 overnight, so dosing is locked out), on the leisure pool on 20 and 27 Nov (level swings 2.3 to 4.9 with no controller dosing) and on the spa on 20 Nov (probe reads 0 at 100% output). All fits skip Friday nights. This also explains the 25 m morning dropouts on 21 and 28 Nov, the mornings after a Friday. It isn't modelled.

**Tuner results, 26 Dec 2026** (Standard Ms ≤ 2.0, model only; Tn and Tv capped at the controller's 9,999 s, whole seconds, Xp to 0.01; spa at 0.6 kg/h, Xp 8, basic load 5%):

| | Xp | Tn (s) | Tv (s) | Score now → tuned | Ms nominal / worst |
|---|---|---|---|---|---|
| Spa pH | 0.50 | 1778 | 240 | 0.506 → 0.314 | 1.89 / 2.26 |
| Spa Cl | 24.2 | 3758 | 815 | 0.409 → 0.047 | 1.42 / 1.81 |
| Leisure pH | 0.40 | 2168 | off | 0.657 → 0.068 | 1.55 / 2.00 |
| Leisure Cl | 12.4 | 2371 | 688 | 0.140 → 0.044 | 1.80 / 4.15 |
| 25 m pH | 0.14 | 9999 | off | 0.686 → 0.087 | 1.30 / 1.53 |
| 25 m Cl | 5.87 | 9999 | 180 | 0.096 → 0.042 | 1.96 / 4.50 |

- **9,999 s limit:** settings beyond it are set to 9,999, not off, and scored that way (`enterable`). It costs nothing: the 25 m chlorine score was 0.0427 with Tn 15,432.
- **pH is now tuned with the chlorine loop on its textbook settings.** Before, it was tuned while the P-only chlorine loop cycled, and the leisure pH result (Tn 37,657 s, score 0.098) was worse than its own textbook start (0.091).
- **Spout against Xp:** halving a pool's feed rate and doubling its Xp give the same mean, swing and gain margin in the model. The feed-rate route doubles the output %, so check there is room on busy days. Tuned Xp is proportional to feed rate ÷ volume, so retune after moving a spout.

**Historical tuner results after real TA (70/64/110) and 7-week bather refit** (Standard Ms ≤ 2.0, model only, compensation off; Dulcomarin II `Tn` and `Tv` in **seconds**, spa SP 4.0, Xp 6.5):
- **Spa:** Cl PI-only (`Tv = 0`) **Xp 34.2, Tn 5451 s** (score 2.37 → 0.0352, unseen 0.0368, Ms 1.76, GM 2.90) vs full PID **Xp 31.6, Tn 5622 s, Tv 684 s** (score 0.0307, unseen 0.0317, Ms 1.62, GM 2.74); pH PI **Xp 0.75, Tn 8500 s** (PID `Xp 0.63, Tn 2625 s, Tv 478 s`; existing P-only `Xp 0.5` is slightly brisk at Ms 2.43, GM 2.69).
- **Leisure:** Cl PID **Xp 11.1, Tn 2660 s, Tv 546 s** (score 0.162 → 0.0408, unseen 0.0408, Ms 1.93, GM 2.26); Cl PI-only **Xp 14.0, Tn 6308 s** (score 0.0577, unseen 0.0565, Ms 1.98, GM 2.55); pH **Xp 0.165, Tn 37657 s** (effectively tight P, score 0.695 → 0.141, Ms 1.96, GM 3.44).
- **25 m:** Cl PID **Xp 5.22, Tn 11572 s, Tv 240 s** (score 0.0823 → 0.0364, unseen 0.0393); Cl PI-only **Xp 6.21, Tn 13753 s** (score 0.0452); pH **Xp 0.159, Tn 10260 s** (score 0.703 → 0.144). Check with `node tools/tune.js`.

**Six years of logs (Jul 2019 - Dec 2026)** now sit in `Controller Data/<Year>/<MM>/<1|2|3>/` (git-ignored; also `eventlog.txt`, the controller's alarm log from 29 Oct 2026). `tools/controller-data.js` reads both layouts; the calibration scripts use the post-closure period (`f.name >= '2509'`). `tools/era-scan.js` gives a month-by-month table; `tools/settings-history.js spa|leisure|lap` reads Xp and set point back day by day.
- **Closure:** valid readings fade from mid-Jan 2025, nothing Mar-Jul, back mid-Aug 2025. Same controllers throughout, so settings carried across.
- **Feeders:** leisure and 25 m were Pulsar briquette feeders (float-controlled spray fills a reservoir, a pump empties it on demand; per the operator, unverified) before the renovation, ProCal after. The spa has had a ProCal longer. Per % of output the ProCals are roughly 2.5-3x stronger (mean output 15% -> 5.7% leisure, 20% -> 7.1% 25 m, 2019-23 vs 2025-26, same Xp-2.5-era comparison; assumes similar demand). Do not fit the Pulsar era to the current plant.
- **Chlorine Xp / set point** (all P-only): leisure 2.5 / 3 (2019-23, set point 1-2.5 in 2020), 0.2 / 3.5 (Dec 2023-Dec 2024), 1.0 / 2.5 (Aug 2025-Jul 2026), 1.5 (29 Jul 2026), 3 (30 Nov 2026). 25 m 2.5 / 3-4 (2019-23), 1.8 / 3.5 (Dec 2023-Jan 2025), 1.0 / 2.5 (from 29 Aug 2025). Spa 2.5 / 3.75-4.5 (to Sep 2022), not plain P Oct 2022-Nov 2023 (output ~0 with low readings: controller off or hand dosing?), **Xp 10 / 4.0 from Dec 2023 to 22 Sep 2026**, then 1.5, 2 (1 Oct), 3.8 (5 Nov), 6 (24 Nov), set point 4.2 (27 Nov). pH Xp: spa 0.2 -> 0.5, leisure 0.25 -> 0.5, 25 m 0.08 -> 0.25 (after the renovation).
- **Spa logging fault, Oct 2025 - Oct 2026:** about half the logged "Dosage Cl" values equal the chlorine reading exactly, so spa output for that year is not real. Rows with output == reading must be dropped (done in settings-history.js; era-scan.js's spa output means for that year are wrong).
- **Model check on unseen data:** the fitted spa at Xp 10 (comp off) gives night mean 3.94, SD 0.60, 0.67 peaks/h against the real 84 clean nights (Sep 2025-Aug 2026) at 4.06, 0.47, 0.44.
- **Alarm log (29 Oct-3 Dec 2026, 3,697 occurrences):** 92% are "combined chlorine / Cl.cb control, value too low" (spa ~374/week, 25 m ~300/week). Chlorine-level alarms are rare (spa high ~16/week, leisure high ~3/week); "sampling water error" about 4/week across pools.

## The model, in brief

- **Controller:** Dulcomarin form, u = basic + Kp·(e + ∫e/Tn + Tv·d(−PV)/dt), with Kp = 100/Xp. Modes are P, PID, two-point and manual. Integral anti-windup is applied, and output is clamped 0–100%.
- **PWM:** Short requests accumulate. A subsequent normal pulse can also use banked time up to the cycle length. Confirm this behaviour against the real relay.
- **Chlorine path:** transport dead time, then two-stage dissolution, then pool mixing, then sample-line delay and probe lag.
- **Demand:** constant background (mg/L/h), plus a term proportional to level (%/h), plus bathers × g/h ÷ volume.
- **pH & water balance:** carbonate buffer, pH = pK1 + log(HCO₃⁻/CO₂). Alkalinity (`s.alk = TA/50`) sets HCO₃⁻; CO₂ dosing goes through the mixing lag without changing alkalinity; aeration strips CO₂ out towards equilibrium; hypochlorite arriving is a base and chlorine consumed releases acid, but only the HOCl share exchanges with CO₂ (`oclOf`, `s.ocl`; before 26 Dec 2026 the whole dose did, which overstated the pH bump per dose 2–3 times: 0.104 → 0.034 per 1 mg/L in the spa). The plant fits were made before that correction, so refit when the logs are to hand. Cal-hypo adds `+0.75 mg/L` calcium hardness (as CaCO₃) and `+1/(avail%) mg/L` TDS per `1 mg/L` FC arriving, plus `+0.66 mg/L` non-Ca salts (weekly liquid-Cl super-chlorination, ProCal acid washes, misc salts) and `+5 g/bather-h` dissolved solids. Steady background fresh-water dilution (`dil`: **25 / 8.6 / 4.6 %/day**, inferred directly from Oct–Dec 2026 steady-state Ca & TDS medians — `3.0 / 6.5 / 30.4 m³/day`) pulls Cl, TA, CO₂, Ca and TDS toward soft Melbourne mains makeup water (`srcTa 20, srcCa 20, srcTds 70, srcPh 7.2`), reproducing real 60-day equilibria (`Ca 218/221/188` vs `220/225/195`, `TDS 750/791/746` vs `745/800/890`). `startBackwash()` triggers an extra manual short backwash over `bwDur` minutes; `addBicarb()` doses NaHCO₃ through the mixing lag (`+10 mg/L TA` & `+16.8 mg/L TDS` per `1.68 kg/100 m³`). Live APHA 2330B LSI (`lsi()`). Defaults from Oct–Dec 2026 water tests: TA `70/64/110`, Ca `220/225/195`, TDS `745/800/890 mg/L` (`poolsim.v6` storage key). The annual script now retains dilution. The app and annual comparison simulate daily bicarbonate replacement by default. This schedule is an assumption.
- **Probes:** the chlorine probe responds to HOCl, with sensitivity drift. The pH probe has offset drift. pH compensation divides by the HOCl fraction at the measured pH.
- **Randomness:** seeded with mulberry32, so tuner runs are reproducible.

**Calibration:** the spa model reproduces the old Xp 3.8 swing (about 3.0–5.9) but is more pessimistic than the real spa about the Xp 6 improvement. Feeder rates, lags, background demand, drift rates, alkalinity and the pH settings are estimates.

## Auto-tuner

**Method (rebuilt 30 Nov 2026 after a review against the textbooks):** maximise disturbance rejection subject to a robustness limit. This is Åström and Hägglund's MIGO idea (*Advanced PID Control*, 2006), with the full simulator as the measure of performance.
- **Linear analysis** (`linModel`, `loopL`, `robust`): the plant is linearised as an integrator with a leak, plus dead time, first-order lags, the PWM as a zero-order hold, and the controller exactly as `pidStep` samples it (including the 0.7/0.3 D filter). This gives Ms (peak sensitivity), gain and phase margins, and a Nyquist stability check. It was validated against the simulator: for every Cl and pH loop, P-only control at 0.7× the predicted ultimate gain settles, and at 1.4× it cycles.
- **Textbook start** (`simc`): SIMC (Skogestad 2003) on a half-rule reduction, with τc = θ, converted from series to the Dulcomarin's parallel form. SIMC was chosen over IMC/lambda because Ti = min(τ1, 4(τc+θ)) suits lag-dominant plants like pools. Ziegler–Nichols and Cohen–Coon aim for quarter-amplitude decay (Ms around 3), which is too fragile here.
- **Constraint** (`LIMITS.ms`, default 2.0, set in the UI as Cautious 1.6 / Standard 2.0 / None): Ms on the modelled plant must not exceed the limit, and every stress version must be stable. Infeasible settings are rejected before any simulation.
- **Search:** SIMC start (backed off until feasible) plus the best feasible point of the coarse grid, each followed by a pattern search along "Xp alone (Tn and Tv held)", "Tn alone" and "Tv alone", stopping at 0.02 decades.
- Validation uses seeds 101, 202 and 303, different visits and rushes, longer delays, sensor bias, calibration uncertainty, feeder variation and synthetic faults. See the README for the event assumptions. The limit on Ms applies only to the nominal model.
- Search pH first, then chlorine with the tuned pH settings. Recompute both scores on each complete pair for reporting, including the no-D comparison.
- **Score:** as before, but time past an alarm line is counted across a ±5%-of-SP band (±0.02 for pH) rather than all-or-nothing, so the score is smooth in the gains. Drift is disabled for search and enabled for validation.
- **Speed:** `tools/tune.js` uses `vm.runInThisContext`, which is about 15× faster than the old sandbox. All three pools take about 25 s in Node and about 20 s in the browser (previously about 5 minutes).

Search uses a 24-hour test after four hours of warm-up. The hourly means become integer group visits with gaps. Training uses a 30% increase plus a 20-minute rush at 3 pm. Two seeds exercise four versions including stronger, weaker and noisier plants. The overall score averages the mean and worst variant scores.

**Why the old tuner was replaced**
- It had no robustness check. Its spa chlorine result (Xp 10, Tn 42, Tv 22) is linearly unstable (gain margin 0.7). It only scored well as a limit cycle swinging about 2.5–6.4 mg/L, and on the unseen plant its score went from 0.54 to 1.36. Leisure and 25 m had Ms 3.2 and 3.8.
- The score was jagged: the all-or-nothing alarm count gave two basins, a lucky spike inside the cycling region and a real smooth optimum. The coordinate pattern search found the spike.
- **The current P-only settings cycle in the model** (gain margin: spa 0.59, leisure 0.47, 25 m 0.71). P-only ultimate Xp is about 10 (spa), 6.3 (leisure) and 4.2 (25 m). This matches the real history: raising Xp reduced the swings.

**Results, 30 Nov 2026, real November bather counts, Standard (Ms ≤ 2.0); model only, not tried on the real plant (Tn and Tv in minutes):**

| | Xp | Tn | Tv | Score (now → tuned) | Unseen days | Ms / gain margin |
|---|---|---|---|---|---|---|
| Spa pH | 0.25 | 89 | off | 1.59 → 0.129 | 0.130 | 1.95 / 2.6 |
| Spa Cl | 23.7 | 44 | 15.0 | 5.65 (cycles) → 0.049 | 0.047 | 1.98 / 2.1 |
| Leisure pH | 0.094 | 202 | off | 1.83 → 0.155 | 0.165 | 1.97 / 5.0 |
| Leisure Cl | 12.1 | 108 | 18.1 | 0.854 (cycles) → 0.072 | 0.071 | 1.98 / 2.3 |
| 25 m pH | 0.028 | 153 | off | 1.90 → 0.120 | 0.126 | 1.97 / 10.2 |
| 25 m Cl | 11.1 | 193 | 11.0 | 0.085 (cycles) → 0.039 | 0.038 | 1.99 / 3.5 |

The "now" pH scores assume the app's default pH settings (P, Xp 0.5), not values read off the controllers.

- D matters on every chlorine loop, most of all leisure. The best settings without D score 0.080 / 0.477 / 0.050. D is about zero on pH.
- The old spa finding (dips below 3.0 from dead time that no PID setting removes) was made with the old, 4–5× too high bather load. It hasn't been re-checked: the spa now scores far better, but the real spa still had 9% of tests below 3.0 (two were feeder or supply run-outs).
- 25 m pH no longer sits at the Kp bound (Xp 0.028 against the 0.02 bound).
- Leisure year A/B (`tools/year-ab.js`, placeholder prices $5/kg granules, $3/kg CO₂): retuning alone saves about $150 a year (−$120 to +$400 across plant versions). Retuned at set point 2.3, the pool has no more hours below 1.0 than today in every version and saves about $220 (−$40 to +$530). The model's leisure pool still runs about 0.5 mg/L lower than the real one (median 2.6 against 3.1 by DPD). The "Longer delays" version matches the real median best.
- Volume scaling of Xp still isn't supported (tuned leisure/25 m ratio about 1.1, against 8.7 by volume).
- Dulcomarin II units for `Tn` and `Tv` are confirmed to be **seconds**; `index.html`, `tools/tune.js` and `tools/year-ab.js` now use seconds directly (`poolsim.v5` storage key). The model's D filter is still a guess, and the D benefit depends on it.

## Open items

1. ~~Tuner chasing probe drift~~: done 30 Nov 2026 (drift is zeroed while scoring).
2. **Tuning order:** pH-first done 30 Nov 2026. Still open: an option to change compensation between the two loops. Calibration uncertainty now appears in validation.
3. **System identification:** fit the plant numbers to real Dulcomarin archive data (the SD card logs). Replay the recorded output % into the model and fit the dead time, dissolution and mixing times, feeder strength, background and bather demand, CO₂ strength and aeration loss. Validate on a day the fit hasn't seen. Attendance by hour, DPD logs and the ProCal plate ratings would help.
4. ~~Alkalinity~~: done from 7-week water tests (median TA 70 / 64 / 110 mg/L). (The 25 m set point and Xp, the pH set points and Xp, and pH compensation being off are also now known: see the controller-logs section.)
5. **Real-world rollout order:** calibrate the pH probe, check the pH loop, decide on compensation, calibrate the chlorine probe against DPD, then tune chlorine. Make one change at a time and give each a day of trend.
6. **Real-plant identification for the tuner:** a bump test in manual mode (step the output about 10% and log the probe) gives k, the dead time and the lags directly, so the SIMC and Ms analysis can run on measured numbers. Relay auto-tuning (Åström and Hägglund 1984) is the alternative if a bump test isn't practical.
