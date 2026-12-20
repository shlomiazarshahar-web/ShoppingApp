# #14 מכניס את הווידג'ט לפרויקט האנדרואיד (twa). נקרא מ-build-apk.ps1 אחרי "bubblewrap update",
# כי update מייצר מחדש את AndroidManifest.xml ואת LauncherActivity.java ודורס שינויים ידניים.
# המקור של הווידג'ט נשאר כאן, בתיקייה widget. בטוח להרצה חוזרת.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$main = Join-Path (Split-Path $here) 'twa\app\src\main'
$utf8 = New-Object Text.UTF8Encoding $false

# 1. קוד ומשאבים
# robocopy ולא Copy-Item: על כונן הרשת Copy-Item נכשל לפעמים מיד אחרי ש-update יצר מחדש את התיקיות
foreach ($dir in 'java', 'res') {
  & robocopy (Join-Path $here $dir) (Join-Path $main $dir) /E /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "העתקת $dir נכשלה (robocopy $LASTEXITCODE)" }
}
$global:LASTEXITCODE = 0

# 2. AndroidManifest.xml: הרשאות רשת + הרכיבים של הווידג'ט
$mf = Join-Path $main 'AndroidManifest.xml'
$xml = [IO.File]::ReadAllText($mf)
if ($xml -notmatch '#14 widget') {
  $perms = "    <uses-permission android:name=`"android.permission.INTERNET`"/>`n" +
           "    <uses-permission android:name=`"android.permission.ACCESS_NETWORK_STATE`"/>`n`n    <application"
  $xml = ([regex]'\s*<application').Replace($xml, "`n`n" + $perms, 1)
  $parts = [IO.File]::ReadAllText((Join-Path $here 'AndroidManifest-widget.xml'))
  $idx = $xml.LastIndexOf('</application>')
  if ($idx -lt 0) { throw 'לא נמצא </application> ב-AndroidManifest.xml' }
  $xml = $xml.Substring(0, $idx) + $parts + "    " + $xml.Substring($idx)
  [IO.File]::WriteAllText($mf, $xml, $utf8)
}

# 3. LauncherActivity: כל פתיחה של האפליקציה מרעננת את הווידג'טים
$la = Join-Path $main 'java\net\tailf4515f\shopping\LauncherActivity.java'
$src = [IO.File]::ReadAllText($la)
if ($src -notmatch 'ShopWidget\.onAppOpened') {
  $hook = 'super.onCreate(savedInstanceState);' + "`n" +
          '        net.tailf4515f.shopping.widget.ShopWidget.onAppOpened(this); // #14'
  $new = $src.Replace('super.onCreate(savedInstanceState);', $hook)
  if ($new -eq $src) { throw 'לא נמצא super.onCreate ב-LauncherActivity.java' }
  [IO.File]::WriteAllText($la, $new, $utf8)
}
Write-Host '== ווידג''ט הוכנס לפרויקט'
