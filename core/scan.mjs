import { categories } from './rules.mjs';

export const disclaimer = 'Informational screening tool, not legal advice';
export const maxLength = 500_000;

// Keep delimiters and original UTF-16 offsets. Blank lines and semicolons split independent clauses.
const boundaries = /[.!?](?=\s+[A-Z“"\d]|\s*$)|;|\r?\n[\t ]*\r?\n/g;
const negatedPrefix = /\b(?:no|without|prohibits?|rejects?|does not|shall not|will not|may not|must not|not subject to|not required to|(?:does|shall|will|may) not (?:be|include|require|impose|pay|charge|apply|permit|authorize)|(?:no|without) an?)\s*(?:any |the |a |an )?$/i;
const optionalPrefix = /\b(?:optional|non[- ]mandatory|elective)\s*$/i;
const negatedSuffix = /^\s*(?:requirement\s+|clause\s+)?(?:is|are|will be|shall be|does)\s+(?:optional|prohibited|waived|disabled|excluded|not (?:apply|required|permitted|allowed|binding|payable|charged))\b/i;
const illustrative = /^(?:example\b|e\.g\.|for illustration\b|definitions?\b)|\b(?:means|is defined as)\b/i;

function operative(clause, id, match) {
  const body = clause.replace(/^(?:[-*]\s*)?(?:section\s+)?(?:\d+(?:\.\d+)*\s*[.)–:-]?\s*)?/i, '');
  if (illustrative.test(body)) return false;
  const before = clause.slice(Math.max(0, match.index - 90), match.index);
  const after = clause.slice(match.index + match[0].length);
  if (negatedPrefix.test(before) || optionalPrefix.test(before) || negatedSuffix.test(after)) return false;
  if (id === 'competition' && /\b(?:non[- ]exclusive|free to work|no exclusivity)\b/i.test(body)) return false;
  if (id === 'notice' && /\b(?:cancel\w* at any time|no notice (?:is )?required)\b/i.test(body)) return false;
  if (id === 'ip' && /\b(?:retains? (?:all |ownership of )?(?:background|pre[- ]existing)|only (?:the )?(?:paid|final) deliverables)\b/i.test(body)) return false;
  if (id === 'data' && /\b(?:only (?:to|for|with)|separate written consent)\b/i.test(body)) return false;
  if (id === 'liability' && /\b(?:each party|both parties)\b[^;]*\b(?:own negligence|own misconduct)\b/i.test(body)) return false;
  return true;
}

export function scan(text) {
  if (typeof text !== 'string') throw new TypeError('Input must be plain text.');
  if (text.length > maxLength) throw new RangeError('Scan up to 500,000 characters at a time.');
  const findings = [];
  let cursor = 0;
  function inspect(rawEnd) {
    const raw = text.slice(cursor, rawEnd);
    const quote = raw.trim();
    const start = cursor + raw.length - raw.trimStart().length;
    const end = start + quote.length;
    cursor = rawEnd;
    if (!quote || text.slice(start, end) !== quote) return;
    for (const [id, category, severity, reason, request, pattern] of categories) {
      const match = pattern.exec(quote);
      if (match && operative(quote, id, match)) {
        findings.push({ id, category, severity, reason, request, start, end, quote });
      }
    }
  }
  for (const match of text.matchAll(boundaries)) {
    inspect(match.index + match[0].length);
  }
  inspect(text.length);
  return findings;
}
