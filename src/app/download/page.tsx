'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Globe,
  Calendar,
  HardDrive,
  FolderOpen,
  Play,
  Database,
  CheckCircle2,
  FileJson,
  Upload,
  Square,
  Terminal,
  AlertCircle,
  Pause,
  RotateCcw,
  Loader2,
} from 'lucide-react';

function resolveOutputRoot(input: string) {
  const raw = input.trim().replace(/\/+$/, '');
  if (!raw) return '';

  if (raw.endsWith('/output/1-download/sort_by_cmdCode')) {
    return raw.slice(0, -'/1-download/sort_by_cmdCode'.length);
  }
  if (raw.endsWith('/output/1-download')) {
    return raw.slice(0, -'/1-download'.length);
  }
  if (raw.endsWith('/output')) {
    return raw;
  }
  return `${raw}/output`;
}

/* ── 主页面 ──────────────────────────────────────── */

const STEP_NAMES = ['建立单位表', '建立单价表', '镜像法与单价法修复', '比值插补', '处理 reflow', 'HS 转换', '处理双边贸易不一致', '转换为 Export 视角', '按编码分类'];

export default function DownloadPage() {
  /* ── 表单状态 ── */
  const [yearRange, setYearRange] = useState('');
  const [cmdCodes, setCmdCodes] = useState('');
  const [countries, setCountries] = useState('');
  const [outputDir, setOutputDir] = useState('');

  /* ── 运行状态 ── */
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ status: 'idle', message: '', queries_completed: 0, queries_total: 0, rows_processed: 0, error: null as string | null, output_dir: '' });
  const [logs, setLogs] = useState<{ timestamp: string; message: string }[]>([]);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const logPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastLogCount = useRef(0);

  /* ══════════════════════════════════════════════════════
     数据清洗相关状态
     ══════════════════════════════════════════════════════ */
  const [cleanOutputDir, setCleanOutputDir] = useState('');
  // 实际使用的清洗输出目录：优先手动指定，否则复用下载面板的 outputDir
  const effectiveCleanOutputDir = cleanOutputDir || outputDir;
  const [cleanSelectingDir, setCleanSelectingDir] = useState(false);
  const [cleanRunning, setCleanRunning] = useState(false);
  const [cleanProgress, setCleanProgress] = useState({
    status: 'idle', current_step: 0, total_steps: 0,
    step_name: '', progress: 0, message: '', output_root: '',
    error: null as string | null,
  });
  const [cleanLogs, setCleanLogs] = useState<Record<number, { timestamp: string; message: string }[]>>({});
  const [selectedLogStep, setSelectedLogStep] = useState<number>(0); // 0 = 全部/当前
  const cleanLogContainerRef = useRef<HTMLDivElement | null>(null);
  const cleanPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cleanLogPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastCleanLogCount = useRef(0);

  /* ── 选择输出目录 ── */
  const [selectingDir, setSelectingDir] = useState(false);

  const handleSelectDirectory = async () => {
    setSelectingDir(true);
    try {
      const res = await fetch('/api/download/select-dir');
      const data = await res.json();
      if (data.error) {
        alert(data.error);
        return;
      }
      if (data.cancelled) {
        return; // 用户取消了选择
      }
      if (data.path) {
        setOutputDir(data.path);
      }
    } catch {
      alert('打开目录选择器失败，请手动输入路径');
    } finally {
      setSelectingDir(false);
    }
  };

  /* ── 上传 CSV ── */
  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/download/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
      } else {
        const newCodes = data.cmd_codes.join(', ');
        setCmdCodes((prev) => (prev ? prev + ', ' + newCodes : newCodes));
      }
    } catch {
      alert('上传失败');
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /* ── 确保 Flask 服务已启动 ── */
  const ensureServiceRunning = async () => {
    const FLASK_URL = 'http://127.0.0.1:8081';
    // 先检查服务是否已就绪
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(FLASK_URL);
        if (res.ok) return; // 服务已就绪
      } catch { /* not ready */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    // 服务未运行，启动它
    const res = await fetch('/api/download/launch', { method: 'POST' });
    const data = await res.json();
    if (!data.success) {
      throw new Error(data.error || '启动服务失败');
    }
  };

  /* ── 开始下载 ── */
  const handleStart = async () => {
    if (!yearRange.trim() || !cmdCodes.trim()) {
      alert('请填写年份范围和 cmdCode 编码');
      return;
    }
    setRunning(true);
    setLogs([]);
    lastLogCount.current = 0;

    const normalizedOutputRoot = resolveOutputRoot(outputDir);
    if (normalizedOutputRoot && normalizedOutputRoot !== outputDir) {
      setOutputDir(normalizedOutputRoot);
    }

    // 确保 Flask 服务已启动
    try {
      await ensureServiceRunning();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '未知错误';
      alert('启动服务失败: ' + message);
      setRunning(false);
      return;
    }

    const params = new URLSearchParams({
      year_range: yearRange,
      cmd_codes: cmdCodes,
      countries,
      output_dir: normalizedOutputRoot,
    });

    try {
      const res = await fetch('/api/download/start', {
        method: 'POST',
        body: params.toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
        setRunning(false);
        return;
      }
      startPolling();
    } catch {
      alert('启动下载失败');
      setRunning(false);
    }
  };

  /* ── 停止下载 ── */
  const handleStop = async () => {
    await fetch('/api/download/stop', { method: 'POST' });
  };

  /* ── 轮询进度 ── */
  const startPolling = useCallback(() => {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/download/progress');
        const data = await res.json();
        setProgress(data);
        if (data.status !== 'running' && data.status !== 'idle') {
          if (pollRef.current) clearInterval(pollRef.current);
          if (logPollRef.current) clearInterval(logPollRef.current);
          setRunning(false);
        }
      } catch {/* ignore */}
    }, 1000);

    logPollRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/download/logs');
        const data: { timestamp: string; message: string }[] = await res.json();
        if (data.length > lastLogCount.current) {
          setLogs(data.slice(lastLogCount.current));
          lastLogCount.current = data.length;
        }
        const progRes = await fetch('/api/download/progress');
        const p = await progRes.json();
        if (p.status !== 'running') {
          if (logPollRef.current) clearInterval(logPollRef.current);
        }
      } catch {/* ignore */}
    }, 500);
  }, []);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (logPollRef.current) clearInterval(logPollRef.current);
    };
  }, []);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  /* ── 数据清洗：选择输出目录 ── */
  const handleCleanSelectDir = async () => {
    setCleanSelectingDir(true);
    try {
      const res = await fetch('/api/download/select-dir');
      const data = await res.json();
      if (data.error) { alert(data.error); return; }
      if (data.cancelled) return;
      if (data.path) setCleanOutputDir(data.path);
    } catch {
      alert('打开目录选择器失败，请手动输入路径');
    } finally {
      setCleanSelectingDir(false);
    }
  };

  const [isStopping, setIsStopping] = useState(false);
  const [cleanStartTime, setCleanStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  // 运行时计时器
  useEffect(() => {
    if (cleanRunning) {
      if (!cleanStartTime) setCleanStartTime(Date.now());
      const timer = setInterval(() => {
        setElapsedTime(Math.floor((Date.now() - (cleanStartTime || Date.now())) / 1000));
      }, 1000);
      return () => clearInterval(timer);
    } else {
      setCleanStartTime(null);
      setElapsedTime(0);
    }
  }, [cleanRunning, cleanStartTime]);

  // 估算剩余时间
  const estimatedRemaining = cleanProgress.progress > 5
    ? Math.max(0, Math.round(elapsedTime * (100 - cleanProgress.progress) / cleanProgress.progress))
    : '--';

  /* ── 数据清洗：开始运行 ── */
  const handleCleanStart = async () => {
    const normalizedOutputRoot = resolveOutputRoot(effectiveCleanOutputDir);
    if (!normalizedOutputRoot.trim()) {
      alert('请先在下载面板选择输出目录，或在此手动指定');
      return;
    }
    if (cleanOutputDir) {
      setCleanOutputDir(normalizedOutputRoot);
    } else if (normalizedOutputRoot !== outputDir) {
      setOutputDir(normalizedOutputRoot);
    }
    setCleanRunning(true);
    setCleanLogs({});
    setSelectedLogStep(0);
    lastCleanLogCount.current = 0;

    try {
      const res = await fetch('/api/download/clean-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ output_root: normalizedOutputRoot }),
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
        setCleanRunning(false);
        return;
      }
      startCleanPolling();
    } catch {
      alert('启动清洗流水线失败');
      setCleanRunning(false);
    }
  };

  /* ── 数据清洗：停止 ── */
  const handleCleanStop = async () => {
    setIsStopping(true);
    setCleanProgress(prev => ({ ...prev, message: '正在发送停止信号...' }));
    try {
      const res = await fetch('/api/download/clean-stop', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        setCleanProgress(prev => ({ ...prev, message: '停止信号已发送，等待进程退出...' }));
      } else {
        setCleanProgress(prev => ({ ...prev, message: data.error || '停止请求失败' }));
      }
    } catch {
      setCleanProgress(prev => ({ ...prev, message: '网络错误：无法连接到后端' }));
    } finally {
      setTimeout(() => setIsStopping(false), 1500);
    }
  };

  /* ── 数据清洗：重置 ── */
  const handleCleanReset = () => {
    setCleanProgress({
      status: 'idle', current_step: 0, total_steps: 0,
      step_name: '', progress: 0, message: '', output_root: '',
      error: null,
    });
    setCleanLogs({});
    setSelectedLogStep(0);
    lastCleanLogCount.current = 0;
  };

  /* ── 数据清洗：轮询进度 ── */
  const startCleanPolling = useCallback(() => {
    cleanPollRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/download/clean-progress');
        const data = await res.json();
        setCleanProgress(data);
        if (data.status !== 'running' && data.status !== 'idle') {
          if (cleanPollRef.current) clearInterval(cleanPollRef.current);
          if (cleanLogPollRef.current) clearInterval(cleanLogPollRef.current);
          setCleanRunning(false);
        }
      } catch {/* ignore */}
    }, 1500);

    cleanLogPollRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/download/clean-logs');
        const data: { timestamp: string; message: string }[] = await res.json();
        if (data.length > lastCleanLogCount.current) {
          const newLogs = data.slice(lastCleanLogCount.current);
          lastCleanLogCount.current = data.length;
          // 按当前步骤分桶存入
          setCleanProgress(prev => {
            const step = prev.current_step || 1;
            setCleanLogs(prevLogs => ({
              ...prevLogs,
              [step]: [...(prevLogs[step] || []), ...newLogs],
            }));
            return prev;
          });
        }
      } catch {/* ignore */}
    }, 800);
  }, []);

  useEffect(() => {
    return () => {
      if (cleanPollRef.current) clearInterval(cleanPollRef.current);
      if (cleanLogPollRef.current) clearInterval(cleanLogPollRef.current);
    };
  }, []);

  useEffect(() => {
    const el = cleanLogContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [cleanLogs, selectedLogStep]);

  // 运行时自动跟随当前步骤 Tab
  useEffect(() => {
    if (cleanRunning && cleanProgress.current_step > 0) {
      setSelectedLogStep(0); // 切到"当前"视图
    }
  }, [cleanProgress.current_step, cleanRunning]);

  const pct = progress.queries_total > 0 ? Math.round((progress.queries_completed / progress.queries_total) * 100) : 0;
  const isDone = progress.status === 'completed';
  const isError = progress.status === 'error';
  const isStopped = progress.status === 'stopped';

  return (
    <div className="min-h-screen">
      {/* ═══ Hero ═══ */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-50/80 via-white to-white dark:from-[#0a1628] dark:via-[#0F172A] dark:to-[#0F172A]">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_-20%,rgba(0,128,255,0.08),transparent),radial-gradient(40%_30%_at_80%_40%,rgba(139,0,255,0.06),transparent)] pointer-events-none" />
        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        </div>
      </section>



      {/* ═══ 内嵌工具面板 ═══ */}
      <section className="px-4 sm:px-6 pb-8 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="max-w-5xl mx-auto">
            {/* 面板头部装饰条 */}
            <div className="relative">
              <div className="p-6 sm:p-8">
                {/* 表单区域 - 两列布局 */}
                <div className="grid grid-cols-1 gap-x-6 gap-y-5 mb-6 lg:grid-cols-2 items-start">
                  {/* 左列：年份 & 国家 */}
                  <FormField
                    label="年份范围"
                    icon={<Calendar className="w-4 h-4" />}
                    color="#22C55E"
                  >
                    <input
                      type="text"
                      value={yearRange}
                      onChange={(e) => setYearRange(e.target.value)}
                      placeholder="例如：2026 或 2023-2026"
                      disabled={running}
                      className="form-input-field"
                    />
                  </FormField>

                  {/* 右列第一、二行：cmdCode */}
                  <div className="lg:row-span-2">
                    <FormField
                      label="HS 商品编码 (cmdCode)"
                      icon={<FileJson className="w-4 h-4" />}
                      color="#0080ff"
                      required
                    >
                      <textarea
                        value={cmdCodes}
                        onChange={(e) => setCmdCodes(e.target.value)}
                        placeholder={"例如：\n391520\n391530"}
                        disabled={running}
                        rows={4}
                        className="form-textarea-field resize-none h-[132px] sm:h-[132px] lg:h-[134px]"
                      />
                    </FormField>
                  </div>

                  {/* 右列第三行：上传区，固定在商品编码下方 */}
                  <div className="lg:col-start-2 lg:row-start-3 pt-[1.875rem]">
                    <label
                      className="form-input-field group relative flex h-11 items-center justify-center gap-2 py-0 cursor-pointer text-center text-gray-500 dark:text-gray-400 hover:border-[#0080ff] hover:text-[#0080ff]"
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv"
                        onChange={handleUpload}
                        disabled={running || uploading}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                      {uploading ? (
                        <>
                          <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                          <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">解析中...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 transition-colors" />
                          <span className="text-sm font-medium">点击上传 CSV 文件自动填入编码</span>
                        </>
                      )}
                    </label>
                  </div>

                  <FormField
                    label="国家 ISO3 代码（可选）"
                    icon={<Globe className="w-4 h-4" />}
                    color="#8b00ff"
                  >
                    <input
                      type="text"
                      value={countries}
                      onChange={(e) => setCountries(e.target.value)}
                      placeholder="例如：CHN"
                      disabled={running}
                      className="form-input-field"
                    />
                  </FormField>

                  <FormField
                    label="输出目录"
                    icon={<HardDrive className="w-4 h-4" />}
                    color="#F59E0B"
                    className="lg:col-start-1 lg:row-start-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={outputDir}
                        onChange={(e) => setOutputDir(e.target.value)}
                        placeholder="点击右侧按钮选择目录..."
                        disabled={running}
                        className="form-input-field flex-1"
                      />
                      <button
                        type="button"
                        onClick={handleSelectDirectory}
                        disabled={running || selectingDir}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1a2332] text-gray-600 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-white/5 active:scale-[0.97] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {selectingDir ? (
                          <div className="w-4 h-4 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <FolderOpen className="w-4 h-4 text-amber-500" />
                        )}
                        {selectingDir ? '选择中...' : '浏览'}
                      </button>
                    </div>
                  </FormField>
                </div>

                {/* 操作按钮行 */}
                <div className="flex items-center justify-end gap-3 mb-6">
                  {!running ? (
                    <button
                      onClick={handleStart}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-gray-300/70 dark:border-white/15 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-gray-900 hover:text-white hover:border-gray-900 active:scale-[0.96] transition-all cursor-pointer shadow-sm hover:shadow-lg hover:shadow-gray-900/20"
                    >
                      <Play className="w-4 h-4" />
                      开始下载
                    </button>
                  ) : (
                    <button
                      onClick={handleStop}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-red-300/60 dark:border-red-400/30 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-red-500 hover:text-white hover:border-red-500 active:scale-[0.96] transition-all cursor-pointer shadow-sm"
                    >
                      <Square className="w-3.5 h-3.5" />
                      停止
                    </button>
                  )}

                  {(isDone || isError || isStopped) && (
                    <button
                      onClick={() => { setProgress({ status: 'idle', message: '', queries_completed: 0, queries_total: 0, rows_processed: 0, error: null, output_dir: '' }); setLogs([]); lastLogCount.current = 0; }}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 text-sm font-medium hover:bg-gray-50 dark:hover:bg-white/5 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      重置
                    </button>
                  )}
                </div>

                {/* ═══ 进度区域 ═══ */}
                {(running || isDone || isError || isStopped) && (
                  <div className="rounded-xl bg-gradient-to-br from-slate-50 to-gray-50 dark:from-[#1a2332] dark:to-[#151d28] border border-gray-200/60 dark:border-gray-700/30 p-5 space-y-4">
                    {/* 进度条 */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-gray-500 dark:text-gray-400">下载进度</span>
                        <span className={`font-bold tabular-nums ${isDone ? 'text-blue-600 dark:text-blue-400' : isError ? 'text-red-500' : isStopped ? 'text-yellow-500' : 'text-[#0080ff]'}`}>
                          {pct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-gray-200/80 dark:bg-gray-700/50 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-700 ease-out ${
                            isDone ? 'bg-gradient-to-r from-blue-500 to-cyan-400' :
                            isError ? 'bg-gradient-to-r from-red-500 to-red-400' :
                            isStopped ? 'bg-gradient-to-r from-yellow-500 to-amber-400' :
                            'bg-gradient-to-r from-[#0080ff] via-[#6366f1] to-[#8b00ff]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* 状态信息 */}
                    {(running || isError || isStopped) && (
                      <div className="flex items-center gap-2 text-sm">
                        {isError && <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />}
                        {isStopped && <Pause className="w-4 h-4 text-yellow-500 shrink-0" />}
                        {running && <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />}
                        <span className={
                          isError ? 'text-red-500 font-medium' :
                          isStopped ? 'text-yellow-600 dark:text-yellow-400 font-medium' :
                          'text-gray-600 dark:text-gray-300'
                        }>
                          {progress.message || (running ? '正在初始化...' : '')}
                        </span>
                      </div>
                    )}

                    {/* 统计卡片 */}
                    <div className="grid grid-cols-3 gap-3 pt-2">
                      <StatCard
                        icon={<Database className="w-3.5 h-3.5" />}
                        label="下载进度"
                        value={`${progress.queries_completed}/${progress.queries_total}`}
                        color="#0080ff"
                      />
                      <StatCard
                        icon={<FileJson className="w-3.5 h-3.5" />}
                        label="匹配记录"
                        value={progress.rows_processed.toLocaleString()}
                        color="#8b00ff"
                      />
                      <StatCard
                        icon={<HardDrive className="w-3.5 h-3.5" />}
                        label="状态"
                        value={running ? '运行中' : isDone ? '完成' : isError ? '异常' : isStopped ? '已停止' : '-'}
                        color={isDone ? '#22C55E' : isError ? '#EF4444' : isStopped ? '#F59E0B' : '#64748b'}
                      />
                    </div>

                    {/* 错误信息 */}
                    {isError && progress.error && (
                      <div className="rounded-lg bg-red-50 dark:bg-red-900/10 border border-red-200/60 dark:border-red-800/20 p-3 text-xs text-red-600 dark:text-red-400">
                        {progress.error}
                      </div>
                    )}
                    </div>
                )}

                {/* ═══ 日志终端 ═══ */}
                {(running || logs.length > 0) && (
                  <div className="mt-6 rounded-xl overflow-hidden border border-gray-200/60 dark:border-gray-700/30">
                    {/* 日志头 */}
                    <div className="flex items-center justify-between px-4 py-2.5 bg-gray-100/80 dark:bg-[#1a2332] border-b border-gray-200/60 dark:border-gray-700/30">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">实时日志</span>
                      </div>
                      <span className="text-[10px] text-gray-400 tabular-nums">{logs.length} 条</span>
                    </div>
                    {/* 日志内容 */}
                    <div className="bg-[#0d1117] p-4 h-64 overflow-y-auto font-mono text-xs leading-relaxed scroll-smooth">
                      {logs.length === 0 ? (
                        <div className="text-gray-500 italic">等待日志输出...</div>
                      ) : (
                        logs.map((log, i) => (
                          <div key={i} className="flex gap-2 text-gray-300">
                            <span className="text-green-600/70 shrink-0 select-none">[{log.timestamp}]</span>
                            <span className="text-gray-200 break-all">{log.message}</span>
                          </div>
                        ))
                      )}
                      <div ref={logEndRef} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

      {/* ═══ Pipeline Steps（收起时显示） ═══ */}

      {/* ═══ 数据清洗面板 ═══ */}
      <section className="px-4 sm:px-6 pb-8 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="max-w-5xl mx-auto">
            <div className="relative">
              <div className="p-6 sm:p-8">
                {/* 输出目录选择 */}
                <div className="space-y-1.5 mb-6">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={cleanOutputDir}
                      onChange={(e) => setCleanOutputDir(e.target.value)}
                      placeholder={outputDir || '输出目录'}
                      disabled={cleanRunning}
                      className="form-input-field flex-1"
                    />
                    <button
                      type="button"
                      onClick={handleCleanSelectDir}
                      disabled={cleanRunning || cleanSelectingDir}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1a2332] text-gray-600 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-white/5 active:scale-[0.97] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {cleanSelectingDir ? (
                        <div className="w-4 h-4 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <FolderOpen className="w-4 h-4 text-sky-500" />
                      )}
                      {cleanSelectingDir ? '选择中...' : '浏览'}
                    </button>
                  </div>

                </div>

                {/* ═══ 空闲状态：开始按钮 ═══ */}
                {cleanProgress.status === 'idle' && (
                  <div className="flex items-center justify-end gap-3 mb-6">
                    <button
                      onClick={handleCleanStart}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-gray-300/70 dark:border-white/15 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-gray-900 hover:text-white hover:border-gray-900 active:scale-[0.96] transition-all cursor-pointer shadow-sm hover:shadow-lg hover:shadow-gray-900/20"
                    >
                      <Play className="w-4 h-4" />
                      开始清洗
                    </button>
                  </div>
                )}

                {(((cleanRunning || cleanProgress.status === 'completed' || cleanProgress.status === 'error' || cleanProgress.status === 'stopped') && cleanProgress.status !== 'idle') || Object.keys(cleanLogs).length > 0) && (
                  <div className="mt-6">
                    <style>{`
                      @keyframes glow-pulse {
                        0%, 100% { box-shadow: 0 0 20px rgba(16,185,129,0.15), 0 0 40px rgba(16,185,129,0.08); }
                        50% { box-shadow: 0 0 28px rgba(16,185,129,0.28), 0 0 55px rgba(16,185,129,0.14); }
                      }
                      @keyframes shimmer-slide {
                        0% { background-position: -200% 0; }
                        100% { background-position: 200% 0; }
                      }
                      @keyframes dot-bounce {
                        0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
                        40% { opacity: 1; transform: scale(1); }
                      }
                    `}</style>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                      {(cleanRunning || cleanProgress.status === 'completed' || cleanProgress.status === 'error' || cleanProgress.status === 'stopped') && cleanProgress.status !== 'idle' && (
                        <div
                          className={`w-full rounded-3xl bg-[#0a1a16] border border-emerald-500/40 p-8 sm:p-10 h-full flex flex-col justify-center ${cleanRunning ? '' : 'shadow-[0_0_30px_rgba(16,185,129,0.12)]'}`}
                          style={cleanRunning ? { animation: 'glow-pulse 3s ease-in-out infinite' } : undefined}
                        >
                          <div className="text-center text-sm font-medium text-emerald-400/80 mb-2">
                            {cleanRunning ? (
                              <span className="inline-flex items-center gap-1">
                                STEP <span className="font-bold tabular-nums">{String(cleanProgress.current_step).padStart(2, '0')}</span> / {cleanProgress.total_steps || 9}
                                <span className="ml-2 inline-flex gap-0.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" style={{ animation: 'dot-bounce 1.4s ease-in-out infinite' }} />
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" style={{ animation: 'dot-bounce 1.4s ease-in-out 0.2s infinite' }} />
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" style={{ animation: 'dot-bounce 1.4s ease-in-out 0.4s infinite' }} />
                                </span>
                              </span>
                            ) : cleanProgress.status === 'completed' ? 'Installation complete' : cleanProgress.status === 'error' ? 'Error occurred' : 'Stopped'}
                          </div>

                          <h2 className="text-3xl sm:text-4xl font-bold text-white text-center tracking-tight mb-8">
                            {STEP_NAMES[(cleanProgress.current_step || 1) - 1] || (cleanRunning ? 'Processing...' : 'Data Clean')}
                          </h2>

                          <div className="mb-4">
                            <div className="w-full h-3 rounded-full bg-[#1a2e28] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-400 transition-all duration-700 ease-out"
                                style={{
                                  width: `${cleanProgress.progress}%`,
                                  ...(cleanRunning ? {
                                    backgroundImage: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.2) 40%, rgba(255,255,255,0.35) 50%, rgba(255,255,255,0.2) 60%, transparent 100%)',
                                    backgroundSize: '200% 100%',
                                    animation: 'shimmer-slide 2s ease-in-out infinite',
                                  } : {}),
                                }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between mb-8">
                            <span className="text-base text-gray-300">Progress</span>
                            <span className="text-xl font-semibold tabular-nums text-emerald-400">
                              {cleanProgress.progress.toFixed(2)}%
                            </span>
                          </div>

                          <div className="space-y-3">
                            {cleanProgress.status === 'error' && cleanProgress.error && (
                              <div className="rounded-xl bg-red-900/20 border border-red-500/20 p-3 text-sm text-red-300 font-mono leading-relaxed mb-3">
                                {cleanProgress.error}
                              </div>
                            )}

                            {(cleanProgress.status === 'completed' || cleanProgress.status === 'error' || cleanProgress.status === 'stopped') && (
                              <button
                                onClick={handleCleanReset}
                                className="w-full py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-base font-medium active:scale-[0.98] transition-all cursor-pointer"
                              >
                                Reset
                              </button>
                            )}

                            {!cleanRunning ? (
                              <button
                                onClick={handleCleanStart}
                                className="w-full py-4 rounded-2xl bg-[#1a352c] hover:bg-[#234539] border border-emerald-500/30 text-white text-lg font-semibold active:scale-[0.98] transition-all cursor-pointer shadow-lg shadow-emerald-900/30"
                              >
                                Continue
                              </button>
                            ) : (
                              <button
                                onClick={handleCleanStop}
                                disabled={isStopping}
                                className="w-full py-4 rounded-2xl bg-[#1a352c] hover:bg-[#234539] border border-emerald-500/30 text-white text-lg font-semibold active:scale-[0.98] transition-all cursor-pointer shadow-lg shadow-emerald-900/30 disabled:opacity-70 disabled:cursor-wait"
                              >
                                {isStopping ? 'Stopping...' : 'Stop Execution'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {(cleanRunning || Object.keys(cleanLogs).length > 0) && (
                        <div className="w-full rounded-3xl overflow-hidden border border-emerald-500/30 bg-[#0a1a16] shadow-[0_0_30px_rgba(16,185,129,0.10)] h-full flex flex-col">
                          <div className="flex items-center gap-1 px-4 py-3 bg-[#10231d] border-b border-emerald-500/15 overflow-x-auto shrink-0">
                            <Terminal className="w-3.5 h-3.5 text-emerald-300/70 shrink-0 mr-1" />
                            <button
                              onClick={() => setSelectedLogStep(0)}
                              className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                                selectedLogStep === 0
                                  ? 'bg-emerald-400/12 border border-emerald-400/15 text-emerald-100 shadow-sm'
                                  : 'text-gray-400 hover:text-gray-200'
                              }`}
                            >
                              {cleanRunning ? '当前' : '全部'}
                              <span className="ml-1 text-[9px] opacity-60">
                                ({Object.values(cleanLogs).flat().length})
                              </span>
                            </button>
                            <span className="w-px h-4 bg-emerald-500/15 shrink-0 mx-0.5" />
                            {(() => {
                              const totalSteps = cleanProgress.total_steps || 8;
                              const visibleSteps = new Set<number>();
                              Object.keys(cleanLogs).forEach(k => visibleSteps.add(Number(k)));
                              if (cleanRunning && cleanProgress.current_step > 0) {
                                visibleSteps.add(cleanProgress.current_step);
                              }

                              return [...Array(totalSteps)].map((_, i) => {
                                const stepNum = i + 1;
                                if (!visibleSteps.has(stepNum)) return null;
                                const stepLogs = cleanLogs[stepNum] || [];
                                return (
                                  <button
                                    key={stepNum}
                                    onClick={() => setSelectedLogStep(stepNum)}
                                    className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                                      selectedLogStep === stepNum
                                        ? 'bg-emerald-400/12 border border-emerald-400/15 text-emerald-100 shadow-sm'
                                        : 'text-gray-400 hover:text-gray-200'
                                    } ${cleanRunning && cleanProgress.current_step === stepNum ? 'ring-1 ring-emerald-400/35' : ''}`}
                                  >
                                    <span className="hidden sm:inline">{STEP_NAMES[i]}</span>
                                    <span className="sm:hidden">S{stepNum}</span>
                                    <span className="ml-1 text-[9px] opacity-60">({stepLogs.length})</span>
                                    {cleanRunning && cleanProgress.current_step === stepNum && (
                                      <span className="ml-1 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse inline-block" />
                                    )}
                                  </button>
                                );
                              });
                            })()}
                          </div>

                          <div
                            ref={cleanLogContainerRef}
                            className="bg-[#091310] p-5 flex-1 min-h-0 overflow-y-auto font-mono text-xs leading-relaxed"
                          >
                            {(() => {
                              const displayLogs = selectedLogStep === 0
                                ? (cleanRunning
                                    ? (cleanLogs[cleanProgress.current_step] || [])
                                    : Object.values(cleanLogs).flat())
                                : (cleanLogs[selectedLogStep] || []);

                              if (displayLogs.length === 0) {
                                return (
                                  <div className="text-gray-500 italic">
                                    {selectedLogStep === 0
                                      ? (cleanRunning ? '等待日志输出...' : '暂无日志')
                                      : `步骤 ${selectedLogStep} 暂无日志${cleanRunning ? '，正在收集...' : ''}`}
                                  </div>
                                );
                              }

                              return displayLogs.map((log, i) => (
                                <div key={`${selectedLogStep}-${i}`} className="flex gap-2 text-gray-300">
                                  <span className="text-emerald-600/70 shrink-0 select-none">[{log.timestamp}]</span>
                                  <span className={`break-all ${
                                    log.message.includes('✘') || log.message.includes('失败') ? 'text-red-400' :
                                    log.message.includes('✔') || log.message.includes('完成') ? 'text-emerald-400' :
                                    log.message.includes('[WARN]') || log.message.includes('[警告]') ? 'text-amber-400' :
                                    'text-gray-200'
                                  }`}>{log.message}</span>
                                </div>
                              ));
                            })()}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
    </div>
  );
}

/* ── 子组件：表单字段 ─────────────────────────── */

function FormField({
  label,
  icon,
  color,
  help,
  required,
  className,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  color: string;
  help?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
        <span className="flex items-center justify-center w-5 h-5 rounded-md text-white text-[10px]" style={{ backgroundColor: color }}>
          {icon}
        </span>
        {label}
      </label>
      {children}
      {help && (
        <p className="text-[11px] text-gray-400 dark:text-gray-500 pl-7">{help}</p>
      )}
    </div>
  );
}

/* ── 子组件：统计卡片 ─────────────────────────── */

function StatCard({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="rounded-lg bg-white/60 dark:bg-white/5 border border-gray-100 dark:border-gray-700/30 p-3 text-center">
      <div className="flex justify-center mb-1">
        <span style={{ color }}>{icon}</span>
      </div>
      <div className="text-[10px] text-gray-400 dark:text-gray-500 mb-0.5">{label}</div>
      <div className="text-sm font-bold text-gray-800 dark:text-gray-100 tabular-nums">{value}</div>
    </div>
  );
}
