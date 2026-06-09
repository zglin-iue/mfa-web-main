import { NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import os from 'os';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);

const SUBDIRS = [
  '1-download/sort_by_cmdCode',
  '2-cmdCode-qtyUnitCode',
  '4-clean',
  '5-reflow',
  '6-hs-conversion',
  '7-bilateral-trade-reconcile',
  '8-keep-export',
];

function resolveOutputRoot(selectedPath: string) {
  const normalized = path.resolve(selectedPath);
  const parts = normalized.split(path.sep).filter(Boolean);
  const last = parts.at(-1);
  const prev = parts.at(-2);

  if (last === 'sort_by_cmdCode' && prev === '1-download') {
    return path.dirname(path.dirname(normalized));
  }
  if (last === '1-download' && prev === 'output') {
    return path.dirname(normalized);
  }
  if (last === 'output') {
    return normalized;
  }
  return path.join(normalized, 'output');
}

/**
 * 调用系统原生文件夹选择器，并在选定目录下自动创建配套子目录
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

    const { stdout } = await execAsync(cmd, { timeout: 30000 });

    const selectedPath = stdout?.trim();

    if (!selectedPath || selectedPath === '' || selectedPath === 'null') {
      // User cancelled
      return NextResponse.json({ cancelled: true });
    }

    const outputRoot = resolveOutputRoot(selectedPath);

    // 自动创建配套子目录
    const createdDirs: string[] = [];
    for (const sub of SUBDIRS) {
      const fullPath = path.join(outputRoot, sub);
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(fullPath, { recursive: true });
        createdDirs.push(sub);
      }
    }

    return NextResponse.json({ path: outputRoot, selectedPath, created: createdDirs });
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
