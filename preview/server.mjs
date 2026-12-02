import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const repository = 'https://github.com/AntonafSegerstad/skv';
const dashboardPort = Number(process.env.PREVIEW_PORT || 4177);
const dashboardHost = `127.0.0.1:${dashboardPort}`;
const dashboardOrigin = `http://${dashboardHost}`;
const appPort = 3000;
const page = await readFile(new URL('./index.html', import.meta.url));
const runId = randomUUID().slice(0, 12);
const browserImage = 'skv-preview-playwright:1.64.1';
const appDockerfile = `FROM node:24-bookworm-slim
WORKDIR /app
RUN chown node:node /app
ADD --chown=node:node source.tar ./
USER node
RUN if [ -f package-lock.json ]; then npm ci; fi
RUN if [ -f package.json ]; then npm run build --if-present; fi
RUN if [ -f server.mjs ]; then :; elif [ -f package.json ]; then node -e "if (!require('./package.json').scripts?.start) process.exit(1)"; else echo 'PR needs server.mjs or an npm start script'; exit 1; fi
ENV HOST=0.0.0.0 PORT=3000 HOME=/tmp
CMD if [ -f package.json ] && node -e "if (!require('./package.json').scripts?.start) process.exit(1)"; then exec npm start; fi; exec node server.mjs
`;
const browserDockerfile = `FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /review
RUN npm install --no-audit --no-fund --save-exact playwright@1.64.1
ENV HOME=/tmp NODE_PATH=/review/node_modules
USER pwuser
`;
const limits = [
  '--init', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
  '--pids-limit', '256', '--memory', '1024m', '--cpus', '2',
  '--read-only', '--tmpfs', '/tmp:rw,size=256m,mode=1777',
];
let active = null;
let job = null;
let closing = false;
let completion = Promise.resolve();

function command(program, args, { cwd, input, timeout = 120_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const capture = (chunk) => { output = (output + chunk.toString()).slice(-60_000); };
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeout);
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.stdin.on('error', () => {});
    child.on('error', (error) => capture(error.message));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) capture('\nTidsgränsen överskreds.\n');
      resolve({ code: timedOut ? 124 : (code ?? 1), output });
    });
    child.stdin.end(input);
  });
}

async function checked(program, args, options) {
  const result = await command(program, args, options);
  if (result.code !== 0) throw new Error(result.output.trim() || `${program} avslutades med kod ${result.code}.`);
  return result.output.trim();
}

async function dispose(preview) {
  if (!preview) return;
  await command('docker', ['rm', '-f', preview.container], { timeout: 15_000 });
  await command('docker', ['image', 'rm', preview.image], { timeout: 15_000 });
}

async function ready(preview) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(preview.url, { redirect: 'manual', signal: AbortSignal.timeout(1000) });
      await response.body?.cancel();
      if (response.status >= 200 && response.status < 400) return;
    } catch {}
    const state = await checked('docker', ['inspect', '--format', '{{.State.Running}}', preview.container]);
    if (state !== 'true') break;
    await delay(500);
  }
  const { output } = await command('docker', ['logs', '--tail', '80', preview.container]);
  throw new Error(`Appen svarade inte på port ${appPort}.\n${output}`);
}

async function openPreview(number) {
  job.output = 'Hämtar PR från GitHub …';
  const folder = await mkdtemp(join(tmpdir(), 'skv-preview-'));
  const gitDir = join(folder, 'git');
  const context = join(folder, 'context');
  const id = `${runId}-${randomUUID().slice(0, 8)}`;
  const candidate = { number, container: `skv-app-${id}`, image: `skv-app:${id}` };
  try {
    await mkdir(context);
    await checked('git', ['init', '--bare', gitDir]);
    await checked('git', ['-C', gitDir, 'fetch', '--depth=1', '--no-tags', `${repository}.git`, `refs/pull/${number}/head`]);
    candidate.sha = await checked('git', ['-C', gitDir, 'rev-parse', 'FETCH_HEAD']);
    await checked('git', ['-C', gitDir, 'archive', '--format=tar', `--output=${join(context, 'source.tar')}`, candidate.sha]);
    job.output = `Bygger PR #${number} · ${candidate.sha.slice(0, 12)} …`;
    await writeFile(join(context, 'Dockerfile'), appDockerfile);
    const build = await checked('docker', ['build', '--progress=plain', '-t', candidate.image, context], { timeout: 600_000 });
    job.output = 'Startar appen …';
    await checked('docker', [
      'run', '-d', ...limits, '--name', candidate.container,
      '--publish', `127.0.0.1::${appPort}`, candidate.image,
    ]);
    const mapping = await checked('docker', ['port', candidate.container, `${appPort}/tcp`]);
    const port = /^127\.0\.0\.1:(\d+)$/.exec(mapping)?.[1];
    if (!port) throw new Error('Docker returnerade ingen lokal previewport.');
    candidate.url = `http://127.0.0.1:${port}/`;
    await ready(candidate);
    const previous = active;
    active = candidate;
    await dispose(previous);
    return { code: 0, output: `PR #${number} · ${candidate.sha}\n${build}` };
  } catch (error) {
    await dispose(candidate);
    throw error;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function prepareBrowser() {
  const image = await command('docker', ['image', 'inspect', '--format', '{{.Id}}', browserImage]);
  if (image.code === 0) return;
  job.output = 'Installerar Playwright och Chromium vid första körningen …';
  const folder = await mkdtemp(join(tmpdir(), 'skv-browser-'));
  try {
    await writeFile(join(folder, 'Dockerfile'), browserDockerfile);
    await checked('docker', ['build', '--progress=plain', '-t', browserImage, folder], { timeout: 600_000 });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function testPreview(kind, source, preview) {
  const name = `skv-test-${runId}-${randomUUID().slice(0, 8)}`;
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const common = ['run', '--rm', ...limits, '--name', name, '--env', `BASE_URL=${baseUrl}`];
  if (kind === 'ui') await prepareBrowser();
  job.output = `Kör tester mot PR #${preview.number} · ${preview.sha.slice(0, 12)} …`;
  try {
    if (kind === 'repository') {
      return await command('docker', [
        ...common, '--network', 'none', preview.image,
        'sh', '-c', 'if [ -f package.json ] && node -e "if (!require(\'./package.json\').scripts?.test) process.exit(1)"; then exec npm test; fi; exec node --test',
      ], { timeout: 180_000 });
    }
    const network = ['--network', `container:${preview.container}`];
    if (kind === 'ui') {
      return await command('docker', [
        ...common, ...network, '--shm-size', '256m', '-i', browserImage, 'node', '--input-type=commonjs', '-',
      ], { input: source, timeout: 180_000 });
    }
    return await command('docker', [
      ...common, ...network, '-i', preview.image, 'node', '--input-type=module', '-',
    ], { input: source, timeout: 180_000 });
  } finally {
    await command('docker', ['rm', '-f', name], { timeout: 15_000 });
  }
}

function start(kind, work) {
  job = { kind, status: 'running', output: '' };
  completion = (async () => {
    try {
      const { code, output } = await work();
      job.output = output;
      job.status = code === 0 ? 'passed' : 'failed';
    } catch (error) {
      job.output = error.message;
      job.status = 'failed';
    }
  })();
}

function reply(response, code, payload) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 160_000) {
      request.resume();
      throw new Error('Testet är för stort.');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  if (request.headers.host !== dashboardHost || request.headers['sec-fetch-site'] === 'cross-site') {
    return reply(response, 403, { error: 'Öppna kontrollpanelen från den lokala adressen.' });
  }
  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(page);
  }
  if (request.method === 'GET' && request.url === '/api/status') return reply(response, 200, { active, job });
  if (request.method !== 'POST' || !['/api/preview', '/api/test', '/api/stop'].includes(request.url)) {
    return reply(response, 404, { error: 'Sidan finns inte.' });
  }
  if (request.headers.origin !== dashboardOrigin || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
    return reply(response, 403, { error: 'Anropet måste komma från kontrollpanelen.' });
  }
  let body;
  try { body = await readJson(request); } catch { return reply(response, 400, { error: 'Ogiltig eller för stor begäran.' }); }
  if (!body || typeof body !== 'object') return reply(response, 400, { error: 'Ogiltig begäran.' });
  if (closing || job?.status === 'running') return reply(response, 409, { error: 'En körning pågår redan.' });
  if (request.url === '/api/preview') {
    if (!Number.isSafeInteger(body.number) || body.number < 1) return reply(response, 400, { error: 'Ange ett giltigt PR-nummer.' });
    start('preview', () => openPreview(body.number));
  } else if (request.url === '/api/stop') {
    start('stop', async () => {
      await dispose(active);
      active = null;
      return { code: 0, output: 'Previewn har stängts.' };
    });
  } else {
    if (!active || body.sha !== active.sha) return reply(response, 409, { error: 'Öppna den PR-version du vill testa.' });
    if (!['ui', 'technical', 'repository'].includes(body.kind) ||
      (body.kind !== 'repository' && (typeof body.source !== 'string' || !body.source.trim()))) {
      return reply(response, 400, { error: 'Ange ett test att köra.' });
    }
    const preview = active;
    start(body.kind, () => testPreview(body.kind, body.source, preview));
  }
  return reply(response, 202, { active, job });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    server.close();
    await completion;
    await dispose(active);
    process.exit(0);
  });
}

server.listen(dashboardPort, '127.0.0.1', () => console.log(`SKV Preview · ${dashboardOrigin}/`));
