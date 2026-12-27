const { jestNodeArgs, signalExitCode } = require('../../../scripts/run-jest.cjs');

describe('Jest Node launcher', () => {
  const entrypoint = '/jest/bin/jest.js';
  const argumentsList = ['--coverage', '--runInBand'];

  it('disables Sparkplug only for macOS arm64', () => {
    expect(jestNodeArgs('darwin', 'arm64', entrypoint, argumentsList)).toEqual([
      '--no-sparkplug', entrypoint, ...argumentsList,
    ]);
  });

  it.each([['linux', 'arm64'], ['darwin', 'x64'], ['win32', 'x64']])(
    'preserves the default Node runtime on %s/%s', (platform, arch) => {
      expect(jestNodeArgs(platform, arch, entrypoint, argumentsList)).toEqual([
        entrypoint, ...argumentsList,
      ]);
    },
  );

  it('distinguishes an interrupted worker from an ordinary test failure', () => {
    expect(signalExitCode('SIGINT')).toBe(130);
    expect(signalExitCode('SIGTERM')).toBe(143);
    expect(signalExitCode('SIGKILL')).toBe(137);
  });
});
