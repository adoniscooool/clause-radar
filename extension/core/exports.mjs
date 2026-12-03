import { disclaimer } from './scan.mjs';

export function escapeHTML(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

export function csvCell(value) {
  let cell = String(value);
  if (/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}

export function csvReport(findings) {
  const rows = [['Category', 'Severity', 'Start UTF-16', 'End UTF-16 (exclusive)', 'Exact quote', 'Why flagged', 'Suggested change']];
  for (const f of findings) rows.push([f.category, f.severity, f.start, f.end, f.quote, f.reason, f.request]);
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function markdownReport(findings) {
  const body = findings.map(f => {
    let fenceLength = 3;
    for (const run of f.quote.matchAll(/`+/g)) fenceLength = Math.max(fenceLength, run[0].length + 1);
    const fence = '`'.repeat(fenceLength);
    return `## ${f.category} · ${f.severity.toUpperCase()}\n\nSource offsets ${f.start}–${f.end} (UTF-16, end exclusive)\n\n${fence}text\n${f.quote}\n${fence}\n\n${f.reason}\n\nSuggested change: ${f.request}`;
  }).join('\n\n');
  return `# ClauseRadar Risk Brief\n\n${disclaimer}.\n\n${body || 'No supported patterns found in this text.'}\n`;
}

export function htmlReport(findings) {
  const sections = findings.map(f => `<article><h2>${escapeHTML(f.category)} · ${escapeHTML(f.severity.toUpperCase())}</h2>
<p>Source offsets ${f.start}–${f.end} (UTF-16, end exclusive)</p><pre><span>${escapeHTML(f.quote)}</span></pre>
<p>${escapeHTML(f.reason)}</p><p><strong>Suggested change</strong> ${escapeHTML(f.request)}</p></article>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>ClauseRadar Red-Flag Report</title><style>body{max-width:760px;margin:32px auto;padding:0 20px;color:#171c1a;font:16px/1.55 system-ui}article{border-top:2px solid #303936;padding:14px 0;break-inside:avoid}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#ecefe9;padding:14px}@media print{body{margin:0;max-width:none}}</style>
<h1>ClauseRadar Red-Flag Report</h1><p>${disclaimer}.</p>${sections || '<p>No supported patterns found in this text.</p>'}</html>`;
}
