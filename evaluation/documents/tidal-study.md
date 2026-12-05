# Tidal Sensor Study

## Abstract
This fictional study evaluates a low-cost sensor for monitoring canal water levels. The device samples its pressure sensor every thirty seconds and transmits a daily digest. We compared its measurements with a calibrated reference gauge at three canal sites. The study used forty-eight observations collected during a fourteen-day pilot. The goal was to test measurement stability and identify limitations before a larger deployment, rather than to claim that the prototype is ready for flood warnings.

The prototype combines a pressure sensor, a local logger, and a battery-powered radio. A daily digest reduces communication traffic, while the local logger preserves individual readings for later review. The reference gauge provides an independent comparison. The three sites were chosen to include both calm and disturbed water conditions. Each observation was checked against the reference before the aggregate errors were calculated. No model was trained on participant information and the pilot did not evaluate emergency alerts. The prototype was evaluated only at the selected sites during the stated pilot period.

The median absolute error was 2.5 centimetres. Battery operation lasted eighteen days under the pilot configuration. Firmware version TS-7B was used for every pilot observation. These findings support a larger calibration trial, but they do not establish reliability during storms.

## Introduction
Canal operators need accessible water-level measurements. A reference gauge remains the baseline for this small fictional study. The pilot was led by Mira Sen. The equipment budget was 18,600 INR. The pilot ended on 12 August 2026.

## Methods
The sensor sampling interval was thirty seconds. The team collected forty-eight observations over fourteen days at three canal sites. Measurements were compared with a calibrated reference gauge. The pilot used firmware TS-7B and stored readings locally before preparing the daily radio digest.

### Calibration
At each site, the sensor was compared against the reference gauge before observations began. Calibration was checked each morning. The study did not use satellite measurements.

## Results
The median absolute error was 2.5 centimetres. The largest recorded error was 7 centimetres during disturbed water. Battery operation lasted eighteen days. The radio delivered 46 of 48 daily digests without a retry. The pilot's 18,600 INR equipment budget was not exceeded.

## Limitations
Only three sites and fourteen days of measurements were included. No storm-period data were collected. The study cannot establish storm-warning reliability. The reported battery life applies only to the pilot's sampling and communication settings.

## Conclusion
The prototype should proceed to a larger calibration trial. It should not be used for flood warnings on the evidence from this pilot. Mira must prepare the calibration protocol by 20 September 2026. A storm-period validation study remains future work.

## References
Canal Measurements Handbook, fictional edition, 2024.
