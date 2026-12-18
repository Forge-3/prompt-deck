# Long-running helper. Reads one JSON request per line on stdin, writes one JSON reply per line.
# No network access. Types only "/voice <allowlisted word>", and only into a verified Claude prompt.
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
  public static bool Enter() { return Send(Key(0x0D, 0x1C, 0), Key(0x0D, 0x1C, 2)); }
  public static bool Activate(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    if (GetForegroundWindow() == h) return true;
    // An empty mouse event makes Windows treat this process as the last input source,
    // which is what allows a background process to change the foreground window.
    Send(new INPUT());
    SetForegroundWindow(h);
    for (int i = 0; i < 25; i++) {
      if (GetForegroundWindow() == h) return true;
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
  if (-not $pattern.Current.IsSelected) { $pattern.Select() }
  for ($i = 0; $i -lt 25; $i++) {
    if ($pattern.Current.IsSelected) {
      $controls = @($tab.window.FindAll($Scope::Descendants, $isControl))
      # With split panes keep whichever pane already has the focus.
      $control = $controls | Where-Object { $_.Current.HasKeyboardFocus } | Select-Object -First 1
      if ($control) { return $control }
      if ($controls.Count -gt 0) { try { $controls[0].SetFocus() } catch { } }
    }
    Start-Sleep -Milliseconds 20
  }
  throw 'no-focus'
}

# Returns the text in Claude Code's input box, or $null when no such box is on screen.
function Get-Prompt($control) {
  $ranges = $control.GetCurrentPattern($textPattern).GetVisibleRanges()
  $lines = (($ranges | ForEach-Object { $_.GetText(-1) }) -join "`n") -split "`r?`n"
  for ($i = $lines.Count - 2; $i -ge 1; $i--) {
    if ($lines[$i].Length -gt 0 -and $arrows -contains $lines[$i][0] -and $lines[$i - 1].StartsWith($rule)) {
      $text = $lines[$i].Substring(1).Trim()
      if (-not $lines[$i + 1].StartsWith($rule)) { $text += "`n" + $lines[$i + 1].Trim() }
      return $text
    }
  }
  $null
}

function Assert-Target($tab, $control) {
  if ([Native]::GetForegroundWindow() -ne [IntPtr]$tab.hwnd -or
      -not $tab.element.GetCurrentPattern($selection).Current.IsSelected -or
      -not $control.Current.HasKeyboardFocus) { throw 'no-focus' }
}

function Send-Voice($request) {
  if (@('call', 'hangup', 'mute', 'unmute') -cnotcontains $request.word) { throw 'bad-word' }
  $command = '/voice ' + $request.word
  $tab = Find-Tab $request
  $control = Show-Tab $tab
  $prompt = Get-Prompt $control
  if ($null -eq $prompt) { throw 'no-claude' }
  if ($prompt -ne '' -and -not $prompt.StartsWith('Try "')) { throw 'draft' }
  Assert-Target $tab $control
  if (-not [Native]::TypeText($command)) { throw 'blocked' }
  # Press Enter only after the terminal shows exactly the command that was typed.
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 50
    if ((Get-Prompt $control) -ceq $command) {
      Assert-Target $tab $control
      if (-not [Native]::Enter()) { throw 'blocked' }
      return $tab.id
    }
  }
  throw 'not-echoed'
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $reply = @{ rid = $null }
  try {
    $request = $line | ConvertFrom-Json
    $reply.rid = $request.rid
    switch ($request.cmd) {
      'list' {
        # Sorted by window handle so that keys do not jump around when the focus changes.
        $reply.tabs = @(Get-Tabs | Sort-Object hwnd, n | Select-Object id, name, selected, z)
      }
      'focus' { $tab = Find-Tab $request; [void](Show-Tab $tab); $reply.id = $tab.id }
      'voice' { $reply.id = Send-Voice $request }
      default { throw 'bad-cmd' }
    }
  } catch { $reply.error = $_.Exception.Message }
  [Console]::Out.WriteLine((ConvertTo-Json $reply -Compress -Depth 4))
}
