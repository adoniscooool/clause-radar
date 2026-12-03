import { scan, maxLength } from '../core/scan.mjs';
import { samples } from '../core/samples.mjs';
import { emailTemplate, templateNote } from '../core/templates.mjs';
import { csvReport, markdownReport, htmlReport } from '../core/exports.mjs';
import { createReviewGate, redact, defaultModel } from '../core/review.mjs';

const $ = id => document.getElementById(id);
const source = $('source');
const gate = createReviewGate();
const review = $('review');
const preview = $('preview');
const key = $('key');
const model = $('model');
const consent = $('consent');
const send = $('send');
if (location.protocol === 'file:') {
  $('privacy').addEventListener('click', () => {
    const policy = $('privacy-policy');
    if (policy) policy.open = true;
  });
}
let ongoing;
let findings = [];

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function resetConsent() {
  gate.reset();
  consent.checked = false;
  send.disabled = true;
}

function discardReview() {
  ongoing?.abort();
  ongoing = undefined;
  key.value = preview.value = '';
  model.value = defaultModel;
  $('review-form').hidden = true;
  $('ai-findings').replaceChildren();
  $('ai-status').textContent = '';
  resetConsent();
}

function clearFindings() {
  findings = [];
  $('findings').replaceChildren();
  $('draft').value = $('copy-status').textContent = '';
  $('output').hidden = true;
  $('summary').textContent = 'Awaiting scan';
}

function updateSource() {
  $('count').textContent = `${source.value.length.toLocaleString()} characters`;
  clearFindings();
  discardReview();
  $('status').textContent = source.value.trim() ? 'Text changed. Scan to refresh findings.' : 'Paste text or select a sample to start.';
}

function renderDraft() {
  const eligible = $('mode').value === 'optout' ? findings.filter(f => ['renewal', 'notice', 'fees', 'disputes'].includes(f.id)) : findings;
  $('draft').value = emailTemplate(eligible.length ? eligible : findings, $('mode').value);
  $('copy-status').textContent = '';
}

function runScan() {
  clearFindings();
  const text = source.value;
  if (!text.trim()) {
    $('status').textContent = 'Paste contract text to start.';
    source.focus();
    return;
  }
  if (text.length > maxLength) {
    $('status').textContent = 'Scan up to 500,000 characters at a time.';
    return;
  }
  findings = scan(text);
  $('summary').textContent = `${findings.length} ${findings.length === 1 ? 'flag' : 'flags'}`;
  $('status').textContent = findings.length ? 'Select “Show in text” to locate a quote in the contract.' : 'No supported patterns found. Read the full agreement for terms this scan may miss.';
  const fragment = document.createDocumentFragment();
  for (const finding of findings) {
    const card = element('article', '', 'finding');
    const head = element('div', '', 'finding-head');
    head.append(element('h3', finding.category), element('span', finding.severity.toUpperCase(), `badge ${finding.severity}`));
    const locate = element('button', 'Show in text', 'secondary');
    locate.addEventListener('click', () => {
      source.focus();
      source.setSelectionRange(finding.start, finding.end);
    });
    card.append(head, element('blockquote', finding.quote), element('p', finding.reason), element('p', finding.request), element('div', '', 'actions'));
    card.lastChild.append(locate);
    fragment.append(card);
  }
  $('findings').append(fragment);
  $('output').hidden = false;
  $('draft-section').hidden = !findings.length;
  if (findings.length) renderDraft();
  if (matchMedia('(max-width: 760px)').matches) {
    $('findings-title').focus({ preventScroll: true });
    $('findings-title').scrollIntoView({ block: 'start' });
  }
}

function importText(text) {
  if (!text) return;
  source.value = text;
  updateSource();
  runScan();
}

source.addEventListener('input', updateSource);
source.addEventListener('paste', event => {
  const text = event.clipboardData?.getData('text/plain');
  if (!text) return;
  event.preventDefault();
  const { selectionStart, selectionEnd, value } = source;
  importText(value.slice(0, selectionStart) + text + value.slice(selectionEnd));
});
source.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('text/plain')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  source.classList.add('drag');
});
source.addEventListener('dragleave', () => source.classList.remove('drag'));
source.addEventListener('drop', event => {
  event.preventDefault();
  source.classList.remove('drag');
  importText(event.dataTransfer.getData('text/plain'));
});
source.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) runScan();
});
$('selection-help').hidden = location.protocol !== 'chrome-extension:';
$('scan').addEventListener('click', runScan);
$('clear').addEventListener('click', () => {
  source.value = '';
  updateSource();
  source.focus();
});
for (const [name, text] of samples) {
  const button = element('button', name);
  button.addEventListener('click', () => importText(text));
  $('samples').append(button);
}

$('mode').addEventListener('change', renderDraft);
$('template-note').textContent = templateNote;
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('draft').value);
    $('copy-status').textContent = 'Copied.';
  } catch {
    $('draft').focus();
    $('draft').select();
    $('copy-status').textContent = 'Draft selected. Press Ctrl+C or ⌘C to copy.';
  }
});

const exporters = {
  md: [markdownReport, 'text/markdown'],
  csv: [csvReport, 'text/csv'],
  html: [htmlReport, 'text/html'],
};
$('exports').addEventListener('click', event => {
  const format = event.target.dataset.export;
  if (!Object.hasOwn(exporters, format)) return;
  const [render, type] = exporters[format];
  const url = URL.createObjectURL(new Blob([render(findings)], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `ClauseRadar-report.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('preview-button').addEventListener('click', () => {
  discardReview();
  if (!source.value.trim() || source.value.length > maxLength) {
    $('ai-status').textContent = 'Enter contract text within the scanner’s character limit first.';
    return;
  }
  preview.value = redact(source.value);
  $('review-form').hidden = false;
  preview.focus();
});
for (const field of [preview, model, key]) field.addEventListener('input', resetConsent);
consent.addEventListener('change', () => {
  if (ongoing) { resetConsent(); return; }
  gate.approve(preview.value, model.value, consent.checked);
  send.disabled = !consent.checked;
});
$('cancel-review').addEventListener('click', discardReview);
review.addEventListener('toggle', () => { if (!review.open) discardReview(); });
send.addEventListener('click', async () => {
  if (!consent.checked || ongoing) return;
  const controller = new AbortController();
  ongoing = controller;
  const submitted = { preview: preview.value, key: key.value, model: model.value, signal: controller.signal };
  $('ai-status').textContent = 'Submitting approved preview…';
  $('ai-findings').replaceChildren();
  try {
    const request = gate.send(submitted);
    key.value = submitted.key = '';
    resetConsent();
    const results = await request;
    if (ongoing !== controller) return;
    for (const result of results) {
      const card = element('article', '', 'finding');
      card.append(element('blockquote', result.quote), element('p', result.note));
      $('ai-findings').append(card);
    }
    $('ai-status').textContent = results.length ? 'AI observations · exact quotes from the submitted preview. Review the analysis yourself.' : 'No verifiable AI excerpts returned.';
  } catch (error) {
    if (ongoing !== controller) return;
    $('ai-status').textContent = error.name === 'TimeoutError' ? 'The review request timed out.' :
      error instanceof TypeError ? 'Could not connect to Anthropic. Check your connection and browser or account settings.' : error.message;
  } finally {
    if (ongoing === controller) ongoing = undefined;
  }
});
