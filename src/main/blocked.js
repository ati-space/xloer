// Starts a helper program. A computer's security software may refuse that:
// told as such, since trying again does not help.

import { execFile } from 'node:child_process';

export const isBlocked = (err) => err?.code === 'EPERM' || err?.code === 'EACCES';
export const blocked = (what) => Object.assign(new Error(`Bu bilgisayarın güvenlik yazılımı, Xloer’in ${what} ile çalışmasını engelledi. İzin için BT’ye başvurmak gerekir.`), { code: 'BLOCKED' });

// execFile that tells every refusal to its callback; Node throws some.
export function runFile(file, args, options, done) {
  try {
    execFile(file, args, options, done);
  } catch (err) {
    done(err, '', '');
  }
}
