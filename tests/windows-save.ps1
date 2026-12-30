# Scope every lookup to the test process and the selected disposable profile.
param([int]$TestProcess, [string]$Destination, [switch]$FolderPicker)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'results')).Path
$folder = (Resolve-Path -LiteralPath (Split-Path -Parent $Destination)).Path
if ((Split-Path -Parent $folder) -ne $root -or (Split-Path -Leaf $folder) -notmatch '^run-[A-Za-z0-9]{6}$') {
    throw 'Test save path must be in a disposable profile.'
}
if ($FolderPicker) {
    if ((Split-Path -Leaf $Destination) -ne 'sync-drive' -or !(Test-Path -LiteralPath $Destination -PathType Container)) {
        throw 'Expected an empty test drive.'
    }
    if (Get-ChildItem -LiteralPath $Destination -Force) { throw 'Test drive must be empty.' }
} elseif ((Split-Path -Leaf $Destination) -ne 'native-backup.zip' -or (Test-Path -LiteralPath $Destination)) {
    throw 'Unexpected backup name or file exists.'
}
$proc = Get-Process -Id $TestProcess
if ($proc.ProcessName -ne 'polka') { throw 'Expected Polka.' }
# Windows common dialogs expose the filename box as a native Edit control.
# Address controls only inside this process. No user keystrokes or clipboard access.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

public class PolkaSaveDialog {
  private delegate bool Inspect(IntPtr handle,IntPtr parameter);

  [DllImport("user32.dll")] private static extern bool EnumWindows(Inspect f, IntPtr param);
  [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, Inspect f, IntPtr param);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd,StringBuilder buffer,int length);
  [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr hwnd,int id);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageW")] private static extern IntPtr Read(IntPtr hwnd,uint code,IntPtr length,StringBuilder buffer);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageW")] private static extern IntPtr Set(IntPtr hwnd,uint code,IntPtr zero,string value);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern bool PostMessage(IntPtr hwnd,uint code,IntPtr state,IntPtr value);

  private static string Kind(IntPtr hwnd){
    var name=new StringBuilder(128);
    GetClassName(hwnd,name,128);
    return name.ToString();
  }
  private static bool Target(IntPtr handle,uint expected) {
    uint pid;
    GetWindowThreadProcessId(handle,out pid);
    return pid==expected && IsWindowVisible(handle);
  }
  private static string Value(IntPtr handle) {
    var text = new StringBuilder(1024);
    Read(handle, 0x000D, (IntPtr)1024, text);
    return text.ToString();
  }
  public static string TrySave(uint process,string output,bool folder) {
    IntPtr field=IntPtr.Zero, confirm=IntPtr.Zero;
    string status="no dialog";
    EnumWindows(delegate(IntPtr dialog,IntPtr unused){
      if(!Target(dialog,process)||Kind(dialog)!="#32770")return true;
      status="no filename";
      EnumChildWindows(dialog,delegate(IntPtr box,IntPtr arg){
        if(!Target(box,process)||Kind(box)!="Edit")return true;
        if(folder) {
          // Windows also exposes edt1 (0x480) as a direct child in folder mode.
          // Accept that exact field or the usual nested filename control.
          // Never type into the address bar or use system-wide input.
          var parent=GetParent(box);
          status+=" [Edit "+GetDlgCtrlID(box)+" in "+Kind(parent)+"]";
          var direct=parent==dialog && GetDlgItem(dialog,0x480)==box;
          if(!direct && Kind(parent)!="ComboBox")return true;
        } else if(!Regex.IsMatch(Value(box),@"^Polka-\d{4}-\d\d-\d\d(\.zip)?$"))return true;
        if(folder && field!=IntPtr.Zero){
          status="ambiguous folder field";
          field=IntPtr.Zero;
          return false;
        }
        field=box;
        return folder;
      },IntPtr.Zero);
      if(field==IntPtr.Zero)return true;
      confirm=GetDlgItem(dialog,1);
      return false;
    },IntPtr.Zero);
    if(field==IntPtr.Zero)return status;
    if(!Target(confirm,process)||Kind(confirm)!="Button")return "no confirmation button";
    Set(field,0x000C,IntPtr.Zero,output);
    if(Value(field)!=output)return "path not accepted";
    if(!PostMessage(confirm,0x00F5,IntPtr.Zero,IntPtr.Zero))return "confirmation failed";
    return "saved";
  }
}
'@
$deadline = (Get-Date).AddSeconds(10)
do {
    Start-Sleep -Milliseconds 250
    $state = [PolkaSaveDialog]::TrySave($TestProcess,$Destination,$FolderPicker.IsPresent)
    if ($state -eq 'saved') {exit 0}
} while ((Get-Date) -lt $deadline)
throw "Save dialog not ready ($state)."
