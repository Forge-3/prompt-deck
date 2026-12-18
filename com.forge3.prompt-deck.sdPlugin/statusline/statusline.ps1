# Prompt Deck status line for Claude Code on Windows.
# Claude Code passes session JSON on stdin. Only the "rate_limits" object is saved,
# to %LOCALAPPDATA%\PromptDeck, where the Stream Deck plugin reads it.
# The "#1a2b3c" it prints is the start of the session ID. The plugin reads it from the
# screen to know which session runs in which terminal tab.
# Keep this file ASCII: Windows PowerShell 5.1 misreads UTF-8 without a BOM.
$utf8 = New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$text = $reader.ReadToEnd()
$limits = $null
$marker = ''
try {
  $session = $text | ConvertFrom-Json
  $limits = $session.rate_limits
  if ($session.session_id -match '^[0-9a-f]{6}') { $marker = '  ' + [char]27 + '[2m#' + $matches[0] + [char]27 + '[0m' }
} catch { }
if ($limits) {
  try {
    $folder = Join-Path $env:LOCALAPPDATA 'PromptDeck'
    [void][IO.Directory]::CreateDirectory($folder)
    [IO.File]::WriteAllText((Join-Path $folder 'windows.json'), (ConvertTo-Json $limits -Compress -Depth 5), $utf8)
  } catch { }
}

# Keep the status line that was configured before Prompt Deck, in the shell Claude Code
# uses on this machine: Git Bash when installed (it sets MSYSTEM), otherwise PowerShell.
if (Test-Path "$PSScriptRoot\previous.sh") {
  $previous = if ($env:MSYSTEM) { $text | & bash.exe ("$PSScriptRoot\previous.sh" -replace '\\', '/') }
  else { $text | & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\previous.ps1" }
  ($previous -join "`n") + $marker
  exit
}

$parts = @()
if ($limits.five_hour) { $parts += '5h {0}%' -f [Math]::Floor($limits.five_hour.used_percentage) }
if ($limits.seven_day) { $parts += '7d {0}%' -f [Math]::Floor($limits.seven_day.used_percentage) }
($parts -join '  ') + $marker
