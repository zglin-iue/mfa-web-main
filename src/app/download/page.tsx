'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Download,
  FileSpreadsheet,
  Globe,
  Calendar,
  HardDrive,
  FolderOpen,
  Play,
  Server,
  Database,
  ArrowRight,
  CheckCircle2,
  Settings,
  FileJson,
  Upload,
  X,
  Square,
  Terminal,
  AlertCircle,
  Sparkles,
  Shield,
  Pause,
  RotateCcw,
} from 'lucide-react';

/* ── 数据定义 ─────────────────────────────────────── */

const steps = [
  {
    icon: FileSpreadsheet,
    title: '准备 HS 编码',
    description: '上传包含需要下载的 HS 商品编码的 CSV 文件。系统支持铝和塑料两类贸易数据。',
    color: '#0080ff',
  },
  {
    icon: Globe,
    title: '选择国家',
    description: '可选择上传国家列表 CSV 以按特定报告国和伙伴国筛选数据。留空则下载所有可用国家数据。',
    color: '#8b00ff',
  },
  {
    icon: Calendar,
    title: '设置年份范围',
    description: '配置数据收集的时间范围。支持单年（2020、2021）和范围（2015-2024）。数据自 2005 年起可用。',
    color: '#22C55E',
  },
  {
    icon: HardDrive,
    title: '配置输出',
    description: '指定下载的 CSV 文件输出目录。系统会按年份和商品编码自动创建文件夹。',
    color: '#F59E0B',
  },
  {
    icon: Server,
    title: '并行下载',
    description: '下载器使用并行处理同时下载多年数据，具备自动重试和错误处理机制，确保数据采集的稳健性。',
    color: '#EC4899',
  },
  {
    icon: Database,
    title: '数据处理',
    description: '原始数据经过 Polars 引擎过滤、标准化和转换。仅保留具有有效国家代码的对齐贸易流（CIF/FOB）数据。',
    color: '#14B8A6',
  },
];

const features = [
  {
    label: '数据来源',
    value: 'UN Comtrade Bulk API',
    icon: Database,
    color: '#0080ff',
  },
  {
    label: '覆盖期间',
    value: '2005 — 2025',
    icon: Calendar,
    color: '#8b00ff',
  },
  {
    label: '商品类型',
    value: '铝 & 塑料',
    icon: FileJson,
    color: '#22C55E',
  },
  {
    label: '并行能力',
    value: '25 年 × 16 文件',
    icon: Settings,
    color: '#F59E0B',
  },
];

/* ── 主页面 ──────────────────────────────────────── */

export default function DownloadPage() {
  const [toolOpen, setToolOpen] = useState(false);
  const [launching, setLaunching] = useState(false);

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

  /* ── 启动 Flask 服务 ── */
  const handleLaunch = async () => {
    if (toolOpen) {
      setToolOpen(false);
      return;
    }
    setLaunching(true);
    try {
      const res = await fetch('/api/download/launch', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setToolOpen(true);
      } else {
        alert('启动失败: ' + (data.error || '未知错误'));
      }
    } catch {
      alert('请求启动服务失败');
    }
    setLaunching(false);
  };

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

  /* ── 开始下载 ── */
  const handleStart = async () => {
    if (!yearRange.trim() || !cmdCodes.trim()) {
      alert('请填写年份范围和 cmdCode 编码');
      return;
    }
    setRunning(true);
    setLogs([]);
    lastLogCount.current = 0;

    const params = new URLSearchParams({
      year_range: yearRange,
      cmd_codes: cmdCodes,
      countries,
      output_dir: outputDir,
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

  const pct = progress.queries_total > 0 ? Math.round((progress.queries_completed / progress.queries_total) * 100) : 0;
  const isDone = progress.status === 'completed';
  const isError = progress.status === 'error';
  const isStopped = progress.status === 'stopped';

  return (
    <div className="min-h-screen">
      {/* ═══ Hero ═══ */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-50/80 via-white to-white dark:from-[#0a1628] dark:via-[#0F172A] dark:to-[#0F172A]">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_-20%,rgba(0,128,255,0.08),transparent),radial-gradient(40%_30%_at_80%_40%,rgba(139,0,255,0.06),transparent)] pointer-events-none" />
        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-16">



          <div className="flex flex-wrap gap-3">
            <button
              onClick={handleLaunch}
              className={`inline-flex items-center gap-2 px-6 py-3 rounded-xl text-white text-base font-semibold transition-all cursor-pointer ${
                toolOpen
                  ? 'bg-gradient-to-r from-gray-600 to-gray-700 hover:opacity-90'
                  : 'bg-gradient-to-r from-[#0080ff] to-[#8b00ff] hover:opacity-90'
              }`}
            >
              {launching ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : toolOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              {toolOpen ? '收起工具面板' : '启动下载工具'}
            </button>
          </div>
        </div>
      </section>



      {/* ═══ 内嵌工具面板 ═══ */}
      {toolOpen && (
        <section className="px-4 sm:px-6 pb-8 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="max-w-5xl mx-auto">
            {/* 面板头部装饰条 */}
            <div className="relative overflow-hidden rounded-2xl border border-blue-200/60 dark:border-blue-800/30 bg-white/80 dark:bg-[#0F172A]/80 backdrop-blur-xl shadow-2xl shadow-blue-500/5">
              {/* 顶部渐变条 */}
              <div className="h-1.5 bg-gradient-to-r from-[#0080ff] via-[#8b00ff] to-[#EC4899]" />

              <div className="p-6 sm:p-8">
                {/* 标题栏 */}
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0080ff] to-[#8b00ff] flex items-center justify-center shadow-lg shadow-blue-500/25">
                    <Terminal className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white">数据清洗工作台</h2>
                    <p className="text-xs text-gray-400 dark:text-gray-500">配置参数 · 启动任务 · 实时监控</p>
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                      running ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                      isDone ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                      isError ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                      isStopped ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                      'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${running ? 'animate-pulse bg-green-500' : isDone ? 'bg-blue-500' : isError ? 'bg-red-500' : isStopped ? 'bg-yellow-500' : 'bg-gray-400'}`} />
                      {running ? '运行中' : isDone ? '已完成' : isError ? '出错' : isStopped ? '已停止' : '待命中'}
                    </span>
                  </div>
                </div>

                {/* 表单区域 - 两列布局 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                  {/* 左列：年份 & 国家 */}
                  <div className="space-y-5">
                    {/* 年份范围 */}
                    <FormField
                      label="年份范围"
                      icon={<Calendar className="w-4 h-4" />}
                      color="#22C55E"
                      help="支持单一年份、范围（2010-2015）、逗号分隔多值"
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

                    {/* 国家筛选 */}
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

                    {/* 输出目录 */}
                    <FormField
                      label="输出目录"
                      icon={<HardDrive className="w-4 h-4" />}
                      color="#F59E0B"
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

                  {/* 右列：cmdCode（重点字段，占更大空间） */}
                  <div className="space-y-5">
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
                        rows={7}
                        className="form-textarea-field resize-none"
                      />

                      {/* 上传区 */}
                      <div className="mt-3">
                        <label
                          className={`group relative flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl border-2 border-dashed transition-all cursor-pointer ${
                            uploading
                              ? 'border-blue-300 bg-blue-50/50 dark:border-blue-700 dark:bg-blue-900/10'
                              : 'border-gray-200 dark:border-gray-700 hover:border-blue-400 hover:bg-blue-50/30 dark:hover:border-blue-600 dark:hover:bg-blue-900/10'
                          }`}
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
                              <Upload className="w-4 h-4 text-gray-400 group-hover:text-blue-500 transition-colors" />
                              <span className="text-sm text-gray-500 dark:text-gray-400 group-hover:text-blue-500 transition-colors font-medium">
                                点击上传 CSV 文件自动填入编码
                              </span>
                              <Sparkles className="w-3.5 h-3.5 text-amber-400 hidden sm:block" />
                            </>
                          )}
                        </label>
                      </div>
                    </FormField>
                  </div>
                </div>

                {/* 操作按钮行 */}
                <div className="flex items-center gap-3 mb-6">
                  {!running ? (
                    <button
                      onClick={handleStart}
                      className="inline-flex items-center gap-2 px-8 py-3 rounded-xl bg-gradient-to-r from-[#0080ff] to-[#8b00ff] text-white text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer shadow-lg shadow-blue-500/20"
                    >
                      <Play className="w-4 h-4" />
                      开始查询下载
                    </button>
                  ) : (
                    <button
                      onClick={handleStop}
                      className="inline-flex items-center gap-2 px-8 py-3 rounded-xl bg-gradient-to-r from-red-500 to-red-600 text-white text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer shadow-lg shadow-red-500/20"
                    >
                      <Square className="w-3.5 h-3.5" />
                      停止任务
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
                    <div className="flex items-center gap-2 text-sm">
                      {isDone && <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0" />}
                      {isError && <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />}
                      {isStopped && <Pause className="w-4 h-4 text-yellow-500 shrink-0" />}
                      {running && <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />}
                      <span className={
                        isDone ? 'text-blue-600 dark:text-blue-400 font-medium' :
                        isError ? 'text-red-500 font-medium' :
                        isStopped ? 'text-yellow-600 dark:text-yellow-400 font-medium' :
                        'text-gray-600 dark:text-gray-300'
                      }>
                        {progress.message || (running ? '正在初始化...' : '')}
                      </span>
                    </div>

                    {/* 统计卡片 */}
                    <div className="grid grid-cols-3 gap-3 pt-2">
                      <StatCard
                        icon={<Database className="w-3.5 h-3.5" />}
                        label="查询进度"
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
                        <Terminal className="w-3.5 h-3.5 text-gray-400" />
                        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">实时日志</span>
                        {running && (
                          <span className="flex items-center gap-1 text-[10px] text-green-500 font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                            LIVE
                          </span>
                        )}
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
      )}

      {/* ═══ Pipeline Steps（收起时显示） ═══ */}
      {!toolOpen && (
        <section className="px-4 sm:px-6 pb-8">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-3 mb-8">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-200 dark:via-blue-800 to-transparent" />
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">下载流程</h2>
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-200 dark:via-blue-800 to-transparent" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {steps.map((step, idx) => (
                <div key={step.title} className="glow-card p-5 hover:border-[#0080ff]/30 transition-all">
                  <div className="flex items-start gap-4">
                    <div className="flex flex-col items-center">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: `${step.color}15` }}
                      >
                        <step.icon className="w-5 h-5" style={{ color: step.color }} />
                      </div>
                      {idx < steps.length - 1 && (
                        <div className="w-px h-full min-h-[2rem] bg-gradient-to-b from-blue-200/50 to-transparent dark:from-blue-800/30 hidden md:block" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                          style={{ background: `${step.color}15`, color: step.color }}
                        >
                          第 {idx + 1} 步
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-1">{step.title}</h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{step.description}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ═══ 快速开始 ═══ */}
      <section className="px-4 sm:px-6 pb-16">
        <div className="max-w-5xl mx-auto">
          <div className="glow-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <CheckCircle2 className="w-5 h-5 text-[#22C55E]" />
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">快速开始</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">前置要求</h3>
                <ul className="space-y-2">
                  {[
                    'Python 3.8+ 及所需依赖包已安装',
                    'UN Comtrade API 订阅密钥',
                    'HS 商品编码 CSV 文件',
                    '可选：国家筛选 CSV',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-gray-500 dark:text-gray-400">
                      <ArrowRight className="w-3.5 h-3.5 text-[#0080ff] mt-0.5 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">使用方式</h3>
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4 font-mono text-xs text-gray-600 dark:text-gray-300 space-y-1">
                  <div className="text-gray-400">1. 点击上方「启动清洗工具」</div>
                  <div>2. 填写年份、商品编码等参数</div>
                  <div>3. 点击「开始查询下载」</div>
                  <div>4. 在下方实时监控进度与日志</div>
                </div>
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  所有操作均在当前页面完成，无需跳转外部界面。
                </p>
              </div>
            </div>
            <div className="mt-6 pt-6 border-t border-gray-100 dark:border-white/10">
              <div className="flex items-center gap-2 text-xs text-gray-400 dark:text-gray-500">
                <Shield className="w-3.5 h-3.5" />
                下载的数据按年份保存为组织有序的 CSV 文件，具备自动并行处理和全面的错误处理机制。
              </div>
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
  children,
}: {
  label: string;
  icon: React.ReactNode;
  color: string;
  help?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
        <span className="flex items-center justify-center w-5 h-5 rounded-md text-white text-[10px]" style={{ backgroundColor: color }}>
          {icon}
        </span>
        {label}
        {required && <span className="text-red-400 text-xs">*</span>}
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
