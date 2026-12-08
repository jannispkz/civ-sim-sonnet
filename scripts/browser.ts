/**
 * Drives a private, muted, headless Chrome at a running copy of the app, for screenshots and
 * frame rate measurements.
 *
 *   bun scripts/browser.ts <scenario.ts> <output folder>
 *
 * A scenario is a module with `export default async (tab: Tab) => { ... }`.
 * Headless Chrome draws in software by default; set GPU=1 to measure on the real graphics card.
 * A frame rate says nothing if the graphics context was lost, so check the picture too.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const [scenarioPath, outPath] = process.argv.slice(2);
if (!scenarioPath || !outPath) throw new Error('usage: bun scripts/browser.ts <scenario.ts> <output folder>');
const out = resolve(outPath);
mkdirSync(out, { recursive: true });
const port = 9400 + Math.floor(Math.random() * 400);
const gpu = process.env.GPU ? ['--enable-gpu', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [];
const chrome = Bun.spawn(
  ['google-chrome', ...gpu, '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', `--user-data-dir=${out}/profile-${port}`, `--remote-debugging-port=${port}`, 'about:blank'],
  { stdout: 'ignore', stderr: 'ignore' },
);

let url = '';
for (let i = 0; i < 100 && !url; i++) {
  await Bun.sleep(100);
  try {
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
    url = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? '';
  } catch {
    // Chrome is still starting.
  }
}
const socket = new WebSocket(url);
await new Promise((done) => (socket.onopen = done));

let next = 1;
const waiting = new Map<number, (data: any) => void>();
const handlers = new Map<string, ((params: any) => void)[]>();
const log: string[] = [];
socket.onmessage = (message) => {
  const data = JSON.parse(String(message.data));
  if (data.id) waiting.get(data.id)?.(data);
  else for (const handler of handlers.get(data.method) ?? []) handler(data.params);
};
const send = (method: string, params: object = {}): Promise<any> =>
  new Promise((done, fail) => {
    const id = next++;
    waiting.set(id, (data) => (data.error ? fail(new Error(`${method}: ${data.error.message}`)) : done(data.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const on = (method: string, handler: (params: any) => void) => handlers.set(method, [...(handlers.get(method) ?? []), handler]);

on('Runtime.consoleAPICalled', (p) => log.push(`console.${p.type}: ${p.args.map((a: any) => a.value ?? a.description).join(' ')}`));
on('Runtime.exceptionThrown', (p) => log.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`));
on('Log.entryAdded', (p) => log.push(`log.${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ''}`));
await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');

const tab = {
  async size(width: number, height: number) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  },
  async open(address: string) {
    await send('Page.navigate', { url: address });
    // A fresh Chrome may still be finishing its blank page, so ask the page itself.
    for (let i = 0; i < 600; i++) {
      await Bun.sleep(100);
      try {
        if (await tab.run(`location.href !== 'about:blank' && document.readyState === 'complete'`)) return;
      } catch {
        // Between two documents.
      }
    }
    throw new Error(`${address} did not load`);
  },
  /** Evaluates an expression in the page; promises are awaited. */
  async run(expression: string): Promise<any> {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed');
    return result.result.value;
  },
  async click(buttonText: string) {
    await tab.run(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(buttonText)}); if (!b) throw new Error('no button ' + ${JSON.stringify(buttonText)}); b.click(); })()`);
  },
  /** A real mouse event: 'mousePressed', 'mouseReleased', 'mouseMoved' or 'mouseWheel'. */
  async mouse(type: string, x: number, y: number, extra: object = {}) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  },
  wait: (ms: number) => Bun.sleep(ms),
  /** Frames per second and the longest frame over the next `frames` frames. */
  frames(frames = 150): Promise<{ fps: number; worstMs: number }> {
    return tab.run(
      `new Promise((done) => { let i = 0, worst = 0; const t0 = performance.now(); let last = t0; const f = (t) => { worst = Math.max(worst, t - last); last = t; if (++i < ${frames}) requestAnimationFrame(f); else done({ fps: Math.round((10000 * i) / (t - t0)) / 10, worstMs: Math.round(worst) }); }; requestAnimationFrame(f); })`,
    );
  },
  async shot(name: string) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await Bun.write(`${out}/${name}.png`, Buffer.from(data, 'base64'));
    console.log(`${out}/${name}.png`);
  },
};
export type Tab = typeof tab;

try {
  const scenario = await import(resolve(scenarioPath));
  await scenario.default(tab);
} finally {
  console.log(log.length ? log.slice(0, 60).join('\n') : 'no console output');
  socket.close();
  chrome.kill();
  await chrome.exited;
}
process.exit(0);
