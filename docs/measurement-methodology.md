# Measurement Methodology

RoofMax AI takes every roof measurement from a single source: the **Google
Solar API** (`buildingInsights:findClosest`). No area figure is derived from
footprint geometry, map tracing, or manual estimation. Implementation:
`app/roof-analysis-service.ts`, invoked from `app/api/analyze/route.ts`.

## Pipeline

1. **Address validation** — the submitted address is validated with the Google
   Address Validation API (`v1:validateAddress`, USPS CASS enabled). The
   canonical address and building anchor point returned by validation are what
   the Solar request uses.
2. **Solar lookup** — `GET solar.googleapis.com/v1/buildingInsights:findClosest`
   with `requiredQuality=MEDIUM`. The response's `solarPotential.roofSegmentStats`
   (per-segment pitch and slope area) and `solarPotential.wholeRoofStats` are
   stored on the property record in full (`building_insights_json`), together
   with imagery quality and imagery date.
3. **Area** — roof area is the Solar **slope area**: `wholeRoofStats.areaMeters2`
   when present, otherwise the sum of the segment `stats.areaMeters2` values.
   Segment areas from the Solar API are already pitch-corrected slope areas.
   Conversion: `sqft = areaM2 × 10.7639104167`.
4. **Squares** — `measuredSquares = sqft / 100`.
5. **Waste** — a fixed waste factor of **18%** is applied:
   `materialSquares = measuredSquares × 1.18`. (The estimate engine accepts a
   per-estimate waste override; 18% is the default everywhere.)
6. **Pitch** — the stored pitch is the area-weighted average of segment pitches,
   also expressed as a rise/12 ratio.
7. **Materials** (derived in `app/roof-analysis-service.ts`):
   - Shingle bundles: `ceil(materialSquares × 3)`
   - Underlayment rolls: `ceil(materialSquares / 10)`
   - Estimated ridge: `round(sqrt(sqft) × 2.25)` linear feet

## Confidence

Each saved measurement carries a confidence score and label (HIGH ≥ 85,
MEDIUM ≥ 70, LOW < 70), computed in `app/api/properties/route.ts`: a base of
70, plus an imagery-quality component (+12 for HIGH imagery, +7 for MEDIUM,
+2 otherwise) and +8 when Solar pitch data is present, clamped to 55–92. The
stored reasons record whether imagery quality and pitch were available, that
the area is the Google Solar figure, and that roof-outline verification is
pending. The full Solar payload is retained on the record
(`building_insights_json`), so any saved measurement can be re-derived and
audited against its source data.

## Field scouting adjustments

In the scouting map, an operator can drag the roof outline when tree cover or
imagery obstructs the Solar geometry. A changed outline is flagged on the
selection (`adjusted: true`, status "overlay adjusted by hand") and its area
is recomputed from the adjusted polygon (`app/ScoutingMap.tsx`,
`commitAdjust`). The measurement saved to the property record through the
analysis pipeline is the Solar measurement described above.
