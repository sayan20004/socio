import { spawn } from 'node:child_process';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const services = [
  { name: 'web', args: ['run', 'dev:web'] },
  { name: 'worker', args: ['run', 'dev:worker'] },
];

const children = [];
let shuttingDown = false;

function pipeWithPrefix(stream, target, prefix) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${prefix} ${buffer}\n`);
      buffer = '';
    }
  });
}

function shutdown(signal = 'SIGTERM', exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (!child.killed && child.exitCode === null) {
      child.kill(signal);
    }
  }

  const forceTimer = setTimeout(() => process.exit(exitCode), 5000);
  forceTimer.unref();

  let remaining = children.filter((c) => c.exitCode === null).length;
  if (remaining === 0) process.exit(exitCode);
  for (const child of children) {
    if (child.exitCode === null) {
      child.once('exit', () => {
        remaining -= 1;
        if (remaining <= 0) process.exit(exitCode);
      });
    }
  }
}

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  children.push(child);

  const prefix = svc.name === 'web' ? '[web]' : '[worker]';
  pipeWithPrefix(child.stdout, process.stdout, prefix);
  pipeWithPrefix(child.stderr, process.stderr, prefix);

  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    process.stderr.write(
      `${prefix} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'})\n`
    );
    if (svc.name === 'web') {
      shutdown('SIGTERM', code ?? 1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));
