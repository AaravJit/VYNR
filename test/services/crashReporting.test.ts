import { installGlobalHandler, recentCrashes, reportError, scrub, setCrashSink } from '@/services/crashReporting';

describe('crash reporting', () => {
  it('scrubs tokens, ids, files, image data, emails and coordinates', () => {
    const s = scrub(
      `Bearer abc.def ${'x'.repeat(40)} file:///var/mobile/photo.jpg data:image/jpeg;base64,AAAA me@example.com 51.50735, -0.12776`,
    );
    expect(s).toBe('Bearer [token] [id] [file] [data] [email] [coords]');
  });

  it('keeps recent reports locally by default and forwards to a configured sink', () => {
    reportError(new Error('boom at file:///x.jpg'), { context: 'test' });
    expect(recentCrashes().at(-1)).toMatchObject({ message: 'boom at [file]', context: 'test', fatal: false });
    const capture = jest.fn();
    setCrashSink({ capture });
    reportError('plain');
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ message: 'plain' }));
    setCrashSink(null);
  });

  it('wraps the global handler and still calls the original', () => {
    let handler: (e: unknown, f?: boolean) => void = () => undefined;
    const original = jest.fn();
    const utils = { getGlobalHandler: () => original, setGlobalHandler: (h: typeof handler) => (handler = h) };
    expect(installGlobalHandler(utils)).toBe(true);
    handler(new Error('fatal one'), true);
    expect(original).toHaveBeenCalled();
    expect(recentCrashes().at(-1)).toMatchObject({ message: 'fatal one', fatal: true });
  });
});
