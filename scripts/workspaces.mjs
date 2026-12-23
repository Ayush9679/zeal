import { spawn } from 'node:child_process';
import concurrently from 'concurrently';

const command = process.argv[2];
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this script through npm.');

const workspaces =
  command === 'dev' || ['build', 'typecheck', 'test'].includes(command)
    ? ['@zeal/web', '@zeal/api']
    : ['@zeal/api'];

function run(workspace) {
  return spawn(
    process.execPath,
    [npmCli, 'run', command, '--workspace', workspace],
    {
      stdio: 'inherit',
      env: process.env,
    },
  );
}

if (command === 'dev') {
  const tasks = workspaces.map((workspace) => ({
    command: `"${process.execPath}" "${npmCli}" run dev --workspace ${workspace}`,
    name: workspace,
  }));
  await concurrently(tasks, { killOthersOn: ['failure'], prefix: 'name' })
    .result;
} else {
  for (const workspace of workspaces) {
    const code = await new Promise((resolve) =>
      run(workspace).on('exit', resolve),
    );
    if (code !== 0) process.exit(code ?? 1);
  }
}
