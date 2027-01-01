import { createInterface } from 'node:readline';
import bcrypt from 'bcryptjs';
import { getPrisma } from '../src/config/database.js';

function allowedDatabaseTarget(url: string) {
  try {
    const target = new URL(url);
    const host = target.hostname.toLowerCase();
    const database = decodeURIComponent(target.pathname.slice(1));
    if (process.env.ZEAL_ALLOW_LOCAL_ADMIN_BOOTSTRAP === 'true') {
      return (
        ['localhost', '127.0.0.1', 'host.docker.internal'].includes(host) &&
        target.port === '5433' &&
        database === 'zeal_dev'
      );
    }
    return (
      Boolean(process.env.EXPECTED_DATABASE_NAME) &&
      database === process.env.EXPECTED_DATABASE_NAME &&
      process.env.NODE_ENV === 'production' &&
      target.protocol === 'postgresql:' &&
      !['localhost', '127.0.0.1', '::1'].includes(host)
    );
  } catch {
    return false;
  }
}

function ask(question: string) {
  return new Promise<string>((resolve) => {
    const reader = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    reader.question(question, (answer) => {
      reader.close();
      resolve(answer.trim());
    });
  });
}

function askHidden(question: string) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error(
      'A local interactive terminal is required to enter the admin password safely.',
    );
  }

  return new Promise<string>((resolve, reject) => {
    const input = process.stdin;
    let password = '';
    let finished = false;
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();

    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(password);
    };

    const onData = (chunk: Buffer | string) => {
      for (const key of chunk.toString()) {
        if (key === '\u0003')
          return finish(new Error('Admin bootstrap cancelled.'));
        if (key === '\r' || key === '\n') return finish();
        if (key === '\u007f' || key === '\b') {
          password = Array.from(password).slice(0, -1).join('');
          continue;
        }
        if (key >= ' ' && key !== '\u007f') password += key;
      }
    };

    input.on('data', onData);
  });
}

if (process.argv.length > 2) {
  console.error(
    'Local admin bootstrap accepts no command-line credentials. Run: npm run bootstrap:admin',
  );
  process.exit(1);
}

const destinationUrl = process.env.DATABASE_URL;
if (!destinationUrl || !allowedDatabaseTarget(destinationUrl)) {
  console.error(
    'Admin bootstrap refused: DATABASE_URL must target EXPECTED_DATABASE_NAME on the authorized production database, or explicitly opted-in local zeal_dev.',
  );
  process.exit(1);
}

const db = getPrisma();
try {
  const identity = await db.$queryRaw<
    Array<{ database_name: string; server_port: number }>
  >`
    SELECT current_database() AS database_name, inet_server_port() AS server_port
  `;
  if (
    identity[0]?.database_name !== new URL(destinationUrl).pathname.slice(1)
  ) {
    throw new Error(
      'Authenticated database identity did not match DATABASE_URL.',
    );
  }
  if (
    process.env.ZEAL_ALLOW_LOCAL_ADMIN_BOOTSTRAP === 'true' &&
    (identity[0]?.database_name !== 'zeal_dev' ||
      Number(identity[0]?.server_port) !== 5433)
  ) {
    throw new Error(
      'Authenticated local database identity did not match zeal_dev on port 5433.',
    );
  }

  if (await db.user.count({ where: { role: 'ADMIN' } })) {
    throw new Error(
      'An administrator already exists; bootstrap refused without changing any user.',
    );
  }

  const email = (await ask('Local administrator email: ')).toLowerCase();
  const fullName = await ask('Administrator name: ');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName) {
    throw new Error(
      'Enter a valid email address and a non-empty administrator name.',
    );
  }

  const password = await askHidden('Password (hidden, 12+ characters): ');
  const confirmation = await askHidden('Confirm password: ');
  if (password.length < 12 || password !== confirmation) {
    throw new Error(
      'Password confirmation failed or the password is shorter than 12 characters.',
    );
  }

  await db.$transaction(async (tx) => {
    // The lock function returns PostgreSQL `void`; executeRaw avoids trying to
    // deserialize that value as a Prisma query result. The xact lock remains
    // held until this transaction commits or rolls back.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('zeal:first-local-admin'))`;
    if (await tx.user.count({ where: { role: 'ADMIN' } })) {
      throw new Error(
        'An administrator already exists; bootstrap refused without changing any user.',
      );
    }
    await tx.user.create({
      data: {
        email,
        fullName,
        passwordHash: await bcrypt.hash(password, 12),
        role: 'ADMIN',
      },
    });
  });

  console.log(
    'Local administrator bootstrap complete. Credentials were not displayed or stored in plaintext.',
  );
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'Local administrator bootstrap failed.',
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
