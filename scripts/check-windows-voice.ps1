param([string]$Bundle='dist/voice/win-unpacked',[int]$Rounds=1)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$clips = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("opensky-speech-"+[guid]::NewGuid()))
$commands=@{dictate='帮我输入你好世界'; enter='按回车键'; scroll='向下滚动'; click='帮我点一下搜索按钮'; here='点击这里'; double='双击这里'; right='右击这里'; cancel='不要点击这里'; close='关闭这个页面'; end='停止监听'}
try {
    foreach ($name in $commands.Keys) {
        $voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
        try {
            $voice.SelectVoice('Microsoft Huihui Desktop')
            $voice.SetOutputToWaveFile((Join-Path $clips.FullName "$name.wav"),[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,16,1))
            $voice.Speak($commands[$name])
        } finally { $voice.Dispose() }
    }
    for ($i=1;$i -le $Rounds;$i++) {
        $result = node scripts/start.js scripts/check-windows-voice.js $Bundle $clips.FullName
        $result
        if ($LASTEXITCODE -ne 0 -or $result -notcontains 'PASS') { throw "Failed round $i" }
    }
} finally {
    foreach ($name in $commands.Keys) {
        $file=Join-Path $clips.FullName "$name.wav"
        if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
    }
    [System.IO.Directory]::Delete($clips.FullName)
}
