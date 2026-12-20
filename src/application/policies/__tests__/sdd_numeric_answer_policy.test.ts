import { isAtomicNumericAnswerQuestion, isReplaceableBudgetQuestion } from '../sdd_numeric_answer_policy';

it('keeps numeric-only replies scoped to one explicit decision', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What port number should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What port should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code as well as the port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What happens at the port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code? What is the port number?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code, port number?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('How many cases are needed? How many tests are needed?')).toBe(false);
  expect(isReplaceableBudgetQuestion('How many cases are needed? How many tests are needed?')).toBe(false);
});
