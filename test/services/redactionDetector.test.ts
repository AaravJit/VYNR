/**
 * Prompt 5: the ML Kit adapter behind redaction must fail closed. Any error in
 * face or text detection becomes a rejection, which prepareForRecognition turns
 * into a "not redacted" result that is never uploaded or kept (see
 * test/services/prepare.test.ts and test/recognition/gated.test.ts).
 */
let mockFaces: unknown = { success: true, faces: [] };
let mockText: unknown = { blocks: [] };
let mockTextError: Error | null = null;

jest.mock(
  '@infinitered/react-native-mlkit-face-detection',
  () => ({
    RNMLKitFaceDetector: class {
      async initialize() {}
      async detectFaces() {
        return mockFaces;
      }
    },
  }),
  { virtual: true },
);
jest.mock(
  '@infinitered/react-native-mlkit-text-recognition',
  () => ({
    recognizeText: async () => {
      if (mockTextError) throw mockTextError;
      return mockText;
    },
  }),
  { virtual: true },
);

const { mlKitDetector, RedactionUnavailableError } = require('@/services/redaction') as typeof import('@/services/redaction');

const face = (x: number, y: number, w: number, h: number) => ({ frame: { origin: { x, y }, size: { x: w, y: h } } });
const line = (left: number, top: number, right: number, bottom: number) => ({ frame: { left, top, right, bottom } });

beforeEach(() => {
  mockFaces = { success: true, faces: [] };
  mockText = { blocks: [] };
  mockTextError = null;
});

describe('ML Kit redaction adapter', () => {
  it('returns face and text-line boxes, keeping no recognised text', async () => {
    mockFaces = { success: true, faces: [face(10, 20, 30, 40)] };
    mockText = { blocks: [{ text: 'AB12 CDE', ...line(0, 0, 200, 50), lines: [{ text: 'AB12 CDE', ...line(100, 300, 180, 320) }] }] };
    const regions = await mlKitDetector().detect('file:///x.jpg');
    expect(regions).toEqual([
      { x: 10, y: 20, width: 30, height: 40, kind: 'face' },
      { x: 100, y: 300, width: 80, height: 20, kind: 'text' },
    ]);
    expect(JSON.stringify(regions)).not.toContain('AB12');
  });

  it('falls back to the whole block when a block has no lines', async () => {
    mockText = { blocks: [{ ...line(5, 5, 60, 25), lines: [] }] };
    expect(await mlKitDetector().detect('file:///x.jpg')).toEqual([{ x: 5, y: 5, width: 55, height: 20, kind: 'text' }]);
  });

  it('rejects when face detection reports failure', async () => {
    mockFaces = { success: false, error: 'model missing' };
    await expect(mlKitDetector().detect('file:///x.jpg')).rejects.toBeInstanceOf(RedactionUnavailableError);
  });

  it('rejects when text recognition throws, even if faces were found', async () => {
    mockFaces = { success: true, faces: [face(1, 1, 10, 10)] };
    mockTextError = new Error('text recognizer crashed');
    await expect(mlKitDetector().detect('file:///x.jpg')).rejects.toThrow('text recognizer crashed');
  });

  it('rejects on a malformed text result instead of skipping text redaction', async () => {
    mockText = undefined;
    await expect(mlKitDetector().detect('file:///x.jpg')).rejects.toThrow();
  });

  it('drops malformed boxes but keeps valid ones', async () => {
    mockFaces = { success: true, faces: [face(NaN, 0, 10, 10), face(0, 0, 0, 10), face(2, 2, 8, 8)] };
    expect(await mlKitDetector().detect('file:///x.jpg')).toEqual([{ x: 2, y: 2, width: 8, height: 8, kind: 'face' }]);
  });
});
