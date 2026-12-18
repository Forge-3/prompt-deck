# Long-running helper. Reads one JSON request per line on stdin, writes one JSON reply per line.
# No network access. Types only into a visible, empty Claude Code prompt, one line at a time,
# and holds the space bar there for dictation.
# Keep this file ASCII: Windows PowerShell 5.1 misreads UTF-8 without a BOM.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding $false
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Native {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = flags; return i;
  }
  static bool Send(params INPUT[] inputs) {
    return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) == inputs.Length;
  }
  public static bool TypeText(string s) {
    INPUT[] a = new INPUT[s.Length * 2];
    for (int i = 0; i < s.Length; i++) { a[2 * i] = Key(0, s[i], 4); a[2 * i + 1] = Key(0, s[i], 6); }
    return Send(a);
  }
  // Presses the keys in order and releases them in reverse order.
  public static bool Chord(params ushort[] keys) {
    INPUT[] a = new INPUT[keys.Length * 2];
    for (int i = 0; i < keys.Length; i++) {
      ushort scan = (ushort)MapVirtualKey(keys[i], 0);
      a[i] = Key(keys[i], scan, 0);
      a[a.Length - 1 - i] = Key(keys[i], scan, 2);
    }
    return Send(a);
  }
  // Holds a key down the way a keyboard does, by repeating it, until HoldStop.
  // Stops by itself when another window comes to the front, so that nothing is typed there.
  static volatile bool holding;
  static System.Threading.Thread holder;
  public static bool Holding { get { return holding; } }
  public static bool HoldStart(ushort vk, IntPtr window) {
    HoldStop();
    ushort scan = (ushort)MapVirtualKey(vk, 0);
    if (!Send(Key(vk, scan, 0))) return false;
    holding = true;
    holder = new System.Threading.Thread(() => {
      DateTime end = DateTime.UtcNow.AddMinutes(10);
      while (holding && DateTime.UtcNow < end) {
        System.Threading.Thread.Sleep(30);
        if (!holding || GetForegroundWindow() != window || !Send(Key(vk, scan, 0))) break;
      }
      holding = false;
      Send(Key(vk, scan, 2));
    });
    holder.IsBackground = true;
    holder.Start();
    return true;
  }
  public static void HoldStop() {
    holding = false;
    if (holder != null) holder.Join();
    holder = null;
  }
  public static bool Activate(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    for (int i = 0; i < 60; i++) {
      if (GetForegroundWindow() == h) return true;
      if (i % 15 == 0) {
        // An empty mouse event makes Windows treat this process as the last input source,
        // which is what allows a background process to change the foreground window.
        // Repeated, because real input at the same moment takes that right away again.
        Send(new INPUT());
        SetForegroundWindow(h);
      }
      System.Threading.Thread.Sleep(20);
    }
    return false;
  }
}
'@

$AE = [Windows.Automation.AutomationElement]
$Scope = [Windows.Automation.TreeScope]
$isTerminal = New-Object Windows.Automation.PropertyCondition($AE::ClassNameProperty, 'CASCADIA_HOSTING_WINDOW_CLASS')
$isTab = New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem)
$isControl = New-Object Windows.Automation.PropertyCondition($AE::ClassNameProperty, 'TermControl')
$selection = [Windows.Automation.SelectionItemPattern]::Pattern
$textPattern = [Windows.Automation.TextPattern]::Pattern
$arrows = @([char]0x276F, [char]'>')
$rule = [string][char]0x2500 * 3
$result = [string][char]0x23BF
$listening = 'listening' + [char]0x2026
$endpoint = [Windows.Automation.Text.TextPatternRangeEndpoint]
$shortcuts = @{
  interrupt = @(0x1B); mode = @(0x10, 0x09); todos = @(0x11, 0x54)
  background = @(0x11, 0x42); stash = @(0x11, 0x53); model = @(0x12, 0x50)
}

function Get-Tabs {
  $z = 0
  foreach ($w in $AE::RootElement.FindAll($Scope::Children, $isTerminal)) {
    try {
      $hwnd = $w.Current.NativeWindowHandle
      $n = 0
      foreach ($t in $w.FindAll($Scope::Descendants, $isTab)) {
        [pscustomobject]@{
          id = ($t.GetRuntimeId() -join '.'); name = $t.Current.Name; hwnd = $hwnd; z = $z; n = $n
          selected = $t.GetCurrentPattern($selection).Current.IsSelected; window = $w; element = $t
        }
        $n++
      }
    } catch { } # the window closed while it was being read
    $z++
  }
}

# Adds what the screen of the open tab tells: is Claude Code there, is it working, which session is it.
function Add-Screen($tab) {
  try {
    $controls = @($tab.window.FindAll($Scope::Descendants, $isControl))
    $control = $controls | Where-Object { $_.Current.HasKeyboardFocus } | Select-Object -First 1
    if (-not $control) { $control = $controls[0] }
    $lines = @(Get-Lines $control)
    $end = $lines.Count - 1
    while ($end -ge 0 -and -not $lines[$end].StartsWith($rule)) { $end-- }
    if ($end -lt 1) { return }
    # Everything below the last rule is the status line and the footer.
    $footer = ($lines[$end..($lines.Count - 1)] | Select-Object -Skip 1) -join "`n"
    $claude = $null -ne (Get-Prompt $control)
    if ($footer -cmatch '#([0-9a-f]{6})\b') { $tab | Add-Member marker $matches[1]; $claude = $true }
    $tab | Add-Member claude $claude
    $tab | Add-Member busy ($footer.Contains('esc to interrupt'))
  } catch { }
}

function Find-Tab($request) {
  $tabs = @(Get-Tabs)
  $hit = $null
  if ($request.id) { $hit = $tabs | Where-Object { $_.id -eq $request.id } | Select-Object -First 1 }
  elseif ($request.name) { $hit = $tabs | Where-Object { $_.name -eq $request.name } | Select-Object -First 1 }
  else { $hit = $tabs | Where-Object { $_.selected } | Sort-Object z | Select-Object -First 1 }
  if (-not $hit) { throw 'no-tab' }
  $hit
}

function Show-Tab($tab) {
  if (-not [Native]::Activate([IntPtr]$tab.hwnd)) { throw 'no-focus' }
  $pattern = $tab.element.GetCurrentPattern($selection)
  $switched = -not $pattern.Current.IsSelected
  if ($switched) { $pattern.Select() }
  for ($i = 0; $i -lt 50; $i++) {
    if ($pattern.Current.IsSelected) {
      $controls = @($tab.window.FindAll($Scope::Descendants, $isControl))
      # With split panes keep whichever pane already has the focus.
      $control = $controls | Where-Object { $_.Current.HasKeyboardFocus } | Select-Object -First 1
      if ($control) {
        # Windows Terminal reports the focus a moment before keys really go to the new tab.
        if ($switched) { Start-Sleep -Milliseconds 100 }
        return $control
      }
      if ($controls.Count -gt 0 -and $i % 5 -eq 0) { try { $controls[0].SetFocus() } catch { } }
    }
    Start-Sleep -Milliseconds 20
  }
  throw 'no-focus'
}

function Get-Lines($control) {
  $script:visible = $control.GetCurrentPattern($textPattern).GetVisibleRanges()
  (($visible | ForEach-Object { $_.GetText(-1) }) -join "`n") -split "`r?`n"
}

# Returns the text in Claude Code's input box, or $null when no such box is on screen.
function Get-Prompt($control) {
  $lines = @(Get-Lines $control)
  for ($i = $lines.Count - 2; $i -ge 1; $i--) {
    if ($lines[$i].Length -gt 0 -and $arrows -contains $lines[$i][0] -and $lines[$i - 1].StartsWith($rule)) {
      $text = $lines[$i].Substring(1)
      for ($k = $i + 1; $k -lt $lines.Count -and -not $lines[$k].StartsWith($rule); $k++) { $text += "`n" + $lines[$k] }
      $script:promptLine = $lines[$i].TrimEnd()
      return $text.Trim()
    }
  }
  $null
}

function Get-Contrast($character) {
  $sum = { param($c) ($c -band 255) + (($c -shr 8) -band 255) + (($c -shr 16) -band 255) }
  $text = & $sum $character.GetAttributeValue([Windows.Automation.TextPattern]::ForegroundColorAttribute)
  $back = & $sum $character.GetAttributeValue([Windows.Automation.TextPattern]::BackgroundColorAttribute)
  [Math]::Abs($text - $back)
}

# Claude Code shows example prompts and suggestions as dimmed text in an empty input box.
# Typed text is never dimmer than the arrow in front of it.
function Test-Suggestion {
  try {
    foreach ($range in $visible) {
      $line = $range.FindText($promptLine, $true, $false)
      if (-not $line) { continue }
      $first = $line.Clone()
      $first.MoveEndpointByRange($endpoint::End, $first, $endpoint::Start)
      $first.ExpandToEnclosingUnit([Windows.Automation.Text.TextUnit]::Character)
      $last = $first.Clone()
      [void]$last.Move([Windows.Automation.Text.TextUnit]::Character, $promptLine.Length - 1)
      return (Get-Contrast $last) -lt 0.8 * (Get-Contrast $first)
    }
  } catch { }
  $false
}

function Assert-Target($tab, $control) {
  if ([Native]::GetForegroundWindow() -ne [IntPtr]$tab.hwnd -or
      -not $tab.element.GetCurrentPattern($selection).Current.IsSelected -or
      -not $control.Current.HasKeyboardFocus) { throw 'no-focus' }
}

function Open-Prompt($request) {
  $tab = Find-Tab $request
  $control = Show-Tab $tab
  # A tab that was just selected may need a moment to draw its content.
  for ($i = 0; $i -lt 10; $i++) {
    $prompt = Get-Prompt $control
    if ($null -ne $prompt) { break }
    Start-Sleep -Milliseconds 50
  }
  if ($null -eq $prompt) { throw 'no-claude' }
  $tab, $control, $prompt
}

function Send-Text($request) {
  $text = [string]$request.text
  if ($text.Length -lt 1 -or $text.Length -gt 300 -or $text -match '\p{C}') { throw 'bad-text' }
  $tab, $control, $prompt = Open-Prompt $request
  if ($prompt -ne '' -and -not (Test-Suggestion)) { throw 'draft' }
  Assert-Target $tab $control
  for ($i = 0; $i -lt $text.Length; $i += 30) {
    if (-not [Native]::TypeText($text.Substring($i, [Math]::Min(30, $text.Length - $i)))) { throw 'blocked' }
    Start-Sleep -Milliseconds 15
  }
  # Press Enter only after the prompt shows exactly the text that was typed.
  # Whitespace is ignored because long text wraps.
  $expected = $text -replace '\s'
  $shown = ''
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 50
    $shown = [string](Get-Prompt $control) -replace '\s'
    if ($shown -ceq $expected) {
      Assert-Target $tab $control
      $before = @(Get-Results $control $text).Count
      if (-not [Native]::Chord(0x0D)) { throw 'blocked' }
      $reply.id = $tab.id
      if ($request.wait) { $reply.result = Wait-Result $control $text $before }
      return
    }
  }
  if ($shown.Contains($expected)) {
    # There was other text after all: take back what was typed and leave the rest.
    Assert-Target $tab $control
    for ($i = 0; $i -lt $text.Length; $i++) { [void][Native]::Chord(0x08) }
    throw 'draft'
  }
  throw 'not-echoed'
}

# Claude Code prints the outcome of a command below it. Returns every outcome of this command on screen.
function Get-Results($control, $text) {
  $lines = @(Get-Lines $control)
  for ($k = 0; $k -lt $lines.Count - 1; $k++) {
    if ($lines[$k].Length -gt 0 -and $arrows -contains $lines[$k][0] -and $lines[$k].Substring(1).Trim() -ceq $text -and
        $lines[$k + 1].TrimStart().StartsWith($result)) { $lines[$k + 1].Trim().Substring(1).Trim() }
  }
}

# Returns $null when no new outcome shows up in time, for example because Claude is busy.
function Wait-Result($control, $text, $before) {
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 50
    $results = @(Get-Results $control $text)
    if ($results.Count -gt $before) { return $results[-1] }
  }
  $null
}

function Send-Shortcut($request) {
  $keys = $shortcuts[[string]$request.shortcut]
  if (-not $keys) { throw 'bad-text' }
  $tab, $control, $prompt = Open-Prompt $request
  Assert-Target $tab $control
  if (-not [Native]::Chord([uint16[]]$keys)) { throw 'blocked' }
  $reply.id = $tab.id
}

# Push-to-talk: Claude Code records while the space bar is held. Reports whether it says so on screen.
function Start-Dictation($request) {
  $tab, $control, $prompt = Open-Prompt $request
  Assert-Target $tab $control
  if (-not [Native]::HoldStart(0x20, [IntPtr]$tab.hwnd)) { throw 'blocked' }
  $reply.id = $tab.id
  $reply.listening = $false
  for ($i = 0; $i -lt 30 -and [Native]::Holding; $i++) {
    Start-Sleep -Milliseconds 50
    if ((Get-Lines $control) -cmatch $listening) { $reply.listening = $true; return }
  }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $reply = @{ rid = $null }
  try {
    $request = $line | ConvertFrom-Json
    $reply.rid = $request.rid
    switch ($request.cmd) {
      'list' {
        # Sorted by window handle so that keys do not jump around when the focus changes.
        $tabs = @(Get-Tabs | Sort-Object hwnd, n)
        foreach ($tab in $tabs) { if ($tab.selected) { Add-Screen $tab } }
        $reply.holding = [Native]::Holding
        $reply.tabs = @($tabs | Select-Object id, name, selected, z, marker, claude, busy)
      }
      'focus' { $tab = Find-Tab $request; [void](Show-Tab $tab); $reply.id = $tab.id }
      'type' { Send-Text $request }
      'shortcut' { Send-Shortcut $request }
      'hold' { Start-Dictation $request }
      'release' { [Native]::HoldStop() }
      default { throw 'bad-cmd' }
    }
  } catch { $reply.error = $_.Exception.Message }
  [Console]::Out.WriteLine((ConvertTo-Json $reply -Compress -Depth 4))
}
[Native]::HoldStop()
