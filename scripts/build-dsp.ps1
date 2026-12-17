param([string]$Compiler='gcc.exe')
$ErrorActionPreference = 'Stop'
$source = 'https://codeload.github.com/xiph/speexdsp/zip/refs/tags/SpeexDSP-1.2.1'
$work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("speex-"+[guid]::NewGuid()))
$zip = Join-Path $work 'source.zip'
Invoke-WebRequest -Uri $source -OutFile $zip
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne 'BE16E16BCBC26875916A8EEDD3B5B46CB93BEF4714C49895A28F8C86B81437CF') { throw 'SpeexDSP source hash mismatch' }
Expand-Archive -LiteralPath $zip -DestinationPath $work
$out = New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot '../app/dsp')
Push-Location (Join-Path $work 'speexdsp-SpeexDSP-1.2.1/libspeexdsp')
try {
  & $Compiler -shared -O3 -s -static-libgcc -DFLOATING_POINT -DUSE_SMALLFT -DEXPORT= -I../include -o (Join-Path $out 'speexdsp.dll') preprocess.c fftwrap.c filterbank.c smallft.c mdf.c
  if ($LASTEXITCODE) { throw 'Failed to compile SpeexDSP' }
  Copy-Item -LiteralPath '../COPYING' -Destination (Join-Path $out 'LICENSE.txt')
} finally { Pop-Location }
