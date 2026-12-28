// A Word file to PDF, by the Word on this computer. A copy is converted, so a
// report still open in Word goes as it was last saved and is left alone.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { blocked, isBlocked, runFile } from './blocked.js';

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try { $w = New-Object -ComObject Word.Application } catch { [Console]::Error.Write('NOWORD'); exit 1 }
try {
  $w.Visible = $false
  $w.DisplayAlerts = 0
  $w.AutomationSecurity = 3
  $d = $w.Documents.Open($env:XLOER_DOC, $false, $true, $false)
  $d.Repaginate()
  foreach ($f in $d.Fields) { if ($f.Type -eq 26) { $null = $f.Update() } }
  $d.ExportAsFixedFormat($env:XLOER_PDF, 17)
  $d.Saved = $true
  $d.Close()
} finally { $w.Quit() }
`;

export async function wordToPdf(file, target) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xloer-pdf-'));
  try {
    const doc = path.join(dir, 'rapor.docx');
    const pdf = path.join(dir, 'rapor.pdf');
    await fsp.copyFile(file, doc);
    await new Promise((resolve, reject) => {
      runFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
        { windowsHide: true, timeout: 120000, env: { ...process.env, XLOER_DOC: doc, XLOER_PDF: pdf } },
        (err, _out, stderr) => {
          if (!err) return resolve();
          reject(isBlocked(err) ? blocked('Word') : new Error(stderr.includes('NOWORD') ? 'PDF için bu bilgisayarda Word kurulu olmalı.' : 'Word dosyayı PDF’e çeviremedi. Dosyayı Word’de açıp kontrol et.'));
        },
      );
    });
    await fsp.copyFile(pdf, target).catch((err) => {
      throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? 'PDF şu an açık; kapatıp tekrar dene.' : err.message);
    });
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
