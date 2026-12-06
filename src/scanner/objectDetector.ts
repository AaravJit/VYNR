import { type Box, clampBox } from './tracking';

/**
 * Proposes object boxes in a frame, entirely on the device.
 *
 * ML Kit's default object detector has no "vehicle" class (its coarse
 * categories are home goods, fashion, food, plants and places). It proposes
 * boxes, and `rejectNonVehicles` drops objects that are confidently one of
 * those non-vehicle classes or have a shape no car has. Whether a remaining
 * object is a vehicle is decided by the cloud answer, which the gates in
 * `livePolicy.ts` keep rare. See docs/SOURCE_REGISTER.md.
 */
export interface ObjectProposer {
  /** Boxes normalised to the image size (0..1), largest first. */
  propose(fileUri: string, width: number, height: number): Promise<Box[]>;
}

export class DetectorUnavailableError extends Error {
  constructor(message = 'On-device object detection is not available.') {
    super(message);
    this.name = 'DetectorUnavailableError';
  }
}

interface RawRect {
  origin?: { x: number; y: number };
  size?: { x: number; y: number };
}

interface RawObject {
  frame: RawRect;
  labels?: { text: string; confidence: number }[];
}

/**
 * ML Kit's coarse classifier labels that are never a vehicle. A box labelled
 * one of these with reasonable confidence is dropped on the phone, so a
 * plant, a plate of food or a shoe never reaches the paid cloud check. Cars
 * get no label from this classifier, so an unlabelled box is kept.
 */
export const NON_VEHICLE_LABELS = ['fashion good', 'food', 'home good', 'plant'] as const;
const NON_VEHICLE = new Set<string>(NON_VEHICLE_LABELS);
export const NON_VEHICLE_MIN_CONFIDENCE = 0.55;

/**
 * Whether a box's shape could be a vehicle seen from the street. In pixels,
 * cars range from about 0.75:1 (head-on, close) to about 4.5:1 (side-on with
 * a long body). Tall, narrow boxes are usually people, poles or doors.
 */
export function plausibleVehicleShape(widthPx: number, heightPx: number): boolean {
  if (!(widthPx > 0 && heightPx > 0)) return false;
  const aspect = widthPx / heightPx;
  return aspect >= 0.75 && aspect <= 4.5;
}

/**
 * Drops objects that are clearly not vehicles before any cloud call: confident
 * non-vehicle labels and implausible shapes. Conservative on purpose: when in
 * doubt a box is kept and the remaining gates and the cloud decide.
 */
export function rejectNonVehicles(objects: RawObject[]): RawRect[] {
  return objects
    .filter((o) => {
      const label = o.labels?.[0];
      if (label && NON_VEHICLE.has(label.text.trim().toLowerCase()) && label.confidence >= NON_VEHICLE_MIN_CONFIDENCE) return false;
      const size = o.frame?.size;
      return !size || plausibleVehicleShape(size.x, size.y);
    })
    .map((o) => o.frame);
}

/** Converts ML Kit frames (image pixels) into normalised boxes, dropping malformed ones. */
export function normaliseFrames(frames: RawRect[], width: number, height: number): Box[] {
  if (!(width > 0 && height > 0)) return [];
  const boxes: Box[] = [];
  for (const f of frames) {
    if (!f.origin || !f.size) continue;
    const b = clampBox({ x: f.origin.x / width, y: f.origin.y / height, width: f.size.x / width, height: f.size.y / height });
    if (Number.isFinite(b.x + b.y + b.width + b.height) && b.width > 0 && b.height > 0) boxes.push(b);
  }
  return boxes.sort((a, b) => b.width * b.height - a.width * a.height);
}

type DetectorModule = typeof import('@infinitered/react-native-mlkit-object-detection');
type Detector = InstanceType<DetectorModule['RNMLKitDefaultObjectDetector']>;

let shared: Promise<Detector> | null = null;

/** ML Kit default detector in single-image mode with multiple objects. Loaded lazily, once. */
export function mlKitObjectProposer(): ObjectProposer {
  return {
    async propose(fileUri, width, height) {
      if (!shared) {
        shared = (async () => {
          let mod: DetectorModule;
          try {
            // Lazy require: throws where the native module is missing (Expo Go, web, tests).
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            mod = require('@infinitered/react-native-mlkit-object-detection');
          } catch {
            throw new DetectorUnavailableError();
          }
          const d = new mod.RNMLKitDefaultObjectDetector({
            detectorMode: 'singleImage',
            shouldEnableMultipleObjects: true,
            // The coarse classifier lets the phone reject obvious non-vehicles (see rejectNonVehicles).
            shouldEnableClassification: true,
          });
          await d.load();
          return d;
        })();
        // A failed load is not cached, so a later attempt can retry.
        shared.catch(() => {
          shared = null;
        });
      }
      const detector = await shared;
      const objects = await detector.detectObjects(fileUri);
      return normaliseFrames(rejectNonVehicles((objects ?? []) as unknown as RawObject[]), width, height);
    },
  };
}

/**
 * Fallback when no detector is available (web preview, Expo Go): the centre of
 * the frame is treated as the target, so framing still relies on the player and
 * the other gates (sharpness, exposure, stability via the perceptual hash, cooldown,
 * session cap) still apply. Never used to claim a vehicle was found.
 */
export const centreProposer: ObjectProposer = {
  async propose() {
    return [{ x: 0.15, y: 0.25, width: 0.7, height: 0.5 }];
  },
};
