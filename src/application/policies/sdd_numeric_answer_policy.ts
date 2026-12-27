import { resolveStaticSddPreparationCatalog } from './sdd_preparation_message_catalog';

function hasMultipleQuestionClauses(text: string): boolean {
  if ((text.match(/\?/gu) ?? []).length > 1 || (text.match(/¿/gu) ?? []).length > 1) return true;
  if (/\?\s*\S/u.test(text)) return true;
  const normalized = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (normalized.includes(';')) return true;
  if (/,\s+(?:(?:also|please)\s+)*(?:provide|include|including|with|describe|explain|specify|select|choose|decide|list|show|give|indicate|proporciona|proporcione|proporcionar|incluye|incluya|incluyendo|con|describa|explica|explique|especifica|especifique|indica|indique)\b/u.test(normalized)) return true;
  if (/(?:,|\b(?:and|or|y|o)\b)\s+¿?\s*(?:(?:the|we|you|they|it|tests?|cases?|pruebas?|casos?)\s+){0,2}(?:when|how|como|should|must|can|could|would|will|do|does|did|is|are|debe(?:n)?|puede(?:n)?)\b/u.test(normalized)) return true;
  // "When a request is invalid" is a condition; "when should it retry" is another decision.
  return (normalized.match(/\b(?:what|which|where|when(?=\s+(?:should|must|can|could|would|will|do|does|did|is|are)\b)|why|who|how many|how much|how long|how often|cuantos|cuantas|cual|cuales|que|donde|cuando|por que|quien)\b/gu) ?? []).length > 1;
}

export function isCaseBudgetQuestion(text?: string): boolean {
  if (!text || !/\b(?:cases?|casos?|tests?|pruebas?|controls?|controles?|scenarios?|escenarios?)\b/iu.test(text)) return false;
  // A test case can be context for a different numeric field. The question's
  // requested field, rather than a nearby "minimum" or "case", owns the answer.
  if (/^\s*¿?\s*(?:(?:what|which)\s+(?:(?:is|should|must)\s+)?(?:(?:the|a)\s+)?(?:minimum\s+)?(?:HTTP\s+)?status(?:\s+code)?\b|cu[aá]l\s+(?:es\s+)?(?:el\s+)?(?:c[oó]digo\s+de\s+)?estado\s+HTTP\b)/iu.test(text)) return false;
  if (/^\s*¿?\s*(?:(?:what|which)\s+(?:(?:is|should|must)\s+)?(?:(?:the|a)\s+)?(?:minimum\s+)?(?:(?:TCP|UDP)\s+)?port(?:\s+number)?\b|cu[aá]l\s+(?:es\s+)?(?:el\s+)?(?:n[uú]mero\s+de\s+)?puerto\b)/iu.test(text)) return false;
  if (/^\s*¿?\s*(?:what|which)\s+(?:(?:is|should|must)\s+)?(?:(?:the|a)\s+)?(?:minimum\s+)?timeout(?:\s+(?:duration|value))?\b/iu.test(text)) return false;
  if (/\b(?:previously|previous|earlier|prior|historical|old|last run|anterior(?:es)?|hist[oó]ric[oa]s?)\b/iu.test(text)) return false;
  if (/\b(?:minimum|m[ií]nimo|budget|presupuesto)\b/iu.test(text)) return true;
  return /\b(?:how many|number of|cu[aá]ntos|n[uú]mero de)\b/iu.test(text)
    && /\b(?:must|should|need|needs|needed|require|requires|required|add|debe|deben|requiere|requieren|necesita|necesitan|necesitamos|a[nñ]adir|agregar)\b/iu.test(text);
}

/** Replace only an atomic budget question; an unknown word may name another decision. */
export function isReplaceableBudgetQuestion(text: string): boolean {
  if (!isCaseBudgetQuestion(text) || hasMultipleQuestionClauses(text)) return false;
  if (!/^\s*¿?\s*(?:at\s+least\s+)?(?:what|which|how many|how much|is|are|should|must|do|does|cu[aá]ntos|cu[aá]ntas|cu[aá]l|qu[eé]|debe(?:n)?)\b/iu.test(text)) return false;
  const budgetWords = new Set(`what which how many is are the a an this that these current explicit minimum
    number of distinct independent unique different new or strengthened sdd case cases test tests control controls scenario scenarios issue we should must need needs
    needed require requires required apply applies applicable add added include for to in be do does budget and change cover at least
    cual que cuantos cuantas es son el la los las un una de del este esta estos estas minimo minima numero
    casos caso pruebas prueba controles control escenario escenarios distintos distintas independiente independientes unico unicos unica unicas nuevos nuevas reforzados reforzadas
    requiere requieren necesita necesitan necesitamos debe deben deberia deberian aplicar aplica aplicable agregar anadir presupuesto y`
    .split(/\s+/u));
  // isCaseBudgetQuestion above already found a case word, so this match cannot be empty.
  const normalizedQuestion = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = normalizedQuestion.match(/[\p{L}\p{N}]+/gu)!;
  const counts = words.join(' ');
  const separateCaseAndTestCounts = /\b(?:number|count|numero|cantidad)(?: minimo)? (?:of|de) (?:(?:distinct|independent|unique|different|distintos?|distintas?|independientes?|unicos?|unicas?|diferentes?) )*(?:cases?|casos?)(?: (?:independientes?|distintos?|distintas?|unicos?|unicas?|diferentes?))?\b/u.test(counts)
    && /\b(?:number|count|numero|cantidad)(?: minimo)? (?:of|de) (?:(?:distinct|independent|unique|different|distintos?|distintas?|independientes?|unicos?|unicas?|diferentes?) )*(?:tests?|pruebas?)(?: (?:independientes?|distintos?|distintas?|unicos?|unicas?|diferentes?))?\b/u.test(counts);
  if (separateCaseAndTestCounts) return false;
  // A single count phrase can still ask for two quantities. "Test cases" names
  // one case family; a separate tests/pruebas noun names another decision.
  const withoutTestCaseCompound = counts.replace(/\b(?:test|testing|prueba(?:s)?) (?:cases?|casos?|scenarios?|escenarios?)\b/gu, '');
  if (/\b(?:cases?|casos?|scenarios?|escenarios?|controls?|controles?)\b/u.test(counts)
    && /\b(?:tests?|pruebas?)\b/u.test(withoutTestCaseCompound)) return false;
  const caseAndScenarioOrControl = /\b(?:cases?|casos?)\s*(?:,|\b(?:and|or|y|o)\b)\s*(?:scenarios?|escenarios?|controls?|controles?)\b|\b(?:scenarios?|escenarios?|controls?|controles?)\s*(?:,|\b(?:and|or|y|o)\b)\s*(?:cases?|casos?)\b/u;
  if (caseAndScenarioOrControl.test(normalizedQuestion)) return false;
  if (/\b(?:and|or|y|o)\s+(?:(?:the|el|la)\s+)?(?:(?:test|testing|pruebas?|scenarios?|escenarios?)\s+)?(?:budget|presupuesto)\b/u.test(words.join(' '))) return false;
  const normalizedWords = words.join(' ');
  const asksWhichCases = /^(?:which|what|cual|cuales|que)\s+(?:(?:of\s+(?:(?:the|these|those)\s+)?|de\s+(?:(?:los|las|estos|estas|esos|esas)\s+)?))?(?:(?:new|distinct|different|current|test|testing|nuevos?|distintos?)\s+){0,3}(?:cases?|tests?|controls?|scenarios?|casos?|pruebas?|controles?|escenarios?)\b/u.test(normalizedWords);
  const scenarios = new Set(['scenario', 'scenarios', 'escenario', 'escenarios']);
  const asksWhichScenarios = words.some(word => ['which', 'cual', 'cuales'].includes(word))
    && words.some(word => scenarios.has(word));
  if (asksWhichCases || asksWhichScenarios) return false;
  return words.length > 0 && words.every(word => /^\d+$/u.test(word) || budgetWords.has(word));
}

const canonicalBudgetQuestions = new Set(['en-US', 'es-ES'].map(locale =>
  resolveStaticSddPreparationCatalog(locale).message('sddPreparation.caseMinimumQuestion')));

export function isCanonicalBudgetQuestion(text: string): boolean {
  return canonicalBudgetQuestions.has(text);
}

export function isAtomicBudgetQuestion(text: string): boolean {
  return isCanonicalBudgetQuestion(text) || isReplaceableBudgetQuestion(text);
}

/** Numeric-only replies are accepted for one explicit numeric decision, not a mixed question. */
export function isAtomicNumericAnswerQuestion(text: string): boolean {
  // The trusted localized budget card includes an instruction to use ungrouped digits.
  if (isCanonicalBudgetQuestion(text)) return true;
  if (hasMultipleQuestionClauses(text)) return false;
  if (isReplaceableBudgetQuestion(text)) return true;
  if (isCaseBudgetQuestion(text)) return false;
  if (/^\s*¿?\s*(?:what|which|qu[eé]|cu[aá]l(?:es)?)\s+(?:(?:new|distinct|which|current|nuevos?|distintos?)\s+)*(?:cases?|tests?|controls?|scenarios?|casos?|pruebas?|controles?|escenarios?)\b/iu.test(text)) return false;
  if (/\b(?:meaning|mean|means|signify|signifies|explain|describe|purpose|used\s+for|significado|significa|explicar|describir|prop[oó]sito|para\s+qu[eé])\b/iu.test(text)) return false;
  // Slash-separated response classes need a mapping; HTTP/2 is one protocol version.
  if (/\b[\p{L}]+\s*\/\s*[\p{L}]+\b|\b\d(?:xx|\d{2})\s*\/\s*\d(?:xx|\d{2})\b/iu.test(text)) return false;
  if (/\b\d(?:xx|\d{2})\s*,\s*\d(?:xx|\d{2})\b/iu.test(text)) return false;
  // A list of request/response classes asks for a mapping, even with one question mark.
  if (/\b(?:[\p{L}0-9][\p{L}0-9-]*\s*,\s*)+[\p{L}0-9][\p{L}0-9-]*\s+(?:responses?|requests?|outcomes?|cases?|respuestas?|solicitudes?|resultados?|casos?)\b/iu.test(text)) return false;
  const words = text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/gu, '')
    .replace(/[^a-z0-9]+/gu, ' ').trim();
  // A conditional status mapping asks for more than one outcome, even when it
  // mentions only the status field and has a single question mark.
  if (/\b(?:(?:depending on|based on|according to) whether|dependiendo de si|segun si)\b/u.test(words)) return false;
  const contextualTimeout = /^what (?:should|must) (?:(?:the|an?|this|that) )?(?:[a-z][a-z0-9]* ){1,6}timeout be in (?:milliseconds|seconds|minutes)\b/u.test(words);
  // A number cannot answer a request for the response artifact as well as its status.
  if (/\b(?:including|include|includes|incluyendo|incluir|incluye)\b(?: (?:the|an?|exact|full|complete|corresponding|associated|el|la|los|las|un|una|exacto|completo|completa)){0,4} (?:error |response |request |de error |de respuesta )?(?:payload|body|message|schema|headers?|format|example|cuerpo|mensaje|esquema|cabeceras?|formato|ejemplo)\b/u.test(words)) return false;
  if (/\b(?:with|without) (?:(?:the|an?|its|their) )?(?:(?:json|xml|html|text|plain text) )?(?:(?:response|error) (?:payload|body|message|schema|headers?|format|example)|(?:corresponding|associated|matching|accompanying|exact|full|complete) (?:(?:response|error) )?(?:payload|body|message|schema|headers?|format|example))\b/u.test(words)) return false;
  if (/\b(?:accompanied by|alongside) (?:(?:the|an?|its|their) )?(?:(?:response|error) )?(?:payload|body|message|schema|headers?|format|example)\b/u.test(words)) return false;
  if (/\b(?:with|without|including|include|includes|accompanied by|alongside) (?:(?:the|an?|its|their|corresponding|associated|exact|response|error) )*(?:content type|media type)(?: (?:header|value))?\b/u.test(words)) return false;
  if (/\b(?:and|or|y|o|as well as|along with|together with|plus|in addition to|versus|vs|while also|also (?:specify|describe|provide|include|define|select|choose|decide)|asi como|ademas de)\b/u.test(words)) return false;
  // A conditional shared value has not resolved the per-category mapping.
  if (/\b(?:unless|if|when|except(?: when| if)?|a menos que|salvo si)\b[^?]*\b(?:same|shared|mismo|unico)\b/u.test(words)) return false;
  // A per-category decision needs a mapping unless the question explicitly asks for one shared value.
  if (/\b(?:for (?:each|every)|per|para cada|por cada)\b/u.test(words)
    && !/\b(?:one shared (?:numeric )?value|(?:the )?same (?:http )?(?:status code|port number|numeric value)|un mismo valor|un unico valor)\b/u.test(words)) return false;
  const interrogatives = words.match(/\b(?:what|which|how many|cuantos|cual|que)\b/gu) ?? [];
  if (interrogatives.length !== 1) return false;
  const historicalCaseCount = /\b(?:previous|previously|prior|earlier|historical|old|last run|anterior(?:es)?|historico|historica)\b/u.test(words)
    && !/\b(?:current|actual|vigente)\b/u.test(words)
    && /\b(?:(?:(?:minimum|total)\s+)?(?:number|count)\s+of\s+(?:distinct\s+)?(?:cases|tests|controls)|(?:case|test|control)\s+count|how many\s+(?:distinct\s+)?(?:cases|tests|controls)|(?:numero|cantidad)\s+de\s+(?:casos|pruebas|controles)|cuantos\s+(?:casos|pruebas|controles))\b/u.test(words);
  if (historicalCaseCount) {
    // Historical context alone does not turn a cause or explanation into a count request.
    return /^(?:what (?:was|is|were|are) (?:(?:the|a) )?(?:(?:previous|prior|historical|old|earlier|minimum|total) )*(?:(?:number|count) of (?:distinct )?(?:cases|tests|controls)|(?:case|test|control) count)|(?:how many|cuantos) (?:(?:previous|prior|historical|old|earlier|distinct) )*(?:cases|tests|controls|casos|pruebas|controles)|(?:cual|que) (?:fue|era|es) (?:(?:el|la) )?(?:numero|cantidad) de (?:casos|pruebas|controles))\b/u.test(words);
  }
  // Mentioning a numeric field is insufficient: "Which endpoint returns status 404?"
  // asks for an endpoint, while a number-only reply would discard that decision.
  if (!/^(?:what|which|que|cual)(?: is| es| should| must)?(?: the| el| la)?(?: minimum)?(?: http(?: 2)?| tcp| udp)? (?:status(?: code)?|code(?: of)? status|codigo de estado|port(?: number)?|puerto|numero de puerto|timeout(?: duration| value)?|tiempo de espera|retry count|number of retries|numero de reintentos)\b/u.test(words)
    && !/^(?:how many|cuantos|cuantas) (?:seconds|minutes|milliseconds|times|retries|segundos|minutos|milisegundos|veces|reintentos)\b/u.test(words)
    && !/^what (?:should|must) (?:the|an?|this|that) (?:[a-z][a-z0-9]* ){1,6}(?:return|send|produce) as (?:its|the) http status(?: code)?\b/u.test(words)
    && !contextualTimeout) return false;
  const mentionedFields = [
    /\b(?:status|codigo de estado)\b/u,
    /\b(?:ports?|puertos?)\b/u,
    /\b(?:timeouts?|time out|tiempo de espera)\b/u,
    /\b(?:retry|retries|retried|reintentos?)\b/u,
  ];
  if (mentionedFields.filter(field => field.test(words)).length !== 1) return false;
  const fields = [
    /\b(?:status code|http status(?: code)?|http code|codigo de estado)\b/u,
    /\b(?:port number|numero de puerto|(?:what|which|que|cual) (?:(?:is|es) )?(?:(?:the|el|la) )?(?:(?:tcp|udp) )?(?:port|puerto))\b/u,
    /\b(?:timeout (?:duration|value|(?:be )?in (?:milliseconds|seconds|minutes))|tiempo de espera en (?:milisegundos|segundos|minutos)|(?:milliseconds|seconds|minutes|milisegundos|segundos|minutos)(?:\s+[a-z0-9]+){0,5}\s+(?:timeout|tiempo de espera))\b/u,
    /\b(?:retry count|number of retries|how many retries|how many times(?:\s+[a-z0-9]+){0,5}\s+(?:retry|retries|retried)|cuantos reintentos|numero de reintentos)\b/u,
  ];
  return fields.filter(field => field.test(words)).length === 1;
}
