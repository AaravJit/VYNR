# Recognition benchmark

**Status: the harness is built and tested, but it has not been run.** There are
no accuracy numbers yet. Running it needs an API key and a set of real photos
you have the right to send to a third-party API, and neither was available in
the build environment. Until it runs, VYNR treats the model's confidence as
uncalibrated and shows only a coarse band ("Strong / Possible / Weak match"),
never a percentage.

## What it measures

`server/scripts/benchmark.ts` sends each photo through the exact production
path (same prompt, same Haiku → Sonnet escalation, same image limits) and reports:

- vehicle detected rate
- top-1 make, top-1 make + model, model in top 3
- generation accuracy, for photos labelled with a generation
- **reliability by confidence band**: accuracy of answers the model called
  high, medium and low. This is the check that decides whether bands can ever
  be presented as more than self-reported
- accuracy per tag (modified, night, rear, partial, rebadge, rare…)
- latency p50 and p95, escalation rate, total cost and cost per 1,000
- the first 15 misses, for failure analysis

## Building the photo set

Aim for **at least 300 photos** across the catalog, with deliberate hard cases:

| Tag | Why | Target share |
| --- | --- | --- |
| *(none)* | Clean three-quarter view in daylight | 40% |
| `rear`, `side`, `partial` | Real street framing | 20% |
| `night`, `rain` | Bad light | 10% |
| `modified` | Wheels, wraps, body kits | 10% |
| `similar-gen` | Facelifts and neighbouring generations | 10% |
| `rebadge` | Twins such as GR86 / BRZ | 5% |
| `not-in-catalog` | Should be reported as unmatched, not forced into a catalog car | 5% |

Use your own photos, or photos whose licence allows this use (for example
Wikimedia Commons images under CC0 or CC BY with attribution kept in the
manifest). Blur faces and plates first. Resize to 1024 px on the long edge,
which is what the app sends, for example `sips -Z 1024 *.jpg` on macOS or
`mogrify -resize 1024x1024\> *.jpg` with ImageMagick.

## Manifest

A JSON array next to the photos:

```json
[
  {
    "file": "photos/gr86-01.jpg",
    "width": 1024,
    "height": 683,
    "make": "Toyota",
    "model": "GR86",
    "generation": "ZN8",
    "tags": ["rebadge"],
    "source": "Own photo, 2026-11-20",
    "license": "Owner"
  }
]
```

Use the catalog's make, model and generation names so scores line up with what
the app matches. Set `generation` to `null` when you are not sure.

Optional `expect` (default `"vehicle"`) adds negative cases:

- `"no_vehicle"`: a photo with no car in it (a bike, a van wrap poster, an
  empty street). Any detection counts as a false positive.
- `"unknown_vehicle"`: a real car that is not in the catalog. The run records
  `forcedIntoCatalog` when the model still names a catalog make and model.

Tag photos with `night` or `modified` to get the per-condition rows below.

### Categories (Prompt 5)

`docs/benchmark-manifest.template.json` has one example entry per category.
`COVERAGE_TARGETS` in `server/scripts/benchmark.ts` sets the minimum count for
each category before its numbers are worth reporting:

| Category | How to mark it | Target |
| --- | --- | --- |
| Common cars | tag `common` | 60 |
| Rare cars | tag `rare` | 30 |
| Look-alike generations (for example 911 991 and 992) | tag `similar-generation`, with `generation` set | 30 |
| Modified cars | tag `modified` | 20 |
| Night | tag `night` | 20 |
| Partial vehicles | tag `partial` (add `rear` where it applies) | 20 |
| Non-car objects (bicycles, motorcycles, animals, people, vans with car-like wraps) | `"expect": "no_vehicle"` | 30 |
| Cars not in the catalog | `"expect": "unknown_vehicle"` | 20 |
| Near-duplicate and replayed photos (re-encoded, cropped or re-photographed copies) | `"duplicateOf": "<file of the original>"` | 20 |
| Privacy-sensitive scenes | `"privacy": ["face", "plate"]` and `"redacted": true` | 20 |

- **Byte-identical replays** are refused by the server (`claimed_images`, tested in `server/test/hardening.test.ts`). The benchmark measures the harder case: near-duplicates, which a byte hash cannot catch.
- **Privacy-sensitive photos** must be pixelated before they enter the set, because the benchmark sends images to the API. Redaction recall itself is measured on a phone, not here (docs/SCANNER_AUDIT.md).

### Check before spending

```bash
cd server
node scripts/benchmark.ts ../bench/manifest.json --check
```

`--check` is free and calls nothing. It reports:

- missing files, sources or licences;
- oversized images;
- privacy photos not marked as redacted;
- broken `duplicateOf` links;
- coverage per category.

A paid run refuses a manifest that has errors.

### Cost cap

The benchmark calls the API directly, so the server's spend ledger does not
see it. `--max-cost-usd` (default **2**, the owner's daily development
ceiling) stops the run before any photo whose worst-case cost would pass the
cap. Spread a 300-photo set over several days if needed.

## Metrics

`computeMetrics` in `server/scripts/benchmark.ts` produces, and `--out` saves:

| Metric | Meaning |
| --- | --- |
| Make, model, generation accuracy | Share of `vehicle` photos with the right answer |
| False-positive rate | Share of `no_vehicle` photos where a vehicle was detected |
| False-negative rate | Share of `vehicle` photos where no vehicle was reported |
| Rare, partial accuracy | Model accuracy on photos tagged `rare` or `partial` |
| Look-alike generations | Generation accuracy on photos tagged `similar-generation` |
| Near-duplicates accepted again | Share of `duplicateOf` photos identified (confidence at least 0.7) as the same car as their original, so they would earn again |
| Unknown handling | Share of `unknown_vehicle` photos not forced into a catalog car |
| Confident error rate | Share of answers shown as identified (confidence at least 0.7) that were wrong |
| Modified and night accuracy | Model accuracy on photos tagged `modified` or `night` |
| Latency p50 and p95 | Per photo, including escalation |
| Escalation frequency | Share of photos that needed the second model |
| Cost per successful discovery | Total spend divided by correct answers the app would show as identified |

No results are recorded yet: the benchmark needs an API key and a photo set
the owner has rights to. Do not fill this table from estimates.

## Running

```bash
cd server
node scripts/benchmark.ts ../bench/manifest.json --check
ANTHROPIC_API_KEY=... node scripts/benchmark.ts ../bench/manifest.json --max-cost-usd 2 --out ../bench/results.json
# Try a subset first (cost check):
ANTHROPIC_API_KEY=... node scripts/benchmark.ts ../bench/manifest.json --limit 20
# Compare without escalation:
RECOGNITION_ESCALATION_MODEL=off ANTHROPIC_API_KEY=... node scripts/benchmark.ts ../bench/manifest.json
```

At the default settings 300 photos should cost well under $1 (see RESEARCH.md).

## After the first run

1. Paste the summary here with the date, model versions and photo count.
2. If high-band accuracy is not clearly above medium, keep showing bands only.
3. Tune `ESCALATE_BELOW_CONFIDENCE` from the reliability table: escalate the
   band where the fast model's accuracy drops.
4. Add the misses as regression cases and re-run after prompt changes.
