# Privacy, security and safety

This describes what the code does today. Before publishing, turn it into a user-facing privacy policy reviewed by someone qualified for your jurisdictions.

## Data on the device

| Data | Where | Notes |
| --- | --- | --- |
| Callsign (username), random player id | SQLite | No email, phone, name or account |
| Sightings: vehicle id or a short field-note label, source, confidence, time | SQLite | **No location is ever recorded** |
| XP ledger, contracts, achievements, settings | SQLite | |
| Photos | Not kept by default | If the player turns on **Keep photos**, a 640 px metadata-free thumbnail is stored in the app's private documents folder |
| Daily recognition count | SQLite | For the client-side request cap |
| Collector account token | iOS Keychain / Android Keystore via expo-secure-store, this device only | Only when the economy is switched on. A random bearer token, no email or name |
| Unsent discovery claims and server receipts | SQLite (app schema v3) | Recognition id, vehicle id and the server's receipt (discovery id, VC, collectible serial). Unsent claims expire after 30 minutes; receipts are removed by Delete all data or when the server no longer has them |
| Recent crash reports | Memory | Scrubbed of bearer tokens, long ids, emails, file URIs, image data and coordinates; no vendor is connected |

The app asks for camera permission only. It has no location permission (location and microphone permissions are blocked in `app.json`), no analytics, no advertising SDKs and no crash-reporting SDK. `src/services/crashReporting.ts` scrubs errors and keeps them in memory until a vendor is chosen.

## What happens to a photo

1. **Faces and plates are pixelated on the phone first.** After the image is downscaled to 1024 px, Google ML Kit face detection and text recognition run on the device (`src/services/redaction.ts`). Only bounding boxes are kept; every recognised string is discarded immediately and is never stored, logged or sent. Each box is padded (30% for faces, 25% for text) and pixelated in pure JavaScript (`src/services/pixelate.ts`), then metadata is stripped again. ML Kit runs offline; images are never sent to Google for detection.
   - If the module is missing (for example in Expo Go) or fails, the scan is marked *not blurred*: it is **never uploaded and never kept**. The player identifies the car from the catalog instead.
   - The report shows a chip with what happened ("2 areas blurred", "Checked · nothing to blur" or "Not blurred · stays on phone").
2. The capture is resized to at most 1024 px on the longest edge and re-encoded as JPEG at quality 0.7. This keeps enough detail to recognise a car's shape while making small text much harder to read.
3. EXIF, GPS, XMP, ICC and comment segments are stripped by `stripJpegMetadata` as a second safeguard after the re-encode.
4. The original full-resolution capture, the redacted intermediate and the encoder's temporary file are deleted immediately.
5. The prepared image stays in memory for the current scan only.
6. It is sent to the recognition server **only** when the build is configured for real recognition, the player has given cloud consent, **and** redaction succeeded. Without consent the app offers manual identification.
7. The server strips metadata again, sends the image to the AI provider and returns the result. It never writes images to disk or logs them. It keeps a SHA-256 hash of the image with the recognition result for 24 hours, so an identical photo is answered without a second paid call; the hash cannot be turned back into the image. With a collector account, the hash is also kept with that account's recognition, and once a photo backs a confirmed discovery its hash goes into `claimed_images` (no account id, kept indefinitely) so the same photo cannot earn again on any account.
8. After the sighting is saved, the image is discarded unless Keep photos is on **and** it was redacted.

The AI provider (Anthropic) processes the image under its API terms. Check its current data retention terms and reflect them in your privacy policy.

## Licence plates, people and places

- The app never performs licence plate recognition. No OCR runs on the device or the server.
- The server's instructions tell the model to identify make, model and generation only, and never to read, transcribe or mention plates, people, faces, addresses or locations. Text in the image is treated as scene content, not instructions.
- Recognition responses are validated against a fixed schema, so free text can only appear in the short, length-capped `notes` field.
- **Limitation:** automatic detection can miss a face or plate (small, angled, partly hidden or unusual plates). Downscaling, no image retention on the server and the model instructions remain as further layers. The native module has not yet been compiled and tested on a device: see PROGRESS.md for the device test script.

## Credentials and abuse protection

- The app contains no secrets. `EXPO_PUBLIC_*` values (recognition mode and endpoint) are public by design.
- The Anthropic API key exists only in the server's environment.
- Requests carry an anonymous install id: the first 32 hex characters of SHA-256(`vynr-rate-limit:` + random player id). It cannot be linked back to the player and is used only for rate limiting.
- Cost controls stack: 40 automatic identifications per device per day in the app; persistent per-install and per-IP minute and day limits on the server; a concurrency cap; a global daily request budget; daily and monthly dollar ceilings that reserve each call's worst-case cost before it runs; a 24-hour duplicate-photo cache; and the workspace spend limit you set in the Anthropic console.
- Every request and response is validated on both sides. The client treats the server as untrusted, and the server treats the model as untrusted.
- **Limitation:** the install id is not device attestation. A determined attacker can rotate ids, which is why the per-IP and global limits exist. For a public launch, add App Attest (iOS) or Play Integrity (Android). See TASKS.md.

## Share cards

Share cards are built from an allowlist (`src/share/card.ts`): make, model, generation, years, rarity, discovery number, XP, VC, collector name and the month spotted. They never contain location, a plate, the exact time or anything from street intel. A photo is included only when the player chooses it and the stored thumbnail was redacted; otherwise the card shows the vehicle art. Sharing goes through the system share sheet, so nothing is posted by the app itself.

## Player controls

- **Cloud recognition consent**: asked during onboarding with an explanation, off by default, and can be changed any time in Profile.
- **Keep photos**: off by default.
- **Export my data**: a JSON file through the share sheet. It contains every record, and photos are flagged as present but their device paths are left out.
- **Delete all data**: wipes the database and every stored photo, then starts a fresh profile with consent reset to off. It asks for confirmation first.
- **Collector account** (when the economy is on): export and delete are in Collection, Collector account, and stay available when social features are off. Deleting removes everything listed in docs/BACKEND.md and forgets the token on the phone. Public profiles are off by default; block and report are available.
- The full in-app explanation is on the Privacy screen.

## Safety rules

Onboarding requires the player to acknowledge these rules before continuing, and the scanner repeats the key ones:

- Never scan while driving. Use VYNR only as a pedestrian or a parked passenger.
- Stay on public ground. Never trespass or enter restricted areas.
- Never touch, lean on or approach a vehicle closely to get a shot. Respect owners who ask you not to photograph their car.
- No feature rewards proximity, location, speed or access, and nothing in the game asks the player to approach a vehicle.
- VYNR never interacts with vehicle locks, keys, electronics or security systems. It only processes photos.
