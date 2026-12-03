# ClauseRadar 1.0.0

ClauseRadar screens English-language contract text for eight categories of fine-print risk. It runs deterministic scans locally and shows verbatim excerpts, severity, and suggested negotiation points. Informational screening tool, not legal advice.

## Start here

- **Offline app.** Open `ClauseRadar.html` in Chrome or another modern browser. Paste plain text or select a synthetic contract. If you type or edit text, select **Scan text** to refresh the results.
- **Chrome side panel.** Extract the extension ZIP. In Chrome 116 or later, open `chrome://extensions`, turn on Developer mode, and use **Load unpacked** on the folder containing `manifest.json`. Open ClauseRadar from the toolbar. With the panel open, drag selected plain text from a webpage into the contract text box, or copy and paste it there. Either action starts a scan. For a fresh scan with copied text, clear the box or select its existing contents first.
- **Reports and drafts.** Export Markdown, CSV, or printable HTML. Open the HTML report and use the browser’s print command for paper or PDF. Choose a negotiation, opt-out, or redline draft and edit the placeholders. Verify notice deadlines, delivery methods, and eligibility before sending. Check the complete agreement, including attachments and defined terms.

The scanner uses wording patterns and can miss unusual drafting or surface language whose meaning changes elsewhere in the contract. Severity is editorial triage. Source offsets are UTF-16 with an exclusive end index. The app takes the text exactly as represented in the browser text field, including its normalized line endings. For scans over 500,000 characters, split the contract into sections.

## Optional AI review

Expand **Optional AI deep review** and prepare a redaction preview. Edit the preview, add your Anthropic API key, approve the exact text, then send. Internet access, a browser that permits the request, and access to the selected Claude model are required. Anthropic receives the approved preview directly and may charge your account. The app clears the key when sent or discarded. Automatic redaction is partial. AI observations cite exact text in the edited preview and stay outside the offline exports.

## Source and release build

No runtime dependencies or remote assets. A release build uses Node.js 22 or later, Python 3 with Pillow, and Chrome for the browser checks. Run from the project root.

```sh
node scripts/build.mjs
python3 scripts/artwork.py
node --test tests/core.test.mjs
node tests/browser.mjs
python3 scripts/artwork.py .verification/panel.png
python3 scripts/package.py
python3 scripts/verify.py
```

`web/index.html` is the source web app when served with the repository root as the static root. `dist/ClauseRadar.html` is the self-contained file for offline use. `CLAUSERADAR_CHROME` can override the Chrome executable for browser checks. For privacy or support, contact adonvisioncenter@gmail.com.
