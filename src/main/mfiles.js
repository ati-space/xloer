// Talks to M-Files through its own desktop client on this computer, signed in
// as whoever is signed in there: Xloer never sees a name or a password. New
// objects are made in M-Files' own window, filled in beforehand; nothing is
// created unless the user presses Create there.

import { blocked, isBlocked, runFile } from './blocked.js';

// Replies one line of JSON. New-Mf is the only way it reaches M-Files, so a
// test can put its own in its place.
export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$in = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:XLOER_MF)) | ConvertFrom-Json
if (-not (Get-Command New-Mf -ErrorAction SilentlyContinue)) { function New-Mf($n) { New-Object -ComObject "MFilesAPI.$n" } }
function Reply($o) { [Console]::Out.Write(($o | ConvertTo-Json -Depth 6 -Compress)); exit 0 }
function Fail($m) { [Console]::Error.Write("XLOER:$m"); exit 1 }

try { $app = New-Mf 'MFilesClientApplication' } catch { if ($in.op -eq 'state') { Reply @{ installed = $false; vaults = @() } } else { Fail 'NOMF' } }
$cons = @(foreach ($c in $app.GetVaultConnections()) { $c })
if ($in.op -eq 'state') { Reply @{ installed = $true; vaults = @($cons | ForEach-Object { $_.Name }) } }

$con = if ($in.vault) { $cons | Where-Object { $_.Name -eq $in.vault } | Select-Object -First 1 } elseif ($cons.Count -eq 1) { $cons[0] }
if (-not $con) { Fail 'NOVAULT' }
# M-Files asks for the sign-in itself when there is none.
$vault = $con.BindToVault(0, $true, $true)
if (-not $vault) { Fail 'NOLOGIN' }

$type = $null
foreach ($t in $vault.ObjectTypeOperations.GetObjectTypes()) { if ($t.NameSingular -eq $in.type) { $type = $t; break } }
if (-not $type) { Fail 'NOTYPE' }
$propName = @{}
$propType = @{}
$propList = @{}
function Read-Def($id) {
  if (-not $propName.ContainsKey($id)) {
    $d = $vault.PropertyDefOperations.GetPropertyDef($id)
    $propName[$id] = $d.Name; $propType[$id] = [int]$d.DataType; $propList[$id] = [int]$d.ValueList
  }
}
# The class and its own fields by name; other classes may have fields named alike.
function Read-Class($typeId, $name, [switch]$try) {
  foreach ($k in $vault.ClassOperations.GetObjectClasses($typeId)) {
    if ($k.Name -ne $name) { continue }
    $ids = @{}
    foreach ($a in $k.AssociatedPropertyDefs) { $id = [int]$a.PropertyDef; Read-Def $id; if (-not $ids.ContainsKey($propName[$id])) { $ids[$propName[$id]] = $id } }
    return @{ id = [int]$k.ID; ids = $ids }
  }
  if ($try) { return $null }
  Fail "NOCLASS:$name"
}
function New-Value($id, $dataType, $value) {
  $v = New-Mf 'PropertyValue'
  $v.PropertyDef = $id
  $v.Value.SetValue($dataType, $value)
  return $v
}
function Read-Card($objVer) {
  $out = @()
  foreach ($p in $vault.ObjectPropertyOperations.GetProperties($objVer)) {
    $id = [int]$p.PropertyDef
    Read-Def $id
    $text = [string]$p.Value.DisplayValue
    if ($text) { $out += @{ id = $id; name = $propName[$id]; value = $text } }
  }
  $url = ''
  try { $url = [string]$vault.ObjectOperations.GetMFilesURLForObject($objVer.ObjID, -1, $false) } catch {}
  return @{ id = [int]$objVer.ObjID.ID; url = $url; props = $out }
}
function Add-Condition($to, $kind, $def, $dataType, $value) {
  $c = New-Mf 'SearchCondition'
  if ($kind -eq 'status') { $c.ConditionType = 1; $c.Expression.DataStatusValueType = $def }
  else { $c.ConditionType = $kind; $c.Expression.DataPropertyValuePropertyDef = $def }
  $c.TypedValue.SetValue($dataType, $value)
  $to.Add(-1, $c)
}
# Projects whose title starts with the code, and only that code.
function Find-Project($code) {
  $class = Read-Class $type.ID $in.home
  $conds = New-Mf 'SearchConditions'
  Add-Condition $conds 'status' 6 9 ([int]$type.ID)
  Add-Condition $conds 'status' 5 8 $false
  Add-Condition $conds 9 $class.ids[$in.title] 1 $code
  $found = @()
  foreach ($r in $vault.ObjectSearchOperations.SearchForObjectsByConditions($conds, 0, $false)) {
    if ([string]$r.Title -match ('^' + [regex]::Escape($code) + '(\D|$)')) { $found += $r }
  }
  return ,$found
}

if ($in.op -eq 'read') {
  $found = Find-Project $in.code
  if ($found.Count -eq 0) { Fail 'NOTFOUND' }
  Reply (Read-Card $found[0].ObjVer)
}

$info = New-Mf 'ObjectCreationInfo'
$values = New-Mf 'PropertyValues'
$mode = 0
$missing = @()
if ($in.op -eq 'new') {
  $class = Read-Class $type.ID $in.home
  $info.SetObjectType([int]$type.ID, $false)
} elseif ($in.op -in 'report', 'document') {
  # A document whose class is not known yet: chosen in M-Files' window, and
  # the tie to the project taken from a class that has it.
  if ($in.op -eq 'report') { $class = Read-Class 0 $in.class } else {
    $class = if ($in.class) { Read-Class 0 $in.class -try }
    if (-not $class) { $class = @{ id = $null; ids = (Read-Class 0 $in.like).ids } }
  }
  $found = Find-Project $in.code
  if ($found.Count -eq 0) { Fail 'NOTFOUND' }
  $info.SetObjectType(0, $false)
  $files = New-Mf 'SourceObjectFiles'
  $files.AddFile([IO.Path]::GetFileNameWithoutExtension($in.file), [IO.Path]::GetExtension($in.file).TrimStart('.'), $in.file)
  $info.SetSourceFiles($files)
  $info.SetSingleFileDocument($true, $false)
  $mode = 1
} else { Fail 'BADOP' }

if ($null -ne $class.id) { $values.Add(-1, (New-Value 100 9 $class.id)) }
if ($in.op -ne 'new' -and $class.ids.ContainsKey($in.link)) { $values.Add(-1, (New-Value $class.ids[$in.link] 9 ([int]$found[0].ObjVer.ObjID.ID))) }
foreach ($f in $in.values) {
  if (-not $f.value -or -not $class.ids.ContainsKey($f.name)) { continue }
  $id = $class.ids[$f.name]
  switch ($propType[$id]) {
    1 { $values.Add(-1, (New-Value $id 1 ([string]$f.value))) }
    13 { $values.Add(-1, (New-Value $id 13 ([string]$f.value))) }
    5 { $values.Add(-1, (New-Value $id 5 ([datetime]::ParseExact($f.value, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)))) }
    9 {
      # Only one that is certainly meant; else the user picks it in M-Files.
      $items = @(foreach ($x in $vault.ValueListItemOperations.GetValueListItems($propList[$id])) { $x })
      $tr = [Globalization.CultureInfo]::GetCultureInfo('tr-TR')
      $want = $f.value.Trim().ToUpper($tr)
      $hit = @($items | Where-Object { $_.Name.Trim().ToUpper($tr) -eq $want })
      if ($hit.Count -ne 1) { $hit = @($items | Where-Object { $_.Name.Trim().ToUpper($tr).StartsWith("$want ") }) }
      if ($hit.Count -eq 1) { $values.Add(-1, (New-Value $id 9 ([int]$hit[0].ID))) } else { $missing += $f.name }
    }
  }
}
# This process starts hidden, and Windows hides the first window of such a one:
# that is one of our own, off the screen. The other keeps M-Files' in front.
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object Windows.Forms.Form -Property @{ FormBorderStyle = 'None'; ShowInTaskbar = $false; Opacity = 0; TopMost = $true; StartPosition = 'CenterScreen'; Width = 1; Height = 1 }
$first = New-Object Windows.Forms.Form -Property @{ StartPosition = 'Manual'; Left = -32000; Top = -32000 }
$first.Show(); $first.Close()
$owner.Show(); $owner.Activate()
$r = $vault.ObjectOperations.ShowPrefilledNewObjectWindow($owner.Handle.ToInt64(), $mode, $info, $values)
$owner.Close()
if ([int]$r.Result -ne 0) { Reply @{ cancelled = $true } }
$card = Read-Card $r.ObjVer
$card.missing = $missing
Reply $card
`;

const MESSAGES = {
  NOMF: 'Bu bilgisayarda M-Files kurulu değil.',
  NOVAULT: 'Kullanılacak M-Files kasası bulunamadı. Ayarlar › Projeler’den kasayı seç.',
  NOLOGIN: 'M-Files oturumu açılmadı.',
  NOTYPE: 'M-Files’ta “Proje” türü bulunamadı.',
  NOTFOUND: 'M-Files’ta bu koda sahip proje bulunamadı.',
};

export function mfilesError(stderr) {
  const m = /XLOER:(\w+)(?::(.*))?/.exec(stderr);
  if (m?.[1] === 'NOCLASS') return `M-Files’ta “${m[2]}” sınıfı bulunamadı.`;
  return MESSAGES[m?.[1]] ?? 'M-Files isteği tamamlayamadı. M-Files’ı açıp oturumunu kontrol et.';
}

// before: script put in front (tests). wait: ms; a window may stay open long.
export function askMfiles(request, { before = '', wait = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    runFile(
      'powershell.exe',
      // The script goes in by the environment: it is longer than a command line may be.
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Sta', '-Command', 'Invoke-Expression $env:XLOER_MF_SCRIPT'],
      { windowsHide: true, timeout: wait, maxBuffer: 8e6, env: { ...process.env, XLOER_MF: Buffer.from(JSON.stringify(request)).toString('base64'), XLOER_MF_SCRIPT: before + SCRIPT } },
      (err, out, stderr) => {
        if (isBlocked(err)) return reject(blocked('M-Files'));
        if (err) return reject(Object.assign(new Error(err.killed ? 'M-Files yanıt vermedi.' : mfilesError(stderr)), { detail: stderr }));
        try {
          resolve(JSON.parse(out));
        } catch {
          reject(new Error(mfilesError('')));
        }
      },
    );
  });
}
