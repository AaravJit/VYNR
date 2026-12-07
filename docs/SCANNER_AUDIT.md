# Scanner and redaction audit (Prompt 5)

## Object detection is not vehicle detection

ML Kit's default object detector proposes boxes and gives them coarse labels: fashion good, food, home good, place, plant. **It has no vehicle class.**

`rejectNonVehicles` (`src/scanner/objectDetector.ts`) is a cost and privacy pre-check. It drops two kinds of box:

- boxes confidently labelled as one of four non-vehicle classes;
- boxes whose shape no car has (aspect below 0.75 or above 4.5).

**It does not detect vehicles.** These pass it, and the tests in `test/scanner/objectFilter.test.ts` record that:

- dogs and other animals seen side-on;
- bicycles and motorcycles;
- groups of people, or a seated or crouching person;
- bus shelters, kiosks and other boxy street furniture;
- anything ML Kit labels "place".

What happens to a box that passes:

1. It must still pass the live gates in `src/scanner/livePolicy.ts`: target size, steadiness, sharpness, exposure, duplicate suppression, cooldown and the session cap.
2. It must pass consent, the daily allowance and redaction (`src/recognition/gated.ts`).
3. Only then may it be sent, and the cloud answers "no vehicle".

The cost of a pass-through is one recognition call within the existing limits. It is not a privacy leak, because the photo is redacted first.

Prompt 4's summary said people, animals and bikes are rejected on the phone. That was wrong: only standing people are, by shape. The docs now say what is above.

**Better option.** A real on-device vehicle classifier, such as a custom ML Kit model with a vehicle class, would cut wasted calls. It needs a licensed model and device testing.

## Redaction failure paths

| Failure | What happens | Test |
| --- | --- | --- |
| ML Kit modules missing (Expo Go, web) | `RedactionUnavailableError`; status `unavailable`; never uploaded or kept | `test/services/prepare.test.ts` |
| Face detection reports failure | `RedactionUnavailableError` | `test/services/redactionDetector.test.ts` |
| Text recognition throws, even if faces were found | Rejection; status `failed`; never uploaded or kept | same |
| Malformed text result | Rejection rather than skipping plate redaction | same |
| Malformed boxes | Dropped; valid boxes still pixelated | same |
| Status other than `redacted` at upload time | Manual identification; nothing sent | `test/recognition/gated.test.ts` |
| App backgrounded mid-scan | Camera off, no sampling, in-flight upload cancelled | `test/ui/scanner.test.tsx`, `test/scanner/liveScanner.test.ts` |

## Known limits (need a phone to measure)

- **Small faces.** `minFaceSize` is 0.02 of the image width, about 20 px at 1024 px. Smaller, distant faces may not be detected. At that size they are hard to recognise after the 1024 px downscale, but this is not measured.
- **Plates.** They are found by text recognition, not a plate detector. Plates that are angled, dirty, partly hidden, very small, or in unusual fonts or scripts may be missed. Text recognition also finds signs and stickers, which are pixelated too.
- **Low light and motion blur.** These reduce both face and text detection. The live gates refuse dark and blurred frames for recognition, but a frame that passes can still have a missed face.
- **No independent check.** Nothing confirms a pixelated region covers the whole plate.

The device test script (`docs/PROMPT5_REPORT.md`) asks for a measured miss rate on real scenes before any public release.
