import { isAtomicNumericAnswerQuestion, isCaseBudgetQuestion, isReplaceableBudgetQuestion } from '../sdd_numeric_answer_policy';
import { resolveStaticSddPreparationCatalog } from '../sdd_preparation_message_catalog';

it('1253 C216: both localized budget questions request ungrouped digits and remain atomic', () => {
  for (const locale of ['en-US', 'es-ES'] as const) {
    const text = resolveStaticSddPreparationCatalog(locale).message('sddPreparation.caseMinimumQuestion');
    expect(text).toContain('1–8191');
    expect(text).toContain(locale === 'es-ES' ? 'sin separadores' : 'without grouping separators');
    expect(isAtomicNumericAnswerQuestion(text)).toBe(true);
  }
});

it('keeps numeric-only replies scoped to one explicit decision', () => {
  expect(isReplaceableBudgetQuestion('How many cases do we need?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('How many cases do we need?')).toBe(true);
  expect(isReplaceableBudgetQuestion('How many cases do we need and which cases?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What should the HTTP status code be?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What must the HTTP status code be?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What port number should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What port should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('Which TCP port should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('Which UDP port should the service use?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code as well as the port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What happens at the port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code? What is the port number?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code, port number?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What should the HTTP status code and port be?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code, port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What port number, retry count?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('How many cases are needed? How many tests are needed?')).toBe(false);
  expect(isReplaceableBudgetQuestion('How many cases are needed? How many tests are needed?')).toBe(false);
});

it('1253 C181: accepts a subject-qualified atomic HTTP status question only', () => {
  expect(isAtomicNumericAnswerQuestion('What should the API return as its HTTP status?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What should the API return as its HTTP status and error payload?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('Which endpoint returns HTTP status code 404?')).toBe(false);
});

it('keeps a case-selection question open even when it mentions an HTTP status code', () => {
  expect(isAtomicNumericAnswerQuestion('Which cases use HTTP status code 503?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('Which endpoint returns HTTP status code 404?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('Which service uses port number 8080?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for invalid cases?')).toBe(true);
});

it('requires prose when a status-code question asks for its meaning', () => {
  expect(isAtomicNumericAnswerQuestion("What is the HTTP status code's meaning?")).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What does HTTP status code 404 mean?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the purpose of the HTTP status code?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el propósito del código de estado HTTP?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code used for?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return?')).toBe(true);
});

it('does not use one number for slash-separated response classes', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should success/error responses return?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP/2 status code?')).toBe(true);
});

it('1253 C266: numeric response classes separated by a slash need distinct decisions', () => {
  for (const classes of ['2xx/4xx', '200/404', '2xx/404']) {
    expect(isAtomicNumericAnswerQuestion(`What HTTP status code should ${classes} responses return?`)).toBe(false);
  }
  expect(isAtomicNumericAnswerQuestion('What is the HTTP/2 status code?')).toBe(true);
});

it('1253 C267: a directive after a comma cannot be answered with one number', () => {
  for (const suffix of [', provide the recovery action?', ', also provide the recovery action?',
    ', including the recovery action?', ', with the recovery action?']) {
    expect(isAtomicNumericAnswerQuestion(`What HTTP status code should the API return${suffix}`)).toBe(false);
  }
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code, at minimum?')).toBe(true);
});

it('1253 C268: a status code and its response body need separate answers', () => {
  for (const suffix of ['including the response body', 'with the response body']) {
    expect(isAtomicNumericAnswerQuestion(`What HTTP status code should the API return ${suffix}?`))
      .toBe(false);
  }
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return?'))
    .toBe(true);
});

it('1253 C269: choosing among these cases is not a numeric minimum decision', () => {
  for (const question of [
    'Which of these cases should we add for the minimum?',
    'Which of those distinct cases should we add for the minimum?',
    '¿Cuáles de estos casos son el mínimo?',
  ]) expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isReplaceableBudgetQuestion('How many distinct new cases should we add for the minimum?'))
    .toBe(true);
});

it('1253 C252: comma-separated response classes need separate decisions', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should success, failure responses return?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should 2xx, 4xx responses return?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should 200, 404 responses return?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should 2xx and 4xx responses return?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for invalid requests?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code, at minimum?'))
    .toBe(true);
});

it('1253 C284: a conditional shared value does not answer every response category', () => {
  expect(isAtomicNumericAnswerQuestion(
    'What is the HTTP status code for each response category unless the same status code is chosen?',
  )).toBe(false);
  expect(isAtomicNumericAnswerQuestion(
    'What is the HTTP status code for each response category with one shared value?',
  )).toBe(true);
});

it('requires an actual question before treating case-budget prose as replaceable', () => {
  expect(isReplaceableBudgetQuestion('The minimum number of cases should be 12.')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('The minimum number of cases should be 12.')).toBe(false);
  expect(isReplaceableBudgetQuestion('What minimum number of cases should this change include?')).toBe(true);
});

it('accepts a single historical case count without admitting a mixed or current budget decision', () => {
  expect(isAtomicNumericAnswerQuestion('What was the minimum number of cases in the previous run?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('How many cases were in the prior run?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What previous cases are relevant?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What was the previous case count and the current minimum?')).toBe(false);
});

it('1253 C225: historical context cannot make a causal question numeric', () => {
  expect(isAtomicNumericAnswerQuestion('What caused the previous number of cases?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('Why did the prior case count change?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What was the previous case count?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('How many cases were in the prior run?')).toBe(true);
});

it('retains a separate test-budget decision in a case-minimum question', () => {
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases and the test budget?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the minimum number of cases and the test budget?')).toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of distinct new cases?')).toBe(true);
  expect(isReplaceableBudgetQuestion('Which scenarios should the minimum cases include?')).toBe(false);
  expect(isReplaceableBudgetQuestion('¿Cuáles escenarios debe incluir el mínimo de casos?')).toBe(false);
});

it('1253 C193: a case-selection question cannot be replaced by a numeric budget answer', () => {
  expect(isReplaceableBudgetQuestion('Which cases does the minimum apply to?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('Which cases does the minimum apply to?')).toBe(false);
  expect(isReplaceableBudgetQuestion('Which of the test cases does the minimum apply to?')).toBe(false);
  expect(isReplaceableBudgetQuestion('What cases should the minimum include?')).toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases?')).toBe(true);
});

it('1253 C196: different cases can name one atomic count decision', () => {
  expect(isReplaceableBudgetQuestion('What minimum number of different cases should this change include?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What minimum number of different cases should this change include?'))
    .toBe(true);
  expect(isReplaceableBudgetQuestion('Which different cases does the minimum apply to?'))
    .toBe(false);
});

it('1253 C198: a scenario budget is a separate decision from the case minimum', () => {
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases and the scenario budget?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the minimum number of cases and the scenario budget?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('¿Cuál es el mínimo de casos y el presupuesto de escenarios?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases and scenarios?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the minimum number of cases and scenarios?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('¿Cuál es el mínimo de casos y escenarios?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of scenarios and cases?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases and controls?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases, scenarios?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases?'))
    .toBe(true);
});

it('1253 C201: an alternative test or scenario budget prevents a numeric-only answer', () => {
  for (const text of [
    'What is the minimum number of cases or the test budget?',
    'What is the minimum number of cases or the scenario budget?',
    '¿Cuál es el mínimo de casos o el presupuesto de pruebas?',
  ]) {
    expect(isReplaceableBudgetQuestion(text)).toBe(false);
    expect(isAtomicNumericAnswerQuestion(text)).toBe(false);
  }
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases?')).toBe(true);
});

it('1253 C187: an at-least-prefixed atomic question accepts one numeric floor', () => {
  expect(isReplaceableBudgetQuestion('At least how many distinct new cases should the issue include?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('At least how many distinct new cases should the issue include?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('At least how many cases and which cases should the issue include?'))
    .toBe(false);
});

it('accepts an atomic timeout question when the unit precedes timeout in English or Spanish', () => {
  expect(isAtomicNumericAnswerQuestion('How many seconds should the timeout be?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('¿Cuántos segundos debe durar el tiempo de espera?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('How many seconds should the timeout be, and which port?')).toBe(false);
});

it('1253 C192: a contextual request timeout with one unit accepts a numeric answer', () => {
  expect(isCaseBudgetQuestion('What is the minimum timeout duration for these cases?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the minimum timeout duration for these cases?'))
    .toBe(true);
  expect(isCaseBudgetQuestion('What is the minimum number of cases for timeout recovery?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What should the API request timeout be in milliseconds?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What should the API request timeout be in milliseconds, and which port?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What should the API request timeout be in milliseconds for mobile versus desktop?'))
    .toBe(false);
});

it('rejects a slash-separated status and port question without rejecting an HTTP version', () => {
  expect(isAtomicNumericAnswerQuestion('What is the HTTP status code / port?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the port/status code?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the HTTP/2 status code?')).toBe(true);
});

it('rejects versus alternatives as two numeric decisions', () => {
  expect(isAtomicNumericAnswerQuestion('What timeout duration should be used for mobile versus desktop clients?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What timeout duration should be used for mobile vs desktop clients?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What timeout duration should be used?')).toBe(true);
});

it('accepts one retry count phrased as how many times while rejecting a mixed decision', () => {
  expect(isAtomicNumericAnswerQuestion('How many times should the API retry?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('How many times should the API retry, and which HTTP status code?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What is the port number; where should it run?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('What port number should we use and when should it open?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el número de puerto y dónde debe ejecutarse?')).toBe(false);
});

it('keeps auxiliary-led and bare-how second decisions open', () => {
  expect(isReplaceableBudgetQuestion('What is the minimum number of cases and should tests include cases?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What port number should we use, how should it be configured?'))
    .toBe(false);
  expect(isReplaceableBudgetQuestion('What minimum number of cases should this change include?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What port number should we use?')).toBe(true);
});

it('treats a subordinate condition as part of one status-code decision', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return when a request is invalid?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, and when should it retry?'))
    .toBe(false);
});

it('keeps an additional response payload decision open', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, including the exact error payload?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, including response headers?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for an invalid payload?'))
    .toBe(true);
});

it('1253 C209: a status question with a corresponding response body is not numeric-only', () => {
  expect(isAtomicNumericAnswerQuestion('What should the API return as its HTTP status code with a corresponding response body?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return with a response body?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return without a response body?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for a request with an invalid body?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for a request without a body?'))
    .toBe(true);
});

it('1253 C218: a status question accompanied by a response body remains mixed', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, accompanied by a response body describing the error?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return alongside an error payload?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return when the request body is invalid?'))
    .toBe(true);
});

it('1253 C220: a status question that also specifies response format remains mixed', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return while also specifying the response format?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return when the request format is invalid?'))
    .toBe(true);
});

it('1253 C221: a trailing or inline extra instruction cannot be closed by a number', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return? Also specify the response format.'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, also specify the response format?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return when the request format is invalid?'))
    .toBe(true);
});

it('1253 C230: a response Content-Type decision stays open beside its status code', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return with a Content-Type header?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return, including the response Content-Type?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return when the request Content-Type is invalid?'))
    .toBe(true);
});

it('1253 C240: a JSON response body remains a separate decision beside its status', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return with the JSON error body?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for an invalid JSON body?'))
    .toBe(true);
});

it('1253 C243: a case minimum and a separate test count cannot share one numeric-only answer', () => {
  const question = 'What is the minimum number of cases and the number of tests?';
  expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isAtomicNumericAnswerQuestion(question)).toBe(false);
});

it.each([
  'What is the minimum number of cases and distinct tests?',
  'How many independent cases and tests should we add?',
  '¿Cuál es el número mínimo de casos y pruebas distintas?',
])('1253 C263: one number cannot answer separate case and test counts: %s', question => {
  expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isAtomicNumericAnswerQuestion(question)).toBe(false);
});

it('1253 C263: test cases is one case quantity, not two separate counts', () => {
  expect(isReplaceableBudgetQuestion('What is the minimum number of test cases?')).toBe(true);
});

it.each([
  'What is the minimum number of independent cases and the number of unique tests?',
  '¿Cuál es el número mínimo de casos independientes y el número de pruebas distintas?',
])('1253 C260: independent case and test counts remain separate: %s', question => {
  expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isAtomicNumericAnswerQuestion(question)).toBe(false);
});

it('1253 C224: one number cannot answer a status mapping for each category', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for each error type?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return per error type?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el puerto para cada servicio?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for each error type using one shared value?'))
    .toBe(true);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for an invalid error type?'))
    .toBe(true);
});

it('1253 C297: comma-separated numeric response classes need separate answers', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for 2xx, 4xx?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for 200, 404?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the API return for a 4xx response?'))
    .toBe(true);
});

it('accepts a single Spanish port question', () => {
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el puerto?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el número de puerto?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el puerto y qué error devuelve?')).toBe(false);
});

it('reuses an atomic independent or unique case-budget question', () => {
  expect(isReplaceableBudgetQuestion('What is the minimum number of independent cases?')).toBe(true);
  expect(isAtomicNumericAnswerQuestion('What is the minimum number of independent cases?')).toBe(true);
  expect(isReplaceableBudgetQuestion('What is the minimum number of unique cases?')).toBe(true);
  expect(isReplaceableBudgetQuestion('What is the minimum number of independent cases and which scenarios?'))
    .toBe(false);
});

it('1253 C277: a minimum HTTP status for a test case is a status decision, not a case budget', () => {
  const question = 'What is the minimum HTTP status code for the test case with input size 0?';
  expect(isCaseBudgetQuestion(question)).toBe(false);
  expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isAtomicNumericAnswerQuestion(question)).toBe(true);
  expect(isCaseBudgetQuestion('¿Cuál es el número de puerto mínimo para este caso?')).toBe(false);
  expect(isAtomicNumericAnswerQuestion('¿Cuál es el número de puerto mínimo para este caso?')).toBe(true);
  expect(isCaseBudgetQuestion('What is the minimum number of test cases?')).toBe(true);
});

it('1253 review: a minimum port for a test case is a port decision', () => {
  const question = 'What is the minimum port number for this test case?';
  expect(isCaseBudgetQuestion(question)).toBe(false);
  expect(isReplaceableBudgetQuestion(question)).toBe(false);
  expect(isAtomicNumericAnswerQuestion(question)).toBe(true);
  expect(isCaseBudgetQuestion('What is the minimum number of test cases?')).toBe(true);
});

it('1253 C279: a conditional status mapping cannot be answered by one bare number', () => {
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the endpoint return depending on whether credentials are valid?'))
    .toBe(false);
  expect(isAtomicNumericAnswerQuestion('What HTTP status code should the endpoint return if credentials are invalid?'))
    .toBe(true);
});
