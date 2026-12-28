import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askMfiles, mfilesError } from '../src/main/mfiles.js';
import { factsFrom } from '../src/shared/mfiles.js';

// M-Files itself is not on the build machine: a stand-in with the same calls.
const FAKE = String.raw`
function Obj($h, $m) { $o = [pscustomobject]$h; foreach ($k in $m.Keys) { $o | Add-Member ScriptMethod $k $m[$k] }; $o }
function List { $o = New-Object Collections.ArrayList; ,$o }
$defs = @{ 10 = @('Proje Başlığı', 1, 0); 11 = @('Proje Adı', 1, 0); 12 = @('Müşteri', 9, 50); 13 = @('Teklif Tarihi', 5, 0); 14 = @('İlgili Proje', 9, 190); 15 = @('Rapor Nosu', 1, 0); 100 = @('Class', 9, 1) }
$script:made = List
function Val { Obj @{ t = 0; v = $null; DisplayValue = '' } @{ SetValue = { param($t, $v) $this.t = $t; $this.v = $v; $this.DisplayValue = if ($v -is [datetime]) { $v.ToString('dd.MM.yyyy') } else { [string]$v } } } }
function Coll { $c = Obj @{ items = (List) } @{ Add = { param($i, $x) [void]$this.items.Add($x) } }; $c }
function ObjVer($id) { [pscustomobject]@{ ObjID = [pscustomobject]@{ ID = $id } } }
$vault = [pscustomobject]@{
  ObjectTypeOperations = Obj @{} @{ GetObjectTypes = { @([pscustomobject]@{ ID = 0; NameSingular = 'Doküman' }, [pscustomobject]@{ ID = 190; NameSingular = 'Proje' }) } }
  ClassOperations = Obj @{} @{ GetObjectClasses = { param($t) if ($t -eq 190) { [pscustomobject]@{ ID = 131; Name = 'Test Hizmetleri Proje'; AssociatedPropertyDefs = @(10, 11, 12, 13 | ForEach-Object { [pscustomobject]@{ PropertyDef = $_ } }) } } else { [pscustomobject]@{ ID = 123; Name = 'Rapor'; AssociatedPropertyDefs = @(14, 15 | ForEach-Object { [pscustomobject]@{ PropertyDef = $_ } }) } } } }
  PropertyDefOperations = Obj @{} @{ GetPropertyDef = { param($i) [pscustomobject]@{ Name = $defs[[int]$i][0]; DataType = $defs[[int]$i][1]; ValueList = $defs[[int]$i][2] } } }
  ValueListItemOperations = Obj @{} @{ GetValueListItems = { param($l) @([pscustomobject]@{ ID = 7; Name = 'ACME SAVUNMA A.Ş.' }, [pscustomobject]@{ ID = 8; Name = 'BAŞKA' }) } }
  ObjectSearchOperations = Obj @{} @{ SearchForObjectsByConditions = { param($c, $f, $s) @([pscustomobject]@{ Title = 'P26-1-20-B'; ObjVer = (ObjVer 1) }, [pscustomobject]@{ Title = 'P26-1-2-ACME İş'; ObjVer = (ObjVer 2) }) } }
  ObjectPropertyOperations = Obj @{} @{ GetProperties = { param($v) if ($v.ObjID.ID -eq 9) { $script:made } else { $x = Val; $x.SetValue(1, "nesne $($v.ObjID.ID)"); @([pscustomobject]@{ PropertyDef = 10; Value = $x }) } } }
  ObjectOperations = Obj @{} @{
    GetMFilesURLForObject = { param($o, $v, $s) "m-files://show/$($o.ID)" }
    ShowPrefilledNewObjectWindow = { param($w, $m, $i, $p)
      if ($env:XLOER_FAKE_CANCEL) { return [pscustomobject]@{ Result = 1 } }
      if ($w -eq 0) { throw 'pencere yok' }
      $f = New-Object Windows.Forms.Form; $f.Show(); $seen = $f.Visible -and [Fake.W]::IsWindowVisible($f.Handle); $f.Close()
      $script:made = $p.items
      $x = Val; $x.SetValue(1, "pencere=$seen kip=$m dosya=$($i.files)"); [void]$script:made.Add([pscustomobject]@{ PropertyDef = 15; Value = $x })
      [pscustomobject]@{ Result = 0; ObjVer = (ObjVer 9) } } }
}
Add-Type -Namespace Fake -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);'
function New-Mf($n) {
  switch ($n) {
    'MFilesClientApplication' { Obj @{} @{ GetVaultConnections = { @(Obj @{ Name = 'Kasa' } @{ BindToVault = { param($w, $l, $n) $vault } }) } } }
    'PropertyValue' { [pscustomobject]@{ PropertyDef = 0; Value = (Val) } }
    'SearchCondition' { [pscustomobject]@{ ConditionType = 0; Expression = [pscustomobject]@{ DataStatusValueType = 0; DataPropertyValuePropertyDef = 0 }; TypedValue = (Val) } }
    'ObjectCreationInfo' { Obj @{ files = '' } @{ SetObjectType = { }; SetSourceFiles = { param($f) $this.files = $f.path }; SetSingleFileDocument = { } } }
    'SourceObjectFiles' { Obj @{ path = '' } @{ AddFile = { param($t, $e, $p) $this.path = "$t|$e" } } }
    default { Coll }
  }
}
`;
const base = { vault: '', type: 'Proje', home: 'Test Hizmetleri Proje', title: 'Proje Başlığı', link: 'İlgili Proje' };
const ask = (r) => askMfiles({ ...base, ...r }, { before: FAKE });
const byName = (r) => Object.fromEntries(r.props.map((p) => [p.name, p.value]));
const skip = process.platform !== 'win32';

test('a project is read by its whole code, and only that one', { skip }, async () => {
  assert.deepEqual(await ask({ op: 'state' }), { vaults: ['Kasa'], installed: true });
  const r = await ask({ op: 'read', code: 'P26-1-2' });
  assert.deepEqual([r.id, r.url, byName(r)], [2, 'm-files://show/2', { 'Proje Başlığı': 'nesne 2' }]);
  await assert.rejects(ask({ op: 'read', code: 'P26-9-9' }), /bulunamadı/);
});

test('M-Files’ window opens with what was typed, seen, and nothing guessed', { skip }, async () => {
  const values = [{ name: 'Proje Adı', value: 'ACME Şok' }, { name: 'Müşteri', value: 'acme' }, { name: 'Teklif Tarihi', value: '2026-12-01' }, { name: 'Olmayan', value: 'x' }];
  const r = await ask({ op: 'new', values });
  assert.deepEqual(byName(r), { Class: '131', 'Proje Adı': 'ACME Şok', 'Müşteri': '7', 'Teklif Tarihi': '01.12.2026', 'Rapor Nosu': 'pencere=True kip=0 dosya=' });
  assert.deepEqual((await ask({ op: 'new', values: [{ name: 'Müşteri', value: 'bilinmeyen' }] })).missing, ['Müşteri']);
});

test('a report goes in as a file tied to its project; its number comes back', { skip }, async () => {
  const r = await ask({ op: 'report', class: 'Rapor', code: 'P26-1-2', file: 'C:\\x\\Taslak ş.docx', values: [] });
  assert.deepEqual(byName(r), { Class: '123', 'İlgili Proje': '2', 'Rapor Nosu': 'pencere=True kip=1 dosya=Taslak ş|docx' });
  // The forms' class is not known at first: left for the user, still tied.
  const forms = { op: 'document', like: 'Rapor', code: 'P26-1-2', file: 'C:\\x\\TEST FORMLARI.pdf', values: [] };
  assert.deepEqual(byName(await ask({ ...forms, class: '' })), { 'İlgili Proje': '2', 'Rapor Nosu': 'pencere=True kip=1 dosya=TEST FORMLARI|pdf' });
  assert.equal(byName(await ask({ ...forms, class: 'Kalkmış sınıf' })).Class, undefined);
  assert.equal(byName(await ask({ ...forms, class: 'Rapor' })).Class, '123');
  assert.match(mfilesError('... XLOER:NOCLASS:Rapor'), /“Rapor” sınıfı/);
  assert.deepEqual(factsFrom([{ name: 'Müşteri', value: 'A' }, { name: 'Numune Kabul Tarihi', value: '01.12.2026' }]), { customer: 'A', info: { received: '01.12.2026' } });
});
