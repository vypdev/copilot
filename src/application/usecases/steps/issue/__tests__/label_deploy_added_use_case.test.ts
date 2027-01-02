import { DeployAddedUseCase } from '../label_deploy_added_use_case';
import { ApplicationError } from '../../../../errors/application_error';
import { Result } from '../../../../../data/model/result';

jest.mock('../../../../../utils/logger', () => ({
  logInfo: jest.fn(),
  logDebugInfo: jest.fn(),
  logError: jest.fn(),
}));

const mockMoveIssueToColumn = jest.fn();
const mockMoveIssueInvoke = jest.fn();
const mockExecuteWorkflow = jest.fn();

function baseParam(overrides: Record<string, unknown> = {}) {
  return {
    issue: {
      labeled: true,
      labelAdded: 'deploy',
      number: 42,
      title: 'Add feature',
      body: '## Changelog\n- Item',
    },
    deployLabel: 'deploy',
    release: { active: true, branch: 'release/1.0', version: '1.0.0' },
    hotfix: { active: false },
    workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
    repositoryWebUrl: 'https://github.com/o/r',
    moveToInProgress: { issueNumber: 42, columnName: 'In Progress', projects: [] },
    ...overrides,
  } as unknown as Parameters<DeployAddedUseCase['invoke']>[0];
}

describe('DeployAddedUseCase (label_deploy_added)', () => {
  let useCase: DeployAddedUseCase;

  beforeEach(() => {
    mockMoveIssueInvoke.mockReset();
    mockExecuteWorkflow.mockReset();
    useCase = new DeployAddedUseCase(
      { executeWorkflow: mockExecuteWorkflow },
      { taskId: 'MoveIssueToInProgressUseCase', invoke: mockMoveIssueInvoke },
    );
    mockMoveIssueInvoke.mockResolvedValue([]);
    mockMoveIssueToColumn.mockResolvedValue(true);
    mockExecuteWorkflow.mockResolvedValue(undefined);
  });

  it('returns executed false when labeled is false or labelAdded is not deploy', async () => {
    const param = baseParam({ issue: { labeled: false, labelAdded: '', title: '', body: '' } });
    const results = await useCase.invoke(param);
    expect(results.some((r) => r.executed === false)).toBe(true);
    expect(mockExecuteWorkflow).not.toHaveBeenCalled();
  });

  it('executes release workflow when release active and branch set', async () => {
    const param = baseParam();
    const results = await useCase.invoke(param);
    expect(mockExecuteWorkflow).toHaveBeenCalledWith(
      'release/1.0',
      'release.yml',
      expect.any(Object),
    );
    expect(results.some((r) => r.success && r.steps?.some((s) => s.includes('release')))).toBe(true);
    expect(results.some((r) => r.steps?.some((s) => s.includes('Requested release workflow')))).toBe(true);
  });

  it('executes hotfix workflow when hotfix active and branch set', async () => {
    mockExecuteWorkflow.mockClear();
    const param = baseParam({
      release: { active: false },
      hotfix: { active: true, branch: 'hotfix/1.0.1', version: '1.0.1' },
      workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
      issue: { ...baseParam().issue, number: 42, body: '## Hotfix Solution\n- Fix' },
    });
    const results = await useCase.invoke(param);
    expect(mockExecuteWorkflow).toHaveBeenLastCalledWith(
      'hotfix/1.0.1',
      'hotfix.yml',
      expect.objectContaining({ version: '1.0.1', issue: '42' }),
    );
    expect(results.some((r) => r.steps?.some((s) => s.includes('hotfix')))).toBe(true);
    expect(results.some((r) => r.steps?.some((s) => s.includes('Inspect the workflow run')))).toBe(true);
  });

  it('returns failure when executeWorkflow throws', async () => {
    mockExecuteWorkflow.mockRejectedValue({ status: 422, response: { data: { message: 'PRIVATE_PROVIDER_MESSAGE' } } });
    const param = baseParam();
    const results = await useCase.invoke(param);
    expect(results.some((r) => r.success === false)).toBe(true);
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({
      id: 'DeployAddedUseCase', success: false,
      steps: [expect.stringContaining('Inspect the workflow run list before retrying')],
      errors: [expect.objectContaining({ code: 'provider.contract-invalid', message: 'Deployment workflow dispatch failed (HTTP 422).' })],
    })]));
    expect(JSON.stringify(results)).not.toContain('PRIVATE_PROVIDER_MESSAGE');
    expect(mockMoveIssueInvoke).not.toHaveBeenCalled();
  });

  it('moves the issue only after a confirmed dispatch', async () => {
    const calls: string[] = [];
    mockExecuteWorkflow.mockImplementation(async () => { calls.push('dispatch'); });
    mockMoveIssueInvoke.mockImplementation(async () => { calls.push('board'); return []; });
    const results = await useCase.invoke(baseParam());
    expect(calls).toEqual(['dispatch', 'board']);
    expect(results.find(result => result.id === 'DeployAddedUseCase')?.success).toBe(true);
  });

  it('keeps a board failure separate from a confirmed dispatch', async () => {
    mockMoveIssueInvoke.mockRejectedValue({ status: 400, response: { data: { message: 'PRIVATE_BOARD_RESPONSE' } } });
    const results = await useCase.invoke(baseParam());
    expect(results.map(result => [result.id, result.success])).toEqual([
      ['DeployAddedUseCase', true], ['MoveIssueToInProgressUseCase', false],
    ]);
    expect(results[1].errors[0].code).toBe('workflow.failed');
    expect(results[1].errors[0].retainedState).toContain('completed external effects');
    expect(JSON.stringify(results)).not.toContain('PRIVATE_BOARD_RESPONSE');
  });

  it('retains a classified board failure alongside the successful dispatch', async () => {
    const boardFailure = new ApplicationError('authorization.denied', 'Board access denied.');
    mockMoveIssueInvoke.mockResolvedValue([new Result({
      id: 'MoveIssueToInProgressUseCase', success: false, executed: true, errors: [boardFailure],
    })]);
    const results = await useCase.invoke(baseParam());
    expect(results[0]).toEqual(expect.objectContaining({ id: 'DeployAddedUseCase', success: true }));
    expect(results[1].errors[0]).toBe(boardFailure);
  });

  it('keeps an ambiguous dispatch unconfirmed and directs run inspection', async () => {
    mockExecuteWorkflow.mockRejectedValue(new Error('PRIVATE_PROVIDER_MESSAGE'));
    const results = await useCase.invoke(baseParam());
    const failure = results.find(result => result.id === 'DeployAddedUseCase');
    expect(failure?.success).toBe(false);
    expect(failure?.errors[0].code).toBe('unexpected');
    expect(failure?.steps?.join(' ')).toContain('Inspect the workflow run list before retrying');
    expect(JSON.stringify(failure)).not.toContain('PRIVATE_PROVIDER_MESSAGE');
  });

  it('does not advertise a retry when a transient response may hide an accepted dispatch', async () => {
    mockExecuteWorkflow.mockRejectedValue({ code: 'ECONNRESET' });

    const results = await useCase.invoke(baseParam());

    const failure = results.find(result => result.id === 'DeployAddedUseCase');
    expect(failure?.success).toBe(false);
    expect(failure?.errors[0]).toMatchObject({ code: 'provider.unavailable', retryable: false });
    expect(failure?.steps?.join(' ')).toContain('Inspect the workflow run list before retrying');
    expect(mockMoveIssueInvoke).not.toHaveBeenCalled();
  });
});
