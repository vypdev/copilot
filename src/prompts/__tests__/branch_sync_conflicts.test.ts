import { getBranchSyncConflictsPrompt } from '../branch_sync_conflicts';

const params = {
  owner: 'org', repo: 'repo', parentBranch: 'develop', workingBranch: 'feature/42',
  conflictPaths: '- build/cli/index.js',
};

describe('canonical bundle conflict instructions', () => {
  it('defers bundle regeneration only when the Action will run the configured build', () => {
    const prompt = getBranchSyncConflictsPrompt(params, true);
    expect(prompt).toContain("leave those files for the trusted Action's configured offline build");
    expect(prompt).toContain('The Action validates your non-generated resolution, rebuilds admitted canonical bundles');
    expect(prompt).not.toContain('regenerate them with the existing offline repository build before returning');
    expect(prompt).not.toContain('{{');
  });

  it('retains the original fixer build and original-path boundary when no build is configured', () => {
    const prompt = getBranchSyncConflictsPrompt(params, false);
    expect(prompt).toContain('regenerate them with the existing offline repository build before returning');
    expect(prompt).toContain('preserve the original conflict-path boundary');
    expect(prompt).toContain('The trusted Action stages your completed resolution before its verification commands');
    expect(prompt).not.toContain("leave those files for the trusted Action's configured offline build");
    expect(prompt).not.toContain('{{');
  });
});
