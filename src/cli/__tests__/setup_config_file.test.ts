import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSetupConfigurationOverrides } from '../setup_config_file';

describe('setup configuration file loader', () => {
    let directory: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'copilot-setup-config-'));
    });

    afterEach(() => {
        rmSync(directory, { recursive: true, force: true });
    });

    it('loads a typed YAML override object', () => {
        const file = join(directory, 'setup.yml');
        writeFileSync(file, [
            'features:',
            '  release: false',
            '  credentialHealth: true',
            'agents:',
            '  reviewer:',
            '    provider: opencode',
            '    modelProvider: anthropic',
            '    model: claude-3-7-sonnet',
            'repository:',
            '  mainBranch: feature/token-refresh',
            '  desiredReviewersCount: 2',
            'ai:',
            '  actionDebug: true',
            '  bugbotVerificationMode: shadow',
            '  bugbotVerifierProvider: opencode',
            '  bugbotVerifierModelProvider: anthropic',
            '  bugbotVerifierModel: claude-3-7-sonnet',
            '  bugbotFailOnUnresolved: true',
        ].join('\n'));

        expect(loadSetupConfigurationOverrides(file)).toEqual({
            features: { release: false, credentialHealth: true },
            agents: {
                reviewer: {
                    provider: 'opencode',
                    modelProvider: 'anthropic',
                    model: 'claude-3-7-sonnet',
                },
            },
            repository: { mainBranch: 'feature/token-refresh', desiredReviewersCount: 2 },
            ai: { actionDebug: true, bugbotVerificationMode: 'shadow', bugbotVerifierProvider: 'opencode',
                bugbotVerifierModelProvider: 'anthropic', bugbotVerifierModel: 'claude-3-7-sonnet',
                bugbotFailOnUnresolved: true },
        });
    });

    it('accepts non-secret credential management switches in the override file', () => {
        const file = join(directory, 'setup.yml');
        writeFileSync(file, 'manageRepositorySecrets: true\nfeatures:\n  credentialHealth: true\n');

        expect(loadSetupConfigurationOverrides(file)).toEqual({
            manageRepositorySecrets: true,
            features: { credentialHealth: true },
        });
    });

    it('accepts JSON because JSON is a YAML-compatible document', () => {
        const file = join(directory, 'setup.json');
        writeFileSync(file, JSON.stringify({ manageRepositoryVariables: false }));

        expect(loadSetupConfigurationOverrides(file)).toEqual({ manageRepositoryVariables: false });
    });

    it('rejects a manual initial-tag option because workflow selection owns that decision', () => {
        const file = join(directory, 'tag.json');
        writeFileSync(file, JSON.stringify({ createInitialTag: false }));
        expect(() => loadSetupConfigurationOverrides(file)).toThrow('Unknown setup configuration field(s): createInitialTag');
    });

    it('accepts independent organization storage policies without credential values', () => {
        const file = join(directory, 'scoped-setup.yml');
        writeFileSync(file, [
            'storage:',
            '  secrets:',
            '    defaultScope: organization',
            '    organizationVisibility: selected',
            '    preserveExisting: true',
            '  variables:',
            '    defaultScope: repository',
            '    overrides:',
            '      OPENAI_API_KEY: organization',
        ].join('\n'));

        expect(loadSetupConfigurationOverrides(file)).toEqual({
            storage: {
                secrets: { defaultScope: 'organization', organizationVisibility: 'selected', preserveExisting: true },
                variables: { defaultScope: 'repository', overrides: { OPENAI_API_KEY: 'organization' } },
            },
        });
    });

    it('loads structured merge-queue attestations without string coercion', () => {
        const file = join(directory, 'merge-queue.yml');
        writeFileSync(file, [
            'repository:',
            '  reconciliationPullRequestMode: merge-queue',
            '  mergeQueueCheckAttestations:',
            '    - context: Vendor security gate',
            '      integrationId: 424242',
            '      targets: [production, development]',
        ].join('\n'));

        expect(loadSetupConfigurationOverrides(file)).toEqual({
            repository: {
                reconciliationPullRequestMode: 'merge-queue',
                mergeQueueCheckAttestations: [{
                    context: 'Vendor security gate',
                    integrationId: 424242,
                    targets: ['production', 'development'],
                }],
            },
        });
    });

    it.each([
        ['a secret-like value', '{"actionInputs":{"token":"secret"}}', /must not contain secrets/],
        ['an unknown field', '{"reposotory":{"mainBranch":"main"}}', /Unknown setup configuration field/],
        ['a wrong nested type', '{"repository":{"desiredReviewersCount":"2"}}', /repository\.desiredReviewersCount must be a non-negative integer/],
        ['an unknown feature', '{"features":{"pulls":true}}', /Unknown features field/],
        ['an invalid merge-queue attestation', '{"repository":{"mergeQueueCheckAttestations":[{"context":"CI","integrationId":1,"targets":["all"]}]}}', /targets must contain/],
    ])('rejects %s', (_name, content, error) => {
        const file = join(directory, 'invalid.yml');
        writeFileSync(file, content);

        expect(() => loadSetupConfigurationOverrides(file)).toThrow(error);
    });
    it('loads explicit product mappings from reviewed YAML',()=>{
      const file=join(directory,'mapping.yml');writeFileSync(file,'issueWorkflows:\n  enabled: [bugfix]\n  fieldMappings:\n    bugfix:\n      copilot Version: VaultStadio Version\n');
      expect(loadSetupConfigurationOverrides(file).issueWorkflows?.fieldMappings).toEqual({bugfix:{'copilot Version':'VaultStadio Version'}});
    });
    it('rejects duplicate JSON mapping keys without accepting the last target',()=>{
      const file=join(directory,'mapping.json');writeFileSync(file,'{"issueWorkflows":{"enabled":["bugfix"],"fieldMappings":{"bugfix":{"copilot Version":"One","copilot Version":"Two"}}}}');
      expect(()=>loadSetupConfigurationOverrides(file)).toThrow();
    });
    it('rejects mapping fields for workflows outside the reviewed selection',()=>{
      const file=join(directory,'mapping.json');writeFileSync(file,JSON.stringify({issueWorkflows:{enabled:['help'],fieldMappings:{bugfix:{'copilot Version':'Version'}}}}));
      expect(()=>loadSetupConfigurationOverrides(file)).toThrow('enabled');
    });
    it('rejects mapping targets that collide with canonical required fields',()=>{
      const file=join(directory,'mapping.json');writeFileSync(file,JSON.stringify({issueWorkflows:{enabled:['bugfix'],fieldMappings:{bugfix:{'copilot Version':'Description'}}}}));
      expect(()=>loadSetupConfigurationOverrides(file)).toThrow('share a heading');
    });

    it('rejects timestamp-shaped YAML scalars instead of silently discarding their mapping intent',()=>{const file=join(directory,'date.yml');writeFileSync(file,'issueWorkflows:\n  enabled: [bugfix]\n  fieldMappings: 2026-10-27\n');expect(()=>loadSetupConfigurationOverrides(file)).toThrow('object');});

});
