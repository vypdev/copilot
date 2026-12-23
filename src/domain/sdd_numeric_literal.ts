/** Bare answers lack locale context; explicit prose may use grouped integers. */
export function canonicalSddNumericLiteral(input: string, allowGrouping = false): string | undefined {
  const text = input.trim();
  // A final full stop may end an answer sentence; a comma cannot.
  const literal = text.endsWith('.') ? text.slice(0, -1) : text;
  if (/^(?:0|[1-9]\d*)$/u.test(literal)
    || allowGrouping && /^[1-9]\d{0,2}(?:[.,_]\d{3})+$/u.test(literal)) return literal.replace(/[.,_]/gu, '');
  return undefined;
}
