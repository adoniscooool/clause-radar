import test from 'node:test';
import assert from 'node:assert/strict';
import { scan, maxLength, disclaimer } from '../core/scan.mjs';
import { samples } from '../core/samples.mjs';
import { csvCell, csvReport, htmlReport, markdownReport } from '../core/exports.mjs';
import { emailTemplate } from '../core/templates.mjs';
import { createReviewGate, redact, defaultModel } from '../core/review.mjs';

const positives = [
  ['renewal', 'This agreement automatically renews each year.'],
  ['renewal', 'The subscription renews automatically on its anniversary.'],
  ['notice', 'To cancel, send written notice at least 60 days before expiration.'],
  ['fees', 'Vendor may increase subscription fees mid-term.'],
  ['fees', 'Prices may be increased with no advance notice.'],
  ['fees', 'An early termination fee of $245.50 is payable.'],
  ['ip', 'Designer hereby assigns all right, title and interest in the work.'],
  ['competition', 'Writer shall not directly or indirectly provide services to a competitor.'],
  ['liability', 'Customer agrees to defend, indemnify Vendor against any and all claims.'],
  ['liability', 'Customer liability will not be capped.'],
  ['disputes', 'The parties submit to exclusive venue in Richmond.'],
  ['disputes', 'All disputes are resolved by binding arbitration.'],
  ['data', 'Provider may use customer content to train its AI models.'],
];
for (const [id, clause] of positives) {
  test(`flags ${id} with an exact span · ${clause}`, () => {
    const text = `📑 Agreement\r\n\r\n  ${clause}  \r\n\r\nSign below.`;
    const [finding, ...remaining] = scan(text);
    assert.equal(remaining.length, 0);
    assert.equal(finding.id, id);
    assert.equal(finding.start, text.indexOf(clause));
    assert.equal(finding.end, finding.start + clause.length);
    assert.equal(text.slice(finding.start, finding.end), clause);
    assert.ok(['medium', 'high'].includes(finding.severity));
  });
}

const negatives = [
  'This contract does not automatically renew.',
  'The term expires unless both parties sign a new agreement.',
  'You may cancel at any time without notice.',
  'There is no early termination fee.',
  'Vendor may not increase subscription fees during the initial term.',
  '3. There is no binding arbitration requirement.',
  'Binding arbitration is optional.',
  'The parties can use optional binding arbitration.',
  'Automatic renewal is disabled.',
  'The subscription does not renew automatically.',
  'For illustration, a contract may require binding arbitration.',
  'Definitions: “Non-compete” means a restriction on competing for work.',
  'Designer retains all background IP. Designer assigns only the paid final deliverables.',
  'Designer shall not transfer all intellectual property to Client.',
  'This is a non-exclusive relationship.',
  'Both parties shall indemnify each other for all claims arising from their own negligence.',
  'Vendor may use your name and likeness only with separate written consent.',
  'Your records are available for 30 days after closing the account.',
  'You can cancel any time. A subscription renewal reminder arrives by email.',
];
for (const clause of negatives) {
  test(`leaves benign wording clear · ${clause}`, () => assert.deepEqual(scan(clause), []));
}

test('retains independent clauses, overlapping categories and repeated offsets', () => {
  const quote = 'The term automatically renews unless written notice is sent at least 45 days before expiration.';
  const document = `${quote}\n\n${quote}\n\nThere is no binding arbitration; exclusive venue is Austin.`;
  const rows = scan(document);
  assert.deepEqual(rows.map(row => row.id), ['renewal', 'notice', 'renewal', 'notice', 'disputes']);
  assert.deepEqual(rows.slice(0, 4).map(row => row.start), [0, 0, quote.length + 2, quote.length + 2]);
  for (const row of rows) assert.equal(document.slice(row.start, row.end), row.quote);
});

test('checks input type, supports blank text and enforces scan limit', () => {
  assert.throws(() => scan(null), TypeError);
  assert.throws(() => scan(' '.repeat(maxLength + 1)), RangeError);
  assert.deepEqual(scan(' '.repeat(maxLength)), []);
});

const expected = [
  ['renewal', 'notice', 'fees', 'fees'], ['ip', 'ip', 'competition'], ['liability', 'disputes'],
  ['renewal', 'fees', 'disputes', 'data'], ['renewal', 'notice', 'fees'], ['competition', 'data', 'liability'],
];
for (const [index, [label, source]] of samples.entries()) {
  test(`synthetic sample · ${label}`, () => {
    const findings = scan(source);
    assert.deepEqual(findings.map(f => f.id), expected[index]);
    assert.ok(findings.every(f => source.slice(f.start, f.end) === f.quote));
  });
}

test('all email modes include exact wording and a usable subject', () => {
  const findings = scan(samples[0][1]);
  for (const mode of ['negotiate', 'redline', 'optout']) {
    const draft = emailTemplate(findings, mode);
    assert.match(draft, /^Subject: .+/);
    for (const f of findings) assert.ok(draft.includes(f.quote));
  }
  assert.throws(() => emailTemplate([], 'constructor'), RangeError);
});

test('HTML and Markdown safely display untrusted source', () => {
  const fragment = 'Vendor may increase rent <img src=x onerror=alert(1)> <script>alert(1)</script> ```` &.';
  const findings = scan(fragment);
  const html = htmlReport(findings);
  assert.doesNotMatch(html, /<script|<img/i);
  assert.match(html, /&lt;img.*&gt;.*&amp;/);
  assert.ok(html.includes(disclaimer));
  const md = markdownReport(findings);
  assert.ok(md.includes('`````text\n' + fragment + '\n`````'));
});

test('CSV escapes formula prefixes, Unicode whitespace, fullwidth variants and structural characters', () => {
  for (const value of ['=Q', '+Q', '-Q', '@Q', '\tQ', '\rQ', '\nQ', '  =Q', '\uFEFF=Q', '＝Q', '＋Q', '－Q', '＠Q']) {
    assert.equal(csvCell(value), `"'${value}"`);
  }
  assert.equal(csvCell('Quoted "item", next\nline'), '"Quoted ""item"", next\nline"');
  assert.ok(csvReport(scan('= Vendor may increase rent.')).includes('"\'= Vendor may increase rent."'));
  assert.ok(csvReport([]).includes('"Exact quote"'));
});

const input = { preview: 'Vendor may increase rent.', key: 'fixture-key', model: defaultModel };
test('redacts common contact/ID formats and preserves clause wording', () => {
  assert.equal(redact('a@example.com 212-555-0100 123-45-6789 4111 1111 1111 1111. Vendor may increase rent.'), '[EMAIL] [PHONE] [ID] [NUMBER]. Vendor may increase rent.');
});

test('AI is off by default and unchecked, modified, revoked or invalid consents send zero requests', async () => {
  const gate = createReviewGate();
  let calls = 0;
  const req = { ...input, fetcher: async () => { calls++; } };
  await assert.rejects(gate.send(req), /Consent/);
  gate.approve(input.preview, input.model, false);
  await assert.rejects(gate.send(req), /Consent/);
  gate.approve(input.preview, input.model, true);
  await assert.rejects(gate.send({ ...req, preview: 'edited' }), /Consent/);
  gate.approve(input.preview, input.model, true);
  await assert.rejects(gate.send({ ...req, model: 'claude-other' }), /Consent/);
  gate.approve(input.preview, input.model, true);
  gate.reset();
  await assert.rejects(gate.send(req), /Consent/);
  gate.approve(input.preview, input.model, true);
  await assert.rejects(gate.send({ ...req, key: '' }), /valid/);
  assert.equal(calls, 0);
});

test('AI sends the exact approved snapshot once, rejects hallucinated and ambiguous spans', async () => {
  const gate = createReviewGate();
  const preview = 'Clause. Vendor may increase rent. Clause.';
  gate.approve(preview, input.model, true);
  let calls = 0;
  const req = { ...input, preview, fetcher: async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers['x-api-key'], input.key);
    assert.deepEqual(JSON.parse(options.body).messages, [{ role: 'user', content: preview }]);
    const text = JSON.stringify([
      { quote: 'Vendor may increase rent.', note: 'Possible increases' },
      { quote: 'Imagined quote', note: 'drop' }, { quote: 'Clause.', note: 'ambiguous' },
      { quote: 'rent', note: null },
    ]);
    return { ok: true, json: async () => ({ content: [{ type: 'text', text }] }) };
  }};
  const [hit, ...other] = await gate.send(req);
  assert.equal(other.length, 0);
  assert.equal(preview.slice(hit.start, hit.end), hit.quote);
  await assert.rejects(gate.send(req), /Consent/);
  assert.equal(calls, 1);
});

test('failed AI responses consume approval', async () => {
  const gate = createReviewGate();
  gate.approve(input.preview, input.model, true);
  const request = { ...input, fetcher: async () => ({ ok: false, status: 401 }) };
  await assert.rejects(gate.send(request), /HTTP 401/);
  await assert.rejects(gate.send(request), /Consent/);
});
