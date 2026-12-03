import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';

const chrome = process.env.CLAUSERADAR_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = await mkdtemp(resolve('.browser-profile-'));
const captures = resolve('.verification');
await mkdir(captures, { recursive: true });
const shell = chrome.endsWith('/chrome-headless-shell');
const processHandle = spawn(chrome, [
  ...(shell ? ['--single-process', '--in-process-gpu', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files'] : []),
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-component-update', '--disable-sync', '--disable-default-apps', '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
const [toChrome, fromChrome] = processHandle.stdio.slice(3);
let id = 0;
let buffer = '';
let stderr = '';
const pending = new Map();
const events = [];
processHandle.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
fromChrome.setEncoding('utf8');
fromChrome.on('data', data => {
  buffer += data;
  const messages = buffer.split('\0');
  buffer = messages.pop();
  for (const message of messages) {
    const reply = JSON.parse(message);
    if (!reply.id) { events.push(reply); continue; }
    const task = pending.get(reply.id);
    if (!task) continue;
    pending.delete(reply.id);
    clearTimeout(task.timer);
    if (reply.error) task.reject(new Error(reply.error.message));
    else task.resolve(reply.result);
  }
});
for (const stream of [toChrome, fromChrome, processHandle]) stream.on('error', error => { stderr += error.message; });

function cdp(method, params = {}, sessionId) {
  return new Promise((resolveReply, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Timeout ${method}\n${stderr}`));
    }, 7000);
    pending.set(requestId, { resolve: resolveReply, reject, timer });
    toChrome.write(JSON.stringify({ id: requestId, method, params, sessionId }) + '\0');
  });
}

async function page(url, width, height) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp(method, params, sessionId);
  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send('Page.navigate', { url });
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  for (let retry = 0; retry < 50; retry++) {
    if (await evaluate('document.querySelectorAll("#samples button").length') === 6) return { send, evaluate, sessionId, targetId };
    await delay(60);
  }
  throw new Error(`App did not initialize at ${url}\n${JSON.stringify(events.filter(event => event.method === 'Runtime.exceptionThrown'))}`);
}

try {
  const browser = await cdp('Browser.getVersion');
  const offline = await page(pathToFileURL(resolve('dist/ClauseRadar.html')).href, 1280, 800);
  const extension = shell ? null : await cdp('Extensions.loadUnpacked', { path: resolve('extension') });
  const panelUrl = extension ? `chrome-extension://${extension.id}/panel.html` : pathToFileURL(resolve('extension/panel.html')).href;
  const panel = await page(panelUrl, 432, 800);
  if (extension) {
    assert.equal(await panel.evaluate('chrome.runtime.getManifest().side_panel.default_path'), 'panel.html');
    assert.deepEqual(await panel.evaluate('chrome.runtime.getManifest().permissions'), ['activeTab', 'storage', 'sidePanel']);
    assert.equal(await panel.evaluate('document.querySelector("#selection-help").hidden'), false);
    assert.equal(await panel.evaluate('chrome.sidePanel.getPanelBehavior().then(value => value.openPanelOnActionClick)'), true);
  }
  await panel.evaluate('document.querySelector("#samples button").click()');
  assert.equal(await panel.evaluate('document.querySelector("#summary").textContent'), '4 flags');
  const { data } = await panel.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(resolve(captures, 'panel.png'), Buffer.from(data, 'base64'));
  for (const app of [offline, panel]) {
    const { evaluate } = app;
    assert.equal(await evaluate(`(() => {
      const source = document.querySelector('#source');
      const data = new DataTransfer();
      data.setData('text/plain', 'A. Vendor may increase rent <img src=x onerror=alert(1)>.');
      source.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
      document.querySelector('.finding button').click();
      return source.value.slice(source.selectionStart, source.selectionEnd);
    })()`), 'Vendor may increase rent <img src=x onerror=alert(1)>.');
    assert.equal(await evaluate('document.querySelectorAll("#findings img").length'), 0);
    assert.equal(await evaluate(`(() => {
      const source = document.querySelector('#source');
      source.setSelectionRange(0, source.value.length);
      const data = new DataTransfer();
      data.setData('text/plain', 'All disputes are resolved by binding arbitration.');
      source.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
      return document.querySelector('#summary').textContent;
    })()`), '1 flag');
    assert.match(await evaluate('document.querySelector("#draft").value'), /binding arbitration/);
    await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: captures });
    for (const [format, expected] of [['csv', '"Exact quote"'], ['md', '# ClauseRadar Risk Brief'], ['html', '<title>ClauseRadar Red-Flag Report</title>']]) {
      const path = resolve(captures, `ClauseRadar-report.${format}`);
      await rm(path, { force: true });
      let download = '';
      if (shell) {
        download = await evaluate(`(async () => {
          const createURL = URL.createObjectURL;
          let blob;
          URL.createObjectURL = value => { blob = value; return createURL(value); };
          try {
            document.querySelector('[data-export="${format}"]').click();
            return await blob.text();
          } finally {
            URL.createObjectURL = createURL;
          }
        })()`);
      } else {
        await evaluate(`document.querySelector('[data-export="${format}"]').click()`);
        for (let retry = 0; retry < 40 && !download; retry++) {
          download = await readFile(path, 'utf8').catch(() => '');
          if (!download) await delay(50);
        }
      }
      assert.ok(download.includes(expected), `Verified ${format} export`);
    }
    assert.equal(await evaluate(`(() => {
      const get = id => document.getElementById(id);
      get('review').open = true;
      get('preview-button').click();
      get('key').value = 'fixture';
      get('consent').click();
      if (get('send').disabled) return false;
      get('preview').value += ' Edit';
      get('preview').dispatchEvent(new Event('input'));
      return get('send').disabled && !get('consent').checked;
    })()`), true);
    const verifiedAI = await evaluate(`(async () => {
      const get = id => document.getElementById(id);
      let payload;
      window.fetch = async (url, options) => {
        payload = JSON.parse(options.body).messages[0].content;
        return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify([
          { quote: 'binding arbitration', note: '<img src=x onerror=alert(1)>' },
          { quote: 'invented', note: 'remove this' },
        ]) }] }));
      };
      get('consent').click();
      get('send').click();
      for (let retries = 0; retries < 30 && !get('ai-findings').textContent; retries++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return { payload, count: get('ai-findings').children.length, image: !!get('ai-findings').querySelector('img'), key: get('key').value };
    })()`);
    assert.deepEqual(verifiedAI, {
      payload: 'All disputes are resolved by binding arbitration. Edit', count: 1, image: false, key: '',
    });
    await evaluate('document.querySelector("#clear").click()');
    assert.equal(await evaluate('document.querySelector("#source").value'), '');
    assert.equal(await evaluate('document.querySelector("#output").hidden'), true);
  }
  const network = events.filter(e => e.method === 'Network.requestWillBeSent' && /^https?:/.test(e.params.request.url));
  assert.deepEqual(network, []);
  console.log(`PASS ${browser.product}: ${extension ? 'MV3 loaded' : 'packaged panel tested as a local page'}, panel and offline app initialized, sample, drop/paste, exact selection, draft, 3 exports per app, XSS rendering, mocked consent-bound AI, zero network requests.`);
} finally {
  await cdp('Browser.close').catch(() => processHandle.kill());
  if (processHandle.pid && processHandle.exitCode === null && processHandle.signalCode === null) {
    await once(processHandle, 'exit');
  }
  await rm(profile, { recursive: true, force: true });
}
