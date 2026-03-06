# GTFS Variant Filtering Guardrail

## Why this exists

Metrovalencia GTFS includes low-frequency short-turn/service variants (for example movements that terminate near depot access points such as Machado). If those variants are treated as canonical line geometry, the map shows incorrect branches for the main line (for example `L5`/`L7` appearing to regularly terminate at Machado).

## Current policy

Implemented in [`packages/backend/src/adapters/gtfs.adapter.ts`](../packages/backend/src/adapters/gtfs.adapter.ts):

- Group trips by canonical line and station-sequence variant.
- Count trips per variant.
- Keep only variants that pass the trip-frequency threshold:
  - minimum share of top variant: `20%` (`MIN_VARIANT_TRIP_SHARE`)
  - minimum absolute trips (for busy lines): `2` (`MIN_VARIANT_TRIPS`)
  - absolute-trip threshold applies when top variant has at least `10` trips (`MIN_TOTAL_TRIPS_FOR_ABSOLUTE_THRESHOLD`)
- If no variant passes (edge case), keep the top variant as fallback.
- Use retained variants to build canonical `line.stations`, `line.shape`, and `line.variants`.

This keeps common passenger patterns while filtering operational short-turn noise.

## Regression coverage

Covered by backend test:

- [`packages/backend/tests/gtfs.adapter.test.ts`](../packages/backend/tests/gtfs.adapter.test.ts)
  `loadGtfsStatic filters low-frequency short-turn variants from canonical line geometry`

Do not remove this test unless the filtering strategy is replaced with an equivalent or stricter guardrail.
