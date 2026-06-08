import { NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import os from 'os';

const execAsync = promisify(exec);

/**
 * 调用系统原生文件夹选择器
 * macOS: osascript (AppleScript)
 * Windows: PowerShell (FolderBrowserDialog)
 * Linux: zenity or kdialog
 */
export async function GET() {
  const platform = os.platform();

  try {
    let cmd = '';

    if (platform === 'darwin') {
      // macOS - AppleScript
      cmd = `osascript -e 'POSIX path of (choose folder with prompt "选择输出目录")'`;
    } else if (platform === 'win32') {
      // Windows - PowerShell
      cmd = `powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; $dlg.Description = '选择输出目录'; if ($dlg.ShowDialog() -eq 'OK') { Write-Output $dlg.SelectedPath } else { exit 1 }"`;
    } else {
      // Linux - try zenity first, then kdialog
      cmd = `zenity --file-selection --directory --title="选择输出目录" 2>/dev/null || kdialog --getexistingdirectory "" "选择输出目录" 2>/dev/null`;
    }

    const { stdout, stderr } = await execAsync(cmd, { timeout: 30000 });

    const selectedPath = stdout?.trim();

    if (!selectedPath || selectedPath === '' || selectedPath === 'null') {
      // User cancelled
      return NextResponse.json({ cancelled: true });
    }

    return NextResponse.json({ path: selectedPath });
  } catch (err: any) {
    // Check if it's a user cancellation or actual error
    const errMsg = err?.message || '';
    if (
      errMsg.includes('User canceled') ||
      errMsg.includes('User cancelled') ||
      errMsg.includes('canceled') ||
      errMsg.includes('cancelled') ||
      err.exitCode === 1
    ) {
      return NextResponse.json({ cancelled: true });
    }

    return NextResponse.json(
      { error: `无法打开目录选择器: ${errMsg}` },
      { status: 500 }
    );
  }
}
