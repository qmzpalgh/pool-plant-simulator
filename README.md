# Pool Plant Simulator

Simulate the chlorine and pH control loops for Pelican Park Recreation Centre's spa, leisure pool and 25 m pool. Open `index.html` directly in a browser. The simulator and command-line tools use the same model. No build or package installation is needed.

## Run checks

```sh
node --test tests/*.test.js
node tools/tune.js
node tools/year-ab.js spa --years 1 --real-probe
```

The tuner searches for pH settings first, then chlorine. It scores the complete original and final configurations separately. Tn and Tv are whole seconds, up to the controller's 9,999. The optional comparison without derivative control disables it on both loops. The displayed stability limit applies to the nominal model. The worst Ms shows how close the other training variants came to instability.

Use the results to investigate behaviour. A lower search score can coincide with **more time outside the alarms** on validation days. Review both water and probe excursions before drawing conclusions. Hardware behaviour and fitted parameters still require checks against site records.

## What the simulation assumes

- With pH compensation off, chlorine sensitivity depends on the sample pH relative to the last calibration. The starting reference is an estimate of 7.55 for the spa and 7.50 for the other pools. You can edit it under **Probes and alarms**. Calibrating records the current simulated water pH. Changing the controller target leaves the reference alone.
- The relay carries forward requested seconds shorter than its minimum pulse. A later normal pulse can use the outstanding time up to the cycle length. This assumption needs verification against relay logs.
- Generated visits preserve each hour's expected bather-minutes, rounded to whole minutes and capped at capacity, before the training rush. Their timing is synthetic. Spa jet use defaults to 100% of occupied time. Use **Pool → More pool settings** to change the assumed fraction. Check jet runtime and refit aeration with site data when available.
- Separate validation days vary visit times and loads, drift, combined probe errors, calibration pH, delay, feeder rate and spa jets. A 15-minute sample interruption drives the chlorine signal low and holds pH. A two-hour stop suppresses dosing while the rest of the model runs. Ten-minute wash events perturb sample pH at the recorded wash times. These are sensitivity tests. The scenarios have no assigned real-world frequencies.
- The app and annual comparison include estimated water replacement. By default a simulated daily bicarbonate addition restores the initial alkalinity through the mixing lag. Select manual maintenance or use `--no-maintenance` to see the effect without it. Actual maintenance records take precedence over this assumption.

## Annual comparisons

`node tools/year-ab.js leisure --years 3 --sweep 2.5,2.3` compares matched simulated years. The project's 7.45–7.50 pH target range applies to all comparison runs, including the reference. A historical target outside the range is reported separately. Actual pH can still leave this range. Review minutes below the chlorine alarm, longest continuous excursion, cumulative shortfall and high-alarm hours. The optional lower target must pass a separate comparison before it is evaluated on new seeds. Each run is also checked against its paired baseline.

Granule and CO₂ prices default to placeholders. Supply `--cl-price`, `--co2-price` and `--bicarb-price` in dollars per kg and `--water-price` in dollars per m³. Water and bicarb use are reported but excluded from cost until priced. Monthly or annual usage records can independently check these predictions.

## Compare with site data

Keep local exports in the ignored folders below. Remove staff and customer identifiers before sharing. Preserve pool IDs, original timestamps and units.

| Folder | Contents |
|---|---|
| `Controller Data/` | Dulcomarin text logs in the existing year/month/pool or month/pool layout |
| `Bather Data/` | One head-count CSV for the period, including recorded zero counts |
| `Pool Test Data/` | One CSV per pool with the original LEISURE_, MAIN_ and SPA_ filename prefixes, hand tests, probe readings and retests |

```sh
node tools/test-data.js
node tools/calibrate.js spa --before=2026-11-27
node tools/calibrate-day.js spa --before=2026-11-27
node tools/calibrate-ph.js spa --before=2026-11-27
node tools/replay-day.js spa 2026-11-27 --sp=4.2 --xp=6
```

The date cutoff excludes later controller rows from a new fit. The checked-in defaults and attendance profile still reflect the original data. For independent validation, reserve dates before fitting and use inputs derived only from earlier dates. The fitting tools print results without rewriting the app. Pass fitted parameters as overrides when replaying a day.

Replay uses the model's own controller with historical settings when available, four hours of warm-up and a fixed seed. It compares the simulated probes with all available readings, including faults. It holds head counts for at most 45 minutes, reports coverage and assumes zero attendance for uncovered periods. Check gaps against opening times. Use the hand tests to distinguish instrument error from actual water excursions.

For the logs up to December 2026 the spa rate is pinned to the measurement of 1.08 kg/h. The app now starts from the later catch test of about 0.6 kg/h. The other feed rates are estimates. To pin an independent measurement, use `--cap=POOL:KG_PER_HOUR` in calibration and replay. Relay records, calibration times, water meters, actual jet runtime and chemical usage would further constrain the model.

See [CLAUDE.md](CLAUDE.md) for equipment details and historical fits.
