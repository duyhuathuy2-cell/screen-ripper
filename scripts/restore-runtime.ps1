param([Parameter(Mandatory=$true)][string]$PortableZip)
$ErrorActionPreference="Stop"
$root=Split-Path $PSScriptRoot
$zip=(Resolve-Path -LiteralPath $PortableZip).Path
$dir=Join-Path $root "dist/runtime"
if(Test-Path -LiteralPath $dir){throw "dist/runtime already exists, run node scripts/verify-voice.js to check it"}
New-Item -ItemType Directory -Path $dir -Force | Out-Null
tar.exe -xf $zip -C $dir --strip-components 2 resources/runtime
if($LASTEXITCODE){throw "Could not extract resources/runtime"}
node (Join-Path $PSScriptRoot "verify-voice.js")
if($LASTEXITCODE){throw "Runtime integrity check failed"}
