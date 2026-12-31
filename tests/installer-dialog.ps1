# Used only by the standalone NSIS probe. Send a command to its specific
# Retry/Cancel dialog, without synthesizing keystrokes or focusing other apps.
if (!('PolkaProbeDialog' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PolkaProbeDialog {
    private delegate bool Visitor(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor callback, IntPtr state);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
    [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr window, int id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr command, IntPtr button);

    private const int Cancel = 2, Retry = 4;
    private static bool Matches(IntPtr window, int process) {
        int owner;
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != process) return false;
        var name = new StringBuilder(32);
        return GetClassName(window, name, name.Capacity) != 0 && name.ToString() == "#32770"
            && GetDlgItem(window, Cancel) != IntPtr.Zero && GetDlgItem(window, Retry) != IntPtr.Zero;
    }
    public static IntPtr Find(int process) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr window, IntPtr state) {
            if (!Matches(window, process)) return true;
            found = window;
            return false;
        }, IntPtr.Zero);
        return found;
    }
    public static bool Answer(int process, IntPtr window, bool retry) {
        int id = retry ? Retry : Cancel;
        return Matches(window, process)
            && PostMessage(window, 0x0111, new IntPtr(id), GetDlgItem(window, id));
    }
}
'@
}

function Invoke-PolkaGuardPrompt([string]$Probe, [int]$Expected, [scriptblock]$BeforeRetry, [switch]$FromPolka) {
    $directory = Split-Path -Parent $Probe
    $mode = if ($FromPolka) { '/FROMPOLKA' } else { '/MANUAL' }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $process = Start-Process -FilePath $Probe -WorkingDirectory $directory -ArgumentList $mode -PassThru
    try {
        do {
            if ($process.HasExited -or $timer.ElapsedMilliseconds -gt 10000) {
                throw 'The owned NSIS probe did not show Retry and Cancel.'
            }
            Start-Sleep -Milliseconds 50
            $dialog = [PolkaProbeDialog]::Find($process.Id)
        } while ($dialog -eq [IntPtr]::Zero)
        if ($FromPolka -and $timer.ElapsedMilliseconds -lt 4500) {
            throw 'The interactive update did not wait for normal shutdown.'
        }
        if ($BeforeRetry) { & $BeforeRetry }
        if ($process.HasExited -or ![PolkaProbeDialog]::Answer($process.Id, $dialog, [bool]$BeforeRetry)) {
            throw 'The NSIS probe changed before the prompt could be answered.'
        }
        if (!$process.WaitForExit(10000) -or $process.ExitCode -ne $Expected) {
            throw "Expected status $Expected from the manual wizard probe."
        }
    } finally {
        if (!$process.HasExited) {
            # Only the temporary NSIS probe created directly above.
            $process.Kill()
            $process.WaitForExit()
        }
        $process.Dispose()
    }
}
