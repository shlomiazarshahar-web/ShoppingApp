# בונה APK חתום לאפליקציה "רשימת קניות" עם Bubblewrap.
# הסיסמאות נקראות בזמן ריצה מ-signing-key-info.txt ולא נשמרות בשום מקום.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$twa  = Join-Path $root 'twa'
$bw   = Join-Path $env:USERPROFILE '.bubblewrap'
$cfg  = Get-Content (Join-Path $bw 'config.json') -Raw | ConvertFrom-Json
$env:JAVA_HOME = $cfg.jdkPath
$env:ANDROID_HOME = $cfg.androidSdkPath
$env:PATH = "$($cfg.jdkPath)\bin;$env:APPDATA\npm;$env:PATH"
Remove-Item Env:NoDefaultCurrentDirectoryInExePath -ErrorAction SilentlyContinue  # אחרת gradlew.bat לא נמצא
$start = Get-Date

$info = Get-Content (Join-Path $root 'signing-key-info.txt') -Encoding UTF8
function Get-Field($label) {
  $line = $info | Where-Object { $_ -like "$($label):*" } | Select-Object -First 1
  if (-not $line) { throw "חסר '$label' בקובץ signing-key-info.txt" }
  return $line.Substring($label.Length + 1).Trim()
}
$env:BUBBLEWRAP_KEYSTORE_PASSWORD = Get-Field 'Key store password'
$env:BUBBLEWRAP_KEY_PASSWORD      = Get-Field 'Key password'

Set-Location $twa
$manifestPath = Join-Path $twa 'twa-manifest.json'
$m = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$parts = $m.appVersionName.Split('.')
$parts[-1] = [string]([int]$parts[-1] + 1)
$newName = $parts -join '.'
$newCode = [int]$m.appVersionCode + 1
Write-Host "גרסה נוכחית: $($m.appVersionName) ($($m.appVersionCode))  ->  חדשה: $newName ($newCode)"

Write-Host '== מושך שינויים מה-manifest של האתר'
& bubblewrap merge --skipVersionUpgrade --ignore short_name --ignore shortcuts
if ($LASTEXITCODE) { throw 'bubblewrap merge נכשל' }
# כתובת הפתיחה נושאת את ה-versionCode, כך שהאפליקציה יודעת איזו גרסה מותקנת (static/apk-update.js).
# אחרי merge, כי merge מחזיר את start_url של האתר
$raw = [IO.File]::ReadAllText($manifestPath)
$raw = [regex]::Replace($raw, '"startUrl":\s*"[^"]*"', "`"startUrl`": `"/?apk=$newCode`"")
[IO.File]::WriteAllText($manifestPath, $raw, (New-Object Text.UTF8Encoding $false))
Write-Host '== מעדכן את הפרויקט ומעלה גרסה'
& bubblewrap update --appVersionName $newName
if ($LASTEXITCODE) { throw 'bubblewrap update נכשל' }
# #14: update מייצר מחדש את הפרויקט, אז הווידג'ט (מתיקיית widget) נכנס אחריו בכל בנייה
& (Join-Path $root 'widget\inject-widget.ps1')
Write-Host '== בונה וחותם'
& bubblewrap build
if ($LASTEXITCODE) { throw 'bubblewrap build נכשל' }

$apk = Join-Path $root "shopping-$newName.apk"
$aab = Join-Path $root "shopping-$newName.aab"
Copy-Item (Join-Path $twa 'app-release-signed.apk') $apk -Force
Copy-Item (Join-Path $twa 'app-release-bundle.aab') $aab -Force
# עותק לתיקיית הנתונים של האפליקציה, משם הוא מוגש בקישור ההורדה (מחליף את הקודם)
$dl = Join-Path (Split-Path $root) 'ShoppingApp\data\apk'
New-Item -ItemType Directory -Force $dl | Out-Null
Copy-Item $apk (Join-Path $dl 'shopping.apk.tmp') -Force
Move-Item (Join-Path $dl 'shopping.apk.tmp') (Join-Path $dl 'shopping.apk') -Force
# הגרסה שהשרת מציג ב-/api/app-version. אחרי ה-APK, כדי שהאפליקציה לא תציע גרסה שעוד לא הועתקה
$ver = @{ code = $newCode; name = $newName; built = (Get-Date).ToString('s') } | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $dl 'version.json.tmp'), $ver, (New-Object Text.UTF8Encoding $false))
Move-Item (Join-Path $dl 'version.json.tmp') (Join-Path $dl 'version.json') -Force

$bt = Get-ChildItem (Join-Path $cfg.androidSdkPath 'build-tools') | Sort-Object Name | Select-Object -Last 1
$cert = & (Join-Path $bt.FullName 'apksigner.bat') verify --print-certs $apk 2>$null | Select-String 'SHA-256'
$secs = [int]((Get-Date) - $start).TotalSeconds
Write-Host ''
Write-Host "מוכן: $apk"
Write-Host "גרסה: $newName (versionCode $newCode)   זמן: $secs שניות"
Write-Host "חתימה: $cert"
Write-Host ''
Write-Host 'להורדה ישירה בטלפון:'
Write-Host 'https://shopping.tailf4515f.ts.net/download/shopping.apk'