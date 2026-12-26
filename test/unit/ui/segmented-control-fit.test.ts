import {
  allHeaderLabelsFit,
  HEADER_METRICS,
  HEADER_MIN_NAME_SCALE,
  headerOptionParts,
  headerOptionWidth,
  headerTrackFit,
  headerTrackMode,
} from '@/components/ui/segmented-control/fit';

const m = { pad: 17, namesPad: 17, icon: 18, gap: 8, chrome: 10 };

describe('headerOptionWidth', () => {
  it('adds the label to the icon (the new dot is a badge and takes no room)', () => {
    expect(headerOptionWidth(null, m)).toBe(52);
    expect(headerOptionWidth(40, m)).toBe(100);
  });
});

describe('allHeaderLabelsFit', () => {
  it('fits when the labelled options and the track chrome fit the space', () => {
    // 10 + (52 + 8 + 40) * 2 = 210
    expect(allHeaderLabelsFit([40, 40], 210, m)).toBe(true);
    expect(allHeaderLabelsFit([40, 40], 209, m)).toBe(false);
  });

  it('is undecided until every label and the space are measured', () => {
    expect(allHeaderLabelsFit([40, undefined], 400, m)).toBeNull();
    expect(allHeaderLabelsFit([40, 40], null, m)).toBeNull();
    expect(allHeaderLabelsFit([40, 40], 0, m)).toBeNull();
  });
});

describe('headerOptionParts', () => {
  it('names alone, icons and names, or icons with the selected name', () => {
    expect(headerOptionParts(false, 'names')).toEqual({ label: true, icon: false });
    expect(headerOptionParts(false, 'full')).toEqual({ label: true, icon: true });
    expect(headerOptionParts(false, 'compact')).toEqual({ label: false, icon: true });
    expect(headerOptionParts(true, 'compact')).toEqual({ label: true, icon: true });
  });
});

describe('headerTrackMode', () => {
  it('shows names alone on a names-first track, shrunk to fit, else scrolling', () => {
    // 10 + 2 x (34 + 40) = 158
    expect(headerTrackFit([40, 40], 158, m, true)).toEqual({ mode: 'names', scale: 1 });
    const shrunk = headerTrackFit([40, 40], 150, m, true);
    expect(shrunk.mode).toBe('names');
    expect(shrunk.scale).toBeLessThan(1);
    expect(headerTrackMode([40, 40], 100, m, true)).toBe('scroll');
  });

  it('never shows icons and names on a names-first track', () => {
    expect(headerTrackMode([40, 40], 1000, m, true)).toBe('names');
  });

  it('shows icons and names on a Feed-style track when they all fit', () => {
    expect(headerTrackMode([40, 40], 1000, m, false)).toBe('full');
  });

  it('a Feed-style track drops its icons before a name shrinks or goes', () => {
    // Icons and names need 10 + 2 x (60 + 40) = 210; names alone 158.
    expect(headerTrackFit([40, 40], 209, m, false)).toEqual({ mode: 'names', scale: 1 });
    for (const space of [150, 100]) {
      expect(headerTrackFit([40, 40], space, m, false)).toEqual(headerTrackFit([40, 40], space, m, true));
    }
  });

  it('stays compact until everything is measured', () => {
    expect(headerTrackMode([40, undefined], 1000, m, true)).toBe('compact');
    expect(headerTrackMode([40, 40], null, m, false)).toBe('compact');
  });
});

describe('the 1.1x header track at 375pt', () => {
  // 375 less 2 x 6 side pad, the Feed status icon and the ? (44 each), and
  // 4pt either side of the track. Widths: 15.5pt bold SF, measured off-device.
  const feedSpace = 375 - 12 - 88 - 8;

  it('shows Feed and Stories with their labels', () => {
    expect(allHeaderLabelsFit([40, 59], feedSpace, HEADER_METRICS)).toBe(true);
  });

  // Library and You have no side controls: 375 less 2 x 6 and 4 x 2.
  const fullSpace = 375 - 12 - 8;

  it('You in English shows its names', () => {
    expect(headerTrackMode([54, 69, 105], fullSpace, HEADER_METRICS, true)).toBe('names');
  });

  it('Library in English shows its names at 375 and 390', () => {
    const widths = [50, 98, 60, 43];
        expect(headerTrackMode(widths, fullSpace, HEADER_METRICS, true)).toBe('names');
    expect(headerTrackMode(widths, 390 - 12 - 8, HEADER_METRICS, true)).toBe('names');
  });

  it('German shrinks its names to fit, never below 12pt', () => {
    const you = headerTrackFit([44, 111, 165], fullSpace, HEADER_METRICS, true);
    expect(you.mode).toBe('names');
    expect(you.scale).toBeLessThan(1);
    expect(you.scale).toBeGreaterThanOrEqual(HEADER_MIN_NAME_SCALE);
    // Library's four: too wide even at 12pt on a 375pt phone, fits shrunk on a 402pt one.
    expect(headerTrackFit([100, 114, 60, 69], fullSpace, HEADER_METRICS, true)).toEqual({
      mode: 'scroll',
      scale: HEADER_MIN_NAME_SCALE,
    });
    expect(headerTrackMode([100, 114, 60, 69], 402 - 12 - 8, HEADER_METRICS, true)).toBe('names');
  });

  it('Library in Portuguese scrolls its names at 12pt, never blank options', () => {
    const fit = headerTrackFit([52, 170, 75, 130], 393 - 12 - 8, HEADER_METRICS, true);
    expect(fit.mode).toBe('scroll');
    // Every option keeps its name and none shows an icon.
    expect(headerOptionParts(false, fit.mode)).toEqual({ label: true, icon: false });
  });

  it('a name that fits keeps its full size', () => {
    expect(headerTrackFit([50, 98, 60, 43], fullSpace, HEADER_METRICS, true).scale).toBe(1);
  });
});
