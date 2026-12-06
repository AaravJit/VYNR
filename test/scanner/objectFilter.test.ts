import { normaliseFrames, plausibleVehicleShape, rejectNonVehicles } from '@/scanner/objectDetector';

const frame = (w: number, h: number) => ({ origin: { x: 10, y: 10 }, size: { x: w, y: h } });

describe('on-device non-vehicle rejection', () => {
  it('drops confidently non-vehicle objects before any cloud call', () => {
    const kept = rejectNonVehicles([
      { frame: frame(400, 200), labels: [] },
      { frame: frame(300, 200), labels: [{ text: 'Plant', confidence: 0.8 }] },
      { frame: frame(300, 200), labels: [{ text: 'Food', confidence: 0.9 }] },
      { frame: frame(300, 200), labels: [{ text: 'Home good', confidence: 0.4 }] },
    ]);
    // The unlabelled box and the low-confidence label are kept; when in doubt the cloud decides.
    expect(kept).toHaveLength(2);
  });

  it('drops shapes no car has, such as a person standing', () => {
    expect(plausibleVehicleShape(120, 400)).toBe(false);
    expect(plausibleVehicleShape(400, 300)).toBe(true);
    expect(plausibleVehicleShape(900, 200)).toBe(true);
    expect(plausibleVehicleShape(1000, 100)).toBe(false);
    expect(plausibleVehicleShape(0, 100)).toBe(false);
    expect(rejectNonVehicles([{ frame: frame(100, 400) }])).toHaveLength(0);
  });

  it('keeps the largest plausible vehicle first after normalising', () => {
    const boxes = normaliseFrames(rejectNonVehicles([{ frame: frame(200, 150) }, { frame: frame(600, 300) }, { frame: frame(80, 400) }]), 1000, 1000);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.width).toBeCloseTo(0.6);
  });
});
