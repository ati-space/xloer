import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStorage } from '../src/main/storage.js';

test('the data of the version before is copied once, unchanged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-'));
  try {
    const file = path.join(dir, 'xloer-data.json');
    const kept = path.join(dir, 'backups', 'surum-oncesi-v2.0.0.json');
    const storage = createStorage(dir);
    storage.keepBeforeUpdate('2.0.0');
    assert.equal(fs.existsSync(kept), false);
    fs.writeFileSync(file, '{"old":1}');
    storage.keepBeforeUpdate('2.0.0');
    fs.writeFileSync(file, '{"new":2}');
    storage.keepBeforeUpdate('2.0.0');
    assert.equal(fs.readFileSync(kept, 'utf8'), '{"old":1}');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
