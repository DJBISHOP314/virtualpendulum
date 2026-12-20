# Virtual Pendulum Laboratory

**Dave Bishop, Boston University**

A browser-based precision pendulum laboratory.

[Open the simulator](https://djbishop314.github.io/virtualpendulum/)

## Website migration

This is the independent public VPL repository. The former /virtualfedchenko/ site is a compatibility entry point. The physics, noise laboratory, saved runs, and voice tools are unchanged. Existing invited AI service URLs and invitation codes are unchanged; the GitHub Pages origin is the same, so there is no need to redeploy or reset the allowance ledger. The `ai-service` directory is reference source for the existing service, not a second deployment.

## Release 0.9.1 — suspension-loss modes

- **Manual** (default; existing configurations unchanged): equivalent residual pendulum Q, default 100,000.
- **Calculated**: select a material to load an approximate editable Young's modulus; enter the material Q (the default 5,000 is a trial estimate, not a material database). Use identical uniform-curvature strips, or supply a positive bending-energy stiffness from detailed analysis. For strips, Kb = N E w t³/(12 L). The loss model uses b = Kb/(ω Qmaterial), equivalent to Qpendulum = Qmaterial Iω²/Kb in the small-angle limit. Kb describes bending strain energy, not the net signed K1; no restoring stiffness is added or changed. Tension, clamping, complex strain distribution and frequency/temperature-dependent internal friction require measurements or detailed analysis.
- **Measured**: enter a measured total Q and reference pressure (hPa), temperature, humidity and semi-arc for the current geometry. Click **Calibrate residual Q**. The solver evaluates a free oscillation at the reference conditions, subtracts the reciprocal gas Q and any explicit anelastic Q from the measured reciprocal Q, and stores the inferred positive residual. An inconsistent measurement is rejected. Thereafter pressure and amplitude changes recalculate gas losses, not the stored residual. Before a first calibration, this mode explicitly falls back to Manual Q. Recalibrate after changing the physical suspension, drag calibration or explicit loss model; edited reference fields alone do not change the saved residual.
- The measured cycle Q and per-channel energy loss remain available in the instruments, analysis, worker, and noise laboratory. Brownian suspension noise uses the new equivalent damping coefficient. Explicit anelastic loss is an additional contribution: avoid counting the same loss twice. Old configurations and runs import in Manual mode. Use automatic drive-strength tuning after changing losses if you want the same operating arc.
- Local typed/voice examples: “Set suspension loss mode to calculated”, “Set material Q to 5000”, “Set measured total Q to 15000”, “Calibrate residual Q”.

## Release 0.9.0 — Noise Laboratory

The general-purpose VPL gains a separate Noise Laboratory tab; the separate Fedchenko repository is unchanged. VPL pressure is still hPa. MicroSet is referenced with Bryan Mumford’s permission. Native MST formatting is unchanged; CSV adds detector jitter at the terminating crossing.

- Direct sources are off by default. Enable fundamental sources switches on independent gas and suspension Brownian torques, evaluated via one-sided carrier-frequency fluctuation-dissipation PSD 4 k_B T b. Gas uses linear impedance, not finite-Re nonlinear damping; suspension combines residual viscous loss and a narrowband equivalent from its Maxwell branch. Analytic phase-only Allan estimate is not a clock performance claim or guaranteed numerically resolved.
- Excess torque, horizontal acceleration (rigid mass first moment), equivalent magnetic torque, random shock torque pulses, and impulse magnitude/timing fluctuations are selectable. White Gaussian, finite-band pink/red octave-bank and sampled random-telegraph processes share an explicit seed but independent source streams. Pulse and detector streams use beat index; mechanical noise uses absolute simulated time. A zero RMS disables that source. Impulse magnitude is limited to nonnegative. Random shocks are Bernoulli occupancy bins with probability 1-exp(-rate*hold); not an exact overlapping impulse process.
- Detector readout noise is separate from mechanical motion: noisy timestamp differences and noisy amplitude appear in the MicroSet monitor and export; measured position and stochastic torque appear in Analysis. Negative measured amplitudes are clipped to zero for MicroSet; invalid/nonmonotonic detector intervals create a discontinuity. Clock error and frequency in regular simulation data stay mechanical.
- Schedule environment/suspension noise profiles with RMS (Gaussian or telegraph), seed, interval, start/end, finite octave band and dwell. Bounds clip extreme values and can bias the profile; the baseline is restored. Existing sine, seeded bounded uniform noise and measured environmental CSV continue to work. The profile system also accepts stiffness, creep, stretch, Q, impulse and gravity inputs.
- Preview selected source as a time/beat trace and one-sided Hann PSD; export samples and spectrum. Analyze a recorded run from consecutive positive BDCs, computing overlapping Allan deviation of true and readout time error, rate SD, amplitude SD, PSDs, and Pearson rate correlations. PSD and Allan use nominal full-cycle indexing; check stationarity and moderate clock deviations. Maximum 18,000 crossings in a historical noise report.
- In independent cancellable worker trials, vary one parameter for A/B using common random numbers, or isolate each active source and all sources. Optional replay of the current run scheduled profiles/perturbations from time zero; it excludes manual edits. Start from current controls, with active schedule baselines restored for trial replay. Repeat over 1–8 consecutive seeds; matched noise time grid is forced for all comparisons. Each trial is 20–7200 simulated s, total trial time capped at 57,600 s. Profiles and pulses retain absolute-time and beat-index seeds respectively. Outputs include statistics CSV, first-seed time-series CSV and complete JSON (all seed summaries and first-seed traces). No automatic retuning; tune A/B separately if that is your experimental question.
- New local voice commands include “Open noise laboratory”, “Enable fundamental noise”, “Disable noise”, “Calculate noise floor”, “Generate noise spectrum”, “Calculate Allan deviation”, “Run paired noise comparison”, “Isolate noise sources”, and “Stop noise study”. Set numerical parameters via the controls. Invited AI service and its allowances are unmodified.
- New run JSON format vf-run-9 and config vf-config-9; older saved files load with disabled noise/default settings. Noise studies are separate from saved physical run history. Existing CSV columns remain in hPa; native MST pressure is inHg.

Tests: `node test-vf.cjs` and `node test-noise.cjs` (kernel, UI harness, spectra, independent detector, replay, profile restoration, paired comparison, Monte Carlo and historical diagnostic workers). Real browser, calibrated real-world noise amplitudes and very long-run convergence still require validation.

## Release 0.8.0 — general-purpose pendulum laboratory

At the time of the 0.8 release the original public URL and repository remained unchanged. No Fedchenko suspension or electrical drive model was added.

### Physics and experiments

- **Clock error (ms)** is the signed difference between ideal elapsed clock time and simulated reference time, evaluated at each actual BDC beat: (1000[N/(2 f_{ref}) - t_N]). Positive is fast. Set the reference frequency for a new run (default 0.5 Hz). Clock error is maintained through timed parameter changes and numerical checkpoints. The rate in seconds/day is relative to the same reference. Older run files lack continuous beat-count state; their accumulated clock error is unavailable.
- **External disturbances:** continuous signed external torque, plus sinusoidal torque with independent amplitude, frequency and phase. For a finite mechanical impulse, schedule an **absolute** external torque change over a short interval; angular impulse is torque times duration. This is an equivalent torque model, not an applied base-acceleration geometry model.
- **Energy accounting:** plot or export mechanical energy, drive/external work, and dissipative energy per measured cycle, in µJ. Bob, rod, accessory, viscous suspension and anelastic suspension loss channels have separate equivalent Q values. Each contribution obeys (1/Q_i = E_{loss,i}/(2πar E)); the reciprocal contributions add. Thermal and geometry changes can exchange energy with the pendulum; drive minus loss alone need not equal mechanical energy change during parameter variations. A cycle interrupted by a physical parameter change is not treated as a completed stationary cycle.
- **Timed perturbations:** select relative percent or absolute parameter units. For example, temperature +1 °C from 600–1200 s, pressure −10 hPa, or external torque +0.02 mN·m from 30–30.1 s (2 µN·m·s angular impulse).
- **Profiles and noise:** select a parameter, sine or deterministic seeded uniform noise, peak deviation, start/end, update interval, period (sine), and seed. Values are held between samples and the baseline is restored at the end. Choose short update intervals for smoother changes; identical seeds reproduce identical noise sequences. The noise model is sampled parameter noise, not a calibrated power spectral density.
- **Environment CSV:** import numeric columns with header time_s,temperature_C,pressure_hPa,humidity_pct (time plus any subset of sensor columns). Times must be strictly increasing elapsed simulation seconds; set profile end later than last sample. Values are absolute. Each column is an independent profile, max 10,000 samples. Profile changes, pressure, temperature, and humidity appear in historical observations and MicroSet readings.

### Error budget and numerical accuracy

Select **Experiments & data → Calculate error budget**. The worker computes local signed sensitivities by independent finite-difference trials with unretuned geometry and drive, equilibrated initial temperatures and the specified initial amplitude. Reports ppm per parameter unit, equivalent ms/day per unit, and difference intervals. One-sided differences are used at bounds. The loss table reports mean per-cycle dissipation, equivalent Q and percent contribution. Export the table as CSV. An additional continuous parameter and step size are selectable. These are local short-run sensitivity coefficients, not an RSS estimate of real-world uncertainty; multiply by measured fluctuations and account for correlations to estimate an uncertainty budget.

**Check numerical convergence** repeats the nominal short experiment with 512, 1024 and 2048 steps per nominal cycle (pulse boundary subdivision and additional vibration/anelastic restrictions still apply). It compares frequency differences in equivalent ms/day. In the default driven model the benchmark gave 0.0151 ms/day (512 vs 2048) and 0.000838 ms/day (1024 vs 2048). That is a test of integration convergence over the benchmark, not proof of physical accuracy or month-long stability. The user can select a higher integration resolution before starting a run.

### Long-duration experiments and data

- Advance simulation uses a dedicated background integration worker; choose a duration or use the one-week/30-day presets. Progress, estimated time remaining, and a Stop advance control are provided. The completed portion of a stopped run is kept. Keep the page open and the device awake. The simulation still resolves every oscillation, so week/month runs may take many minutes or hours depending on settings and hardware. No artificial fast extrapolation is used.
- Continuation checkpoints occur every 512 nominal cycles; cycle timing and dissipation accounting carry across numerical checkpoints, and physical parameter changes retain continuous position, velocity, temperature and beat count. Completed segments archive their exact slow-stream samples when the chosen long-term interval is 60 s or greater. Shorter intervals and raw/cycle/MicroSet data are reconstructed on demand in a worker. Use Long term sampling for month-scale plots; export large raw/cycle datasets in time chunks. Data worker requests retain existing sample-count limits.
- Save a selected run into **browser storage** (IndexedDB) and restore it in a later session. Storage is local to that browser and site, and can be cleared by browser settings. Portable run JSON (vf-run-8) remains the reliable external backup.
- Export an **experiment protocol** JSON, or repeat the selected run protocol. A protocol contains initial settings, recording intervals, reference frequency, resolution, duration, scheduled absolute/relative disturbances and profiles (including seeds). It does not capture manual parameter edits mid-run; reproduce those with schedules when repeatability matters. Importing/repeating starts a new independent run and advances it with the specified protocol.
- In Analysis, use Compare and Additional runs (multi-select) to overlay several saved runs with common axes. FFT still requires a uniformly sampled interval.
- New local voice commands include “Plot accumulated clock error versus time”, “Increase temperature by one degree from 10 seconds to 20 seconds”, “Calculate error budget”, “Check numerical convergence”, “Save run to browser”, “Restore browser runs”, “Export experiment protocol”, and “Repeat experiment protocol”. File selection and arbitrary combined natural-language commands may still require keyboard interaction or a configured AI interpreter.

Regression tests: `node test-vf.cjs`. New checks cover absolute steps from zero, reproducible sampled profiles, BDC clock continuity across a checkpoint, energy-loss Q identity, the convergence benchmark, long integration worker, archived slow stream, voice commands and legacy imports. Full week/month duration validation remains future testing.

## Release 0.7.8

### Local gravity
Under **Laboratory → Environment**, enter local gravitational acceleration in m/s². The default remains 9.80665 m/s². Expand **Calculate gravity from latitude** to calculate WGS 84 normal gravity from latitude and approximate the free-air elevation correction. This is an estimate, not a local gravimetric survey. Changing gravity does not automatically move the bob; to preserve the nominal frequency, tune the bob separately if desired. Gravity affects the restoring torque, including buoyancy.

### Timed parameter perturbations
Under **Experiments & data → Timed parameter perturbations**, choose a continuous physical parameter, a signed percentage, and start and end times measured in **simulated elapsed seconds**. For example, enter pressure, +1%, 600 s and 1200 s. The simulation integrates to each boundary, applies the change relative to the parameter's value at the start, and restores that original value at the end without resetting motion or thermal state. The History event table shows the boundaries; raw/long-term and cycle analysis can plot pressure, humidity, ambient temperature and gravity alongside pendulum data.

Multiple different parameters can overlap; the same parameter cannot have overlapping perturbations. Pending perturbations can be canceled; active ones can be ended early. An active parameter cannot be manually edited before the perturbation ends. Schedules are specific to the current run and are saved with run JSON/snapshots. Starting a new run discards the schedule, retaining the current displayed physical settings. Percentage changes of zero are undefined for this purpose; choose a nonzero baseline. Percentage changes of temperature use the displayed Celsius value (e.g. +5% of 20°C is 21°C). Initial amplitude, material and geometry-type choices are not continuous perturbation parameters. Actual changes must remain within the parameter's allowed range.

### MicroSet output
From **MicroSet monitor**, export raw beat CSV or a MicroSet-style .mst file. The latter follows the format-1007 layout (seconds per beat, local time of day, peak half-swing amplitude in degrees, pressure in inches of mercury, temperature in Fahrenheit, relative humidity in percent, unused auxiliary reading zero). The date is in the header; midnight rollovers are represented as time of day, as in the instrument file. It is based on an actual instrument file layout but has not been opened in the original Windows MicroSet software.

The separate CSV includes full UTC timestamp, elapsed simulated seconds, seconds per beat, beats per second, measured amplitude, pressure in hPa, ambient temperature in Celsius, humidity, gravity, number of averaged beats, direction, and continuity group. These are the historical conditions at the terminating BDC crossing, not the latest control values. Timestamps correspond to run creation plus simulated elapsed time, so accelerated runs advance the recorded clock at simulated speed. Neither output adds instrument electronics or sensor noise.

The monitor retains up to 200,000 beats. **Experiments & data → MicroSet timing data** can export a chosen time range from the live run or stored/imported snapshot (separate CSV and MST buttons; up to 500,000 measured beats per export). Choose Export average (beats) for independent groups of N consecutive beats; the environmental values are sampled at the final crossing. The popup MST button uses its Average (beats) setting; the popup CSV remains raw. Legacy run/configuration JSON from release 0.7.7 is accepted with standard gravity as the default. Run JSON now uses vf-run-7 and configuration JSON vf-config-7.

### Example commands
- Set gravity to 9.81 meters per second squared.
- Schedule pressure by -1 percent from 600 seconds to 1200 seconds.
- Decrease temperature by five percent from ten minutes to twenty minutes.
- Export MicroSet data as MST.

### Numerical and integration regression
Run `node test-vf.cjs` with Node.js. The tests execute the actual page scripts with a lightweight DOM harness, verify frequency scaling with gravity, exact scheduled boundaries and restore values, run snapshots, historical beat data, the export layouts, and the historical worker replay. This does not replace interactive browser or physical instrument testing.

### Optional invited AI assistance

Enhanced natural-language interpretation may be offered to invited collaborators using the private service in [ai-service](ai-service/README.md). Ordinary speech commands and every scientific tool run locally without API charges. Each invited account has a $10 UTC-calendar-month AI allowance; its access code is separate from the administrator's OpenAI API key. In Talk to me, enter the invitation code and HTTPS service address in AI connection settings, then select Check AI allowance. The AI service must be deployed and configured before invitations are issued.

