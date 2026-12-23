/** Shared grammar for a bare numeric SDD answer and a binding case floor. */
export function canonicalSddNumericLiteral(input: string): string | undefined {
  const text = input.trim();
  // A final full stop may end an answer sentence; a comma cannot.
  const literal = text.endsWith('.') ? text.slice(0, -1) : text;
  if (/^(?:0|[1-9]\d*)$/u.test(literal)
    || /^[1-9]\d{0,2}(?:[.,_]\d{3})+$/u.test(literal)) return literal.replace(/[.,_]/gu, '');
  return undefined;
}
