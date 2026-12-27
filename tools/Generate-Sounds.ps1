# Generates the cute little synthesized sound effects used by DeepSeek Moe.
# Pure PowerShell + .NET (no dependencies). Output: assets/sounds/*.wav (22.05 kHz, 16-bit mono)
param(
    [string]$OutDir = (Join-Path $PSScriptRoot '..\assets\sounds')
)

$ErrorActionPreference = 'Stop'
$sr = 22050

function New-Buffer([double]$seconds) {
    return New-Object 'double[]' ([int]($seconds * $sr))
}

function Add-Note {
    param(
        $Buf, [double]$Start, [double]$Dur, [double]$Freq, [double]$Amp, [double]$Decay,
        [double]$Attack = 0.004, [double]$Glide = 0.0, [double]$Vib = 0.0, [double]$VibRate = 28.0,
        [double]$Harmonic = 0.0
    )
    $n0 = [int]($Start * $sr)
    $n = [int]($Dur * $sr)
    $phase = 0.0
    $twoPi = 2.0 * [Math]::PI
    for ($i = 0; $i -lt $n; $i++) {
        $idx = $n0 + $i
        if ($idx -ge $Buf.Length) { break }
        $t = $i / $sr
        $f = $Freq * (1.0 + $Glide * ($t / $Dur))
        if ($Vib -ne 0.0) { $f = $f * (1.0 + $Vib * [Math]::Sin($twoPi * $VibRate * $t)) }
        $phase += $twoPi * $f / $sr
        $env = [Math]::Min(1.0, $t / $Attack) * [Math]::Exp(-$t / $Decay)
        $remain = $Dur - $t
        if ($remain -lt 0.012) { $env *= [Math]::Max(0.0, $remain / 0.012) }
        $s = [Math]::Sin($phase)
        if ($Harmonic -ne 0.0) { $s += $Harmonic * [Math]::Sin(2.0 * $phase) }
        $Buf[$idx] += $Amp * $env * $s
    }
}

function Add-Noise {
    param($Buf, [double]$Start, [double]$Dur, [double]$Amp, [double]$Decay, $Rng)
    $n0 = [int]($Start * $sr)
    $n = [int]($Dur * $sr)
    $lp = 0.0
    for ($i = 0; $i -lt $n; $i++) {
        $idx = $n0 + $i
        if ($idx -ge $Buf.Length) { break }
        $t = $i / $sr
        $white = $Rng.NextDouble() * 2.0 - 1.0
        $lp = $lp * 0.55 + $white * 0.45
        $env = [Math]::Exp(-$t / $Decay)
        $Buf[$idx] += $Amp * $env * $lp
    }
}

function Save-Wav {
    param($Buf, [string]$Path)
    $peak = 0.0
    foreach ($v in $Buf) { $a = [Math]::Abs($v); if ($a -gt $peak) { $peak = $a } }
    $gain = 1.0
    if ($peak -gt 0.89) { $gain = 0.89 / $peak }

    $count = $Buf.Length
    $dataBytes = $count * 2
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('RIFF'))
    $bw.Write([int32](36 + $dataBytes))
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('WAVE'))
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('fmt '))
    $bw.Write([int32]16)            # PCM chunk size
    $bw.Write([int16]1)             # PCM
    $bw.Write([int16]1)             # mono
    $bw.Write([int32]$sr)           # sample rate
    $bw.Write([int32]($sr * 2))     # byte rate
    $bw.Write([int16]2)             # block align
    $bw.Write([int16]16)            # bits per sample
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('data'))
    $bw.Write([int32]$dataBytes)
    for ($i = 0; $i -lt $count; $i++) {
        $v = $Buf[$i] * $gain
        if ($v -gt 1.0) { $v = 1.0 } elseif ($v -lt -1.0) { $v = -1.0 }
        # tiny fade-in/out to avoid clicks at the file edges
        $bw.Write([int16]($v * 32767.0))
    }
    $bw.Flush()
    [System.IO.File]::WriteAllBytes($Path, $ms.ToArray())
    $bw.Dispose()
    $ms.Dispose()
}

if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
$OutDir = (Resolve-Path $OutDir).Path
$rng = New-Object System.Random(20260)

# --- pop: bubble popping in / button press --------------------------------
$b = New-Buffer 0.16
Add-Note $b 0 0.10 520 0.55 0.035 0.002 0.9 0.0 28 0.15
Save-Wav $b (Join-Path $OutDir 'pop.wav')

# --- sparkle: happy magic arpeggio ----------------------------------------
$b = New-Buffer 0.75
Add-Note $b 0.000 0.34 1046.5 0.36 0.11 0.002 0 0 28 0.35
Add-Note $b 0.055 0.34 1318.5 0.34 0.11 0.002 0 0 28 0.35
Add-Note $b 0.110 0.34 1568.0 0.34 0.11 0.002 0 0 28 0.35
Add-Note $b 0.165 0.40 2093.0 0.36 0.13 0.002 0 0 28 0.30
Add-Note $b 0.230 0.42 4186.0 0.07 0.06 0.002 0 0 28 0.00
Save-Wav $b (Join-Path $OutDir 'sparkle.wav')

# --- heart: soft two-note "boop-beep" -------------------------------------
$b = New-Buffer 0.42
Add-Note $b 0.000 0.14 784.0 0.42 0.065 0.004 0 0 28 0.20
Add-Note $b 0.085 0.24 1174.7 0.42 0.085 0.004 0 0 28 0.20
Save-Wav $b (Join-Path $OutDir 'heart.wav')

# --- giggle: quick bouncy chirps ------------------------------------------
$b = New-Buffer 0.72
$chirps = @(988.0, 1175.0, 1319.0, 1175.0, 1319.0, 1568.0)
for ($i = 0; $i -lt $chirps.Count; $i++) {
    Add-Note $b ($i * 0.085) 0.075 $chirps[$i] 0.32 0.05 0.004 0.16 0.012 32 0.25
}
Save-Wav $b (Join-Path $OutDir 'giggle.wav')

# --- nom: three little chomps ---------------------------------------------
$b = New-Buffer 0.42
foreach ($t in @(0.0, 0.11, 0.22)) {
    Add-Note $b $t 0.085 250.0 0.50 0.03 0.002 -0.35 0 28 0.30
    Add-Noise $b $t 0.055 0.20 0.014 $rng
}
Save-Wav $b (Join-Path $OutDir 'nom.wav')

# --- boing: playful spring -------------------------------------------------
$b = New-Buffer 0.36
Add-Note $b 0 0.27 280.0 0.42 0.10 0.004 1.25 0.03 22 0.25
Save-Wav $b (Join-Path $OutDir 'boing.wav')

# --- chime: focus session complete -----------------------------------------
$b = New-Buffer 1.45
Add-Note $b 0.00 0.75 784.0 0.30 0.30 0.004 0 0 28 0.30
Add-Note $b 0.13 0.75 1046.5 0.30 0.30 0.004 0 0 28 0.30
Add-Note $b 0.26 0.80 1318.5 0.30 0.30 0.004 0 0 28 0.30
Add-Note $b 0.39 0.95 1568.0 0.32 0.34 0.004 0 0 28 0.30
Add-Note $b 0.54 0.85 2093.0 0.14 0.32 0.004 0 0 28 0.00
Save-Wav $b (Join-Path $OutDir 'chime.wav')

# --- sleepy: soft descending "mmh..." ---------------------------------------
$b = New-Buffer 1.15
Add-Note $b 0.00 0.40 659.25 0.28 0.20 0.03 -0.15 0.008 18 0.10
Add-Note $b 0.30 0.34 523.25 0.28 0.18 0.03 -0.08 0.008 18 0.10
Add-Note $b 0.58 0.55 392.0 0.30 0.24 0.04 -0.08 0.010 16 0.10
Save-Wav $b (Join-Path $OutDir 'sleepy.wav')

# --- click: tiny UI tick -----------------------------------------------------
$b = New-Buffer 0.10
Add-Note $b 0.000 0.035 1318.0 0.30 0.008 0.001 0 0 28 0.10
Add-Note $b 0.012 0.045 880.0 0.18 0.012 0.001 0 0 28 0.00
Save-Wav $b (Join-Path $OutDir 'click.wav')

# --- aww: sad little two-note -------------------------------------------------
$b = New-Buffer 0.70
Add-Note $b 0.00 0.24 493.88 0.30 0.12 0.01 0 0.010 24 0.15
Add-Note $b 0.20 0.44 392.0 0.30 0.17 0.01 -0.12 0.010 24 0.15
Save-Wav $b (Join-Path $OutDir 'aww.wav')

# --- yay: cheerful rising triad ------------------------------------------------
$b = New-Buffer 0.72
Add-Note $b 0.00 0.36 523.25 0.34 0.12 0.002 0 0 28 0.30
Add-Note $b 0.07 0.36 659.25 0.34 0.12 0.002 0 0 28 0.30
Add-Note $b 0.14 0.36 783.99 0.34 0.12 0.002 0 0 28 0.30
Add-Note $b 0.21 0.44 1046.5 0.36 0.14 0.002 0 0 28 0.30
Save-Wav $b (Join-Path $OutDir 'yay.wav')

Get-ChildItem $OutDir -Filter *.wav | Sort-Object Name | ForEach-Object {
    '{0,-12} {1,6:N1} KB' -f $_.Name, ($_.Length / 1KB)
}
