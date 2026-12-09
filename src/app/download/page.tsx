'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Globe,
  Calendar,
  HardDrive,
  FolderOpen,
  Play,
  Database,
  ChevronDown,
  CheckCircle2,
  FileJson,
  Upload,
  Square,
  Terminal,
  AlertCircle,
  Pause,
  Loader2,
} from 'lucide-react';

function resolveOutputRoot(input: string) {
  const raw = input.trim().replace(/\/+$/, '');
  if (!raw) return '';

  if (raw.endsWith('/output/download/sort_by_cmdCode')) {
    return raw.slice(0, -'/download/sort_by_cmdCode'.length);
  }
  if (raw.endsWith('/output/download')) {
    return raw.slice(0, -'/download'.length);
  }
  const outputSubdirs = [
    '1-cmdCode-qtyUnitCode',
    '2-get-suv',
    '3-clean',
    '3-clean-logs',
    '4-reflow',
    '5-hs-conversion',
    '6-bilateral-trade-reconcile',
    '7-keep-export',
    '8-sort-by-cmdCode',
  ];
  for (const subdir of outputSubdirs) {
    if (raw.endsWith(`/output/${subdir}`)) {
      return raw.slice(0, -`/${subdir}`.length);
    }
  }
  if (raw.endsWith('/output')) {
    return raw;
  }
  return `${raw}/output`;
}

/* ── 主页面 ──────────────────────────────────────── */

const CLEAN_STEPS = [
  { id: 1, label: '1-cmdCode-qtyUnitCode' },
  { id: 2, label: '2-get-suv' },
  { id: 3, label: '3-clean' },
  { id: 4, label: '4-reflow' },
  { id: 5, label: '5-hs-conversion' },
  { id: 6, label: '6-bilateral-trade-reconcile' },
  { id: 7, label: '7-keep-export' },
  { id: 8, label: '8-sort-by-cmdCode' },
];
const STEP_NAMES = CLEAN_STEPS.map(step => step.label);
const YEAR_HISTORY_KEY = 'uncomtrade_recent_year_ranges';

export default function DownloadPage() {
  /* ── 表单状态 ── */
  const [yearRange, setYearRange] = useState('');
  const [recentYearRanges, setRecentYearRanges] = useState<string[]>([]);
  const [cmdCodes, setCmdCodes] = useState('');
  const [countries, setCountries] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [uploadingCountries, setUploadingCountries] = useState(false);

  /* ── 运行状态 ── */
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ status: 'idle', message: '', queries_completed: 0, queries_total: 0, rows_processed: 0, error: null as string | null, output_dir: '', download_mode: 'data' });
  const [activeDownloadMode, setActiveDownloadMode] = useState<'data' | 'bulk'>('data');
  const [logs, setLogs] = useState<{ timestamp: string; message: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [downloadModal, setDownloadModal] = useState<{ title: string; message: string; outputDir: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const logPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastLogCount = useRef(0);
  const downloadModalShownRef = useRef(false);

  useEffect(() => {
    let values: string[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(YEAR_HISTORY_KEY) || '[]');
      if (Array.isArray(saved)) {
        values = saved.filter((value): value is string => typeof value === 'string').slice(0, 3);
      }
    } catch { /* 忽略损坏的本地历史数据 */ }
    const frame = requestAnimationFrame(() => setRecentYearRanges(values));
    return () => cancelAnimationFrame(frame);
  }, []);

  const saveYearRangeHistory = (value: string) => {
    const next = [value, ...recentYearRanges.filter((item) => item !== value)].slice(0, 3);
    setRecentYearRanges(next);
    try {
      localStorage.setItem(YEAR_HISTORY_KEY, JSON.stringify(next));
    } catch { /* localStorage 不可用时仅保留当前页面状态 */ }
  };

  /* ══════════════════════════════════════════════════════
     数据清洗相关状态
     ══════════════════════════════════════════════════════ */
  const [cleanOutputDir, setCleanOutputDir] = useState('');
  // 实际使用的清洗输出目录：优先手动指定，否则复用下载面板的 outputDir
  const effectiveCleanOutputDir = cleanOutputDir || outputDir;
  const [cleanSelectingDir, setCleanSelectingDir] = useState(false);
  const [cleanRunning, setCleanRunning] = useState(false);
  const [cleanProgress, setCleanProgress] = useState({
    status: 'idle', current_step: 0, step_id: 0, total_steps: 0,
    step_name: '', progress: 0, message: '', output_root: '',
    error: null as string | null,
  });
  const [cleanStartStep, setCleanStartStep] = useState('8');
  const [cleanLogs, setCleanLogs] = useState<Record<number, { timestamp: string; message: string }[]>>({});
  const [selectedLogStep, setSelectedLogStep] = useState<number>(0); // 0 = 全部/当前
  const cleanLogContainerRef = useRef<HTMLDivElement | null>(null);
  const cleanPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cleanLogPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastCleanLogCount = useRef(0);
  const cleanRunningRef = useRef(false);
  useEffect(() => { cleanRunningRef.current = cleanRunning; }, [cleanRunning]);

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
      // 上传依赖 Flask 后端；每次上传前强制重启后端，确保代码变更生效
      const launchRes = await fetch('/api/download/launch', { method: 'POST' });
      const launchData = await launchRes.json();
      if (!launchData.success) {
        throw new Error(launchData.error || '启动后端失败');
      }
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
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '上传失败';
      alert(message);
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /* ── 上传国家代码 CSV ── */
  const handleCountryCodeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCountries(true);
    try {
      // 前端解析CSV文件
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        // 解析CSV内容，支持各种格式
        const lines = text.split('\n').filter(line => line.trim());
        const countryCodes: string[] = [];
        
        lines.forEach(line => {
          // 处理CSV行，支持逗号、制表符分隔
          const parts = line.split(/[,\t]/).map(part => part.trim());
          // 提取国家代码（通常是3位字母代码）
          parts.forEach(part => {
            if (/^[A-Z]{3}$/.test(part)) {
              countryCodes.push(part);
            } else if (/^[A-Z]{2}$/.test(part)) {
              // 2位代码转换为3位（简化处理）
              const mapping: {[key: string]: string} = {
                'CN': 'CHN', 'US': 'USA', 'JP': 'JPN', 'GB': 'GBR',
                'DE': 'DEU', 'FR': 'FRA', 'IT': 'ITA', 'ES': 'ESP'
              };
              if (mapping[part]) {
                countryCodes.push(mapping[part]);
              }
            }
          });
        });
        
        if (countryCodes.length > 0) {
          const uniqueCodes = [...new Set(countryCodes)];
          const codeString = uniqueCodes.join(', ');
          setCountries((prev) => (prev ? prev + ', ' + codeString : codeString));
          alert(`成功解析 ${uniqueCodes.length} 个国家代码`);
        } else {
          alert('未找到有效的国家代码');
        }
      };
      reader.readAsText(file);
    } catch {
      alert('上传解析失败');
    } finally {
      setUploadingCountries(false);
      // 重置文件输入
      if (e.target) e.target.value = '';
    }
  };

  /* ── 确保 Flask 服务已启动 ── */
  const ensureServiceRunning = async () => {
    // 始终走 launch 路由，确保后端脚本变更能被重新加载。
    const res = await fetch('/api/download/launch', { method: 'POST' });
    const data = await res.json();
    if (!data.success) {
      throw new Error(data.error || '启动服务失败');
    }
  };

  /* ── 开始下载 ── */
  const handleStart = async (downloadMode: 'data' | 'bulk') => {
    if (!yearRange.trim() || !cmdCodes.trim()) {
      alert('请填写年份范围和 cmdCode 编码');
      return;
    }
    setRunning(true);
    setActiveDownloadMode(downloadMode);
    setLogs([]);
    lastLogCount.current = 0;
    downloadModalShownRef.current = false;
    setDownloadModal(null);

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
      download_mode: downloadMode,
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
      saveYearRangeHistory(yearRange.trim());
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
          if (!downloadModalShownRef.current) {
            downloadModalShownRef.current = true;
            const title = data.status === 'completed' ? '下载完成'
              : data.status === 'error' ? '下载出错' : '下载已停止';
            const message = data.status === 'completed'
              ? `共下载 ${(data.rows_processed || 0).toLocaleString()} 条匹配记录`
              : data.status === 'error'
                ? data.error || data.message || '未知错误'
                : '下载任务已停止。';
            setDownloadModal({ title, message, outputDir: data.output_dir || '' });
          }
        }
      } catch {/* ignore */}
    }, 1000);

    logPollRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/download/logs');
        const data: { timestamp: string; message: string }[] = await res.json();
        if (data.length > lastLogCount.current) {
          setLogs((previous) => [...previous, ...data.slice(lastLogCount.current)]);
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
    const el = logContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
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

  /* ── 数据清洗：开始运行 ── */
  const handleCleanStart = async (startStep?: string) => {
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
      const requestBody = startStep
        ? { output_root: normalizedOutputRoot, start_step: Number(startStep) }
        : { output_root: normalizedOutputRoot };
      const res = await fetch('/api/download/clean-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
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
        // isStopping 保持 true，由轮询检测到后台真正停止后再重置
      } else {
        setCleanProgress(prev => ({ ...prev, message: data.error || '停止请求失败' }));
        setIsStopping(false);
      }
    } catch {
      setCleanProgress(prev => ({ ...prev, message: '网络错误：无法连接到后端' }));
      setIsStopping(false);
    }
  };

  /* ── 数据清洗：重置 ── */
  const handleCleanReset = () => {
    setCleanProgress({
      status: 'idle', current_step: 0, step_id: 0, total_steps: 0,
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
        const hasStopped = data.status !== 'running' && data.status !== 'idle';
        const becameIdle = data.status === 'idle' && cleanRunningRef.current;
        if (hasStopped || becameIdle) {
          if (cleanPollRef.current) clearInterval(cleanPollRef.current);
          if (cleanLogPollRef.current) clearInterval(cleanLogPollRef.current);
          setCleanRunning(false);
          setIsStopping(false);
          // stopped 状态自动重置，completed / error 保留卡片让用户查看结果
          if (data.status === 'stopped') {
            setCleanProgress({
              status: 'idle', current_step: 0, step_id: 0, total_steps: 0,
              step_name: '', progress: 0, message: '', output_root: '',
              error: null,
            });
            setCleanLogs({});
            setSelectedLogStep(0);
            lastCleanLogCount.current = 0;
          }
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

  const pct = progress.queries_total > 0 ? Math.round((progress.queries_completed / progress.queries_total) * 100) : 0;
  const isDone = progress.status === 'completed';
  const isError = progress.status === 'error';
  const isStopped = progress.status === 'stopped';

  return (
    <div className="min-h-screen">
      {downloadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="download-modal-title">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-full ${downloadModal.title === '下载出错' ? 'bg-red-100 text-red-600 dark:bg-red-500/15 dark:text-red-300' : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>
              {downloadModal.title === '下载出错' ? <AlertCircle className="h-6 w-6" /> : <CheckCircle2 className="h-6 w-6" />}
            </div>
            <h2 id="download-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">{downloadModal.title}</h2>
            <p className="mt-2 break-words text-sm leading-6 text-slate-600 dark:text-slate-300">{downloadModal.message}</p>
            {downloadModal.outputDir && (
              <p className="mt-3 break-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">{downloadModal.outputDir}</p>
            )}
            <button onClick={() => setDownloadModal(null)} className="mt-6 w-full rounded-xl bg-[#0080ff] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#006fe0]">
              确定
            </button>
          </div>
        </div>
      )}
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
                      list="year-range-history"
                      autoComplete="off"
                      placeholder="例如：2026 或 2023-2026"
                      disabled={running}
                      className="form-input-field"
                    />
                    <datalist id="year-range-history">
                      {recentYearRanges.map((value) => <option key={value} value={value} />)}
                    </datalist>
                  </FormField>

                  {/* 右列第一、二行：cmdCode */}
                  <div className="lg:row-span-2">
                    <FormField
                      label="HS Code"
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

                  {/* 右列第三行：上传区和开始下载按钮 */}
                  <div className="lg:col-start-2 lg:row-start-3 pt-[1.875rem]">
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        className="form-input-field group relative flex h-11 flex-1 items-center justify-center gap-2 py-0 cursor-pointer text-center text-gray-500 dark:text-gray-400 hover:border-[#0080ff] hover:text-[#0080ff]"
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".csv,.xlsx"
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
                            <Upload className="w-4 h-4 text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]" />
                            <span className="text-sm font-medium text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]">点击上传 HSCode</span>
                          </>
                        )}
                      </label>
                      
                      {!running ? (
                        <>
                          <button
                            onClick={() => handleStart('data')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-gray-300/70 dark:border-white/15 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-gray-900 hover:text-white hover:border-gray-900 active:scale-[0.96] transition-all cursor-pointer shadow-sm hover:shadow-lg hover:shadow-gray-900/20"
                          >
                            <Database className="w-4 h-4" />
                            Data API下载
                          </button>
                          <button
                            onClick={() => handleStart('bulk')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#0080ff] border border-[#0080ff] text-white text-sm font-semibold hover:bg-[#006fe0] hover:border-[#006fe0] active:scale-[0.96] transition-all cursor-pointer shadow-sm hover:shadow-lg hover:shadow-blue-500/20"
                          >
                            <HardDrive className="w-4 h-4" />
                            Bulk API下载
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={handleStop}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-red-300/60 dark:border-red-400/30 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-red-500 hover:text-white hover:border-red-500 active:scale-[0.96] transition-all cursor-pointer shadow-sm"
                        >
                          <Square className="w-3.5 h-3.5" />
                          停止
                        </button>
                      )}
                    </div>
                  </div>

                  <FormField
                    label="国家代码（可选）"
                    icon={<Globe className="w-4 h-4" />}
                    color="#8b00ff"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="text"
                        value={countries}
                        onChange={(e) => setCountries(e.target.value)}
                        placeholder="例如：CHN"
                        disabled={running}
                        className="form-input-field flex-1"
                      />
                      <label
                        className="group relative flex h-11 items-center justify-center gap-1.5 px-3 py-0 cursor-pointer text-center text-gray-500 dark:text-gray-400 hover:border-[#0080ff] hover:text-[#0080ff] border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1a2332] rounded-lg transition-all"
                      >
                        <input
                          type="file"
                          accept=".csv"
                          onChange={handleCountryCodeUpload}
                          disabled={running || uploadingCountries}
                          className="absolute inset-0 opacity-0 cursor-pointer"
                        />
                        {uploadingCountries ? (
                          <>
                            <div className="w-3.5 h-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                            <span className="text-xs text-blue-600 dark:text-blue-400 font-medium">解析中</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]" />
                            <span className="text-xs font-medium text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]">上传 CSV</span>
                          </>
                        )}
                      </label>
                    </div>
                  </FormField>

                  <FormField
                    label="输出目录"
                    icon={<HardDrive className="w-4 h-4" />}
                    color="#F59E0B"
                    className="lg:col-start-1 lg:row-start-3"
                  >
                    <label
                      className="form-input-field group relative flex h-11 items-center justify-center gap-2 py-0 cursor-pointer text-center text-gray-500 dark:text-gray-400 hover:border-[#0080ff] hover:text-[#0080ff]"
                    >
                      <input
                        type="text"
                        value={outputDir}
                        onChange={(e) => setOutputDir(e.target.value)}
                        placeholder="点击选择"
                        disabled={running}
                        onClick={handleSelectDirectory}
                        readOnly
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                      {selectingDir ? (
                        <> 
                          <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                          <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">选择中...</span>
                        </>
                      ) : outputDir ? (
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">{outputDir}</span>
                      ) : (
                        <span className="text-sm font-medium text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]">点击选择</span>
                      )}
                    </label>
                  </FormField>
                </div>



                {/* ═══ 进度区域 ═══ */}
                {(running || isDone || isError || isStopped) && (
                  <div className="mt-6">
                    <style>{`
                      @keyframes download-card-glow {
                        0%, 100% { box-shadow: 0 24px 60px rgba(34,211,238,0.08), 0 18px 42px rgba(15,23,42,0.08), inset 0 1px 0 rgba(255,255,255,0.7); }
                        50% { box-shadow: 0 28px 72px rgba(14,165,233,0.14), 0 20px 50px rgba(15,23,42,0.1), inset 0 1px 0 rgba(255,255,255,0.82); }
                      }
                      @keyframes download-shimmer {
                        0% { background-position: -200% 0; }
                        100% { background-position: 200% 0; }
                      }
                    `}</style>

                    <div
                      className={`relative overflow-hidden rounded-[2rem] border border-cyan-100/80 bg-[linear-gradient(135deg,rgba(255,255,255,0.94),rgba(244,251,255,0.92)_42%,rgba(239,248,255,0.96))] p-6 sm:p-8 shadow-[0_18px_48px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.78)] backdrop-blur-xl dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.9),rgba(15,23,42,0.84))] ${running ? '' : 'shadow-[0_22px_56px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.82)]'}`}
                      style={running ? { animation: 'download-card-glow 3s ease-in-out infinite' } : undefined}
                    >
                      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_16%_12%,rgba(34,211,238,0.18),transparent_22%),radial-gradient(circle_at_88%_88%,rgba(59,130,246,0.08),transparent_24%)]" />
                      <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent" />

                    {/* 进度条 */}
                      <div className="relative space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-semibold text-slate-700 dark:text-slate-200">
                            {activeDownloadMode === 'bulk' ? 'Bulk API 下载进度' : 'Data API 下载进度'}
                          </span>
                          <span className={`text-2xl font-semibold tabular-nums ${isDone ? 'text-emerald-600 dark:text-emerald-400' : isError ? 'text-red-500' : isStopped ? 'text-amber-500' : 'text-cyan-700 dark:text-cyan-300'}`}>
                            {pct}%
                          </span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-[linear-gradient(90deg,rgba(226,232,240,0.85),rgba(219,234,254,0.8))] shadow-[inset_0_1px_3px_rgba(15,23,42,0.08)] dark:bg-white/10">
                          <div
                            className={`h-full rounded-full transition-all duration-700 ease-out ${
                              isDone ? 'bg-[linear-gradient(90deg,#c4f1ff_0%,#7dd3fc_18%,#22d3ee_52%,#06b6d4_100%)] shadow-[0_0_18px_rgba(34,211,238,0.24)]' :
                              isError ? 'bg-gradient-to-r from-red-500 to-red-400' :
                              isStopped ? 'bg-gradient-to-r from-yellow-500 to-amber-400' :
                              'bg-[linear-gradient(90deg,#c4f1ff_0%,#7dd3fc_12%,#22d3ee_38%,#06b6d4_72%,#0ea5e9_100%)] shadow-[0_0_18px_rgba(34,211,238,0.28)]'
                            }`}
                            style={{
                              width: `${pct}%`,
                              ...((running || isDone) ? {
                                backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0.28) 0%, rgba(103,232,249,0.92) 22%, rgba(34,211,238,1) 50%, rgba(14,165,233,0.96) 74%, rgba(255,255,255,0.28) 100%)',
                                backgroundSize: '200% 100%',
                                animation: running ? 'download-shimmer 2s ease-in-out infinite' : 'download-shimmer 3.2s ease-in-out infinite',
                              } : {}),
                            }}
                          />
                        </div>
                      </div>

                    {/* 状态信息 */}
                    {(isError || isStopped) && (
                        <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/70 px-4 py-3 text-sm shadow-sm dark:border-white/10 dark:bg-white/5">
                          {isError && <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />}
                          {isStopped && <Pause className="w-4 h-4 text-yellow-500 shrink-0" />}
                          <span className={
                            isError ? 'text-red-500 font-medium' :
                            'text-yellow-600 dark:text-yellow-400 font-medium'
                          }>
                            {progress.message}
                          </span>
                        </div>
                    )}

                    {/* 统计卡片 */}
                    <div className="grid grid-cols-3 gap-3 pt-1">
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
                      <div className="rounded-2xl border border-red-200/60 bg-red-50/80 p-3 text-xs text-red-600 dark:border-red-800/20 dark:bg-red-900/10 dark:text-red-400">
                        {progress.error}
                      </div>
                    )}
                    </div>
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
                    {/* tqdm 风格实时状态行：覆盖更新，不计入历史日志 */}
                    <div
                      className={`flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-200/60 dark:border-gray-700/30 font-mono text-xs ${
                        running
                          ? 'bg-cyan-500/5 text-cyan-600 dark:text-cyan-300'
                          : isDone
                            ? 'bg-emerald-500/5 text-emerald-600 dark:text-emerald-400'
                            : 'bg-gray-500/5 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      <span className={`inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent ${running ? 'animate-spin' : ''}`} />
                      <span className="truncate">
                        {running
                          ? (logs.length > 0 ? logs[logs.length - 1].message : '正在启动下载任务...')
                          : isDone ? `下载完成 — 共 ${progress.rows_processed.toLocaleString()} 条匹配记录`
                          : isError ? `下载出错: ${progress.message || ''}`
                          : isStopped ? '已停止'
                          : '等待任务启动...'}
                      </span>
                    </div>
                    {/* 日志内容 */}
                    <div ref={logContainerRef} className="bg-[#0d1117] p-4 h-64 overflow-y-auto font-mono text-xs leading-relaxed scroll-smooth">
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
                {/* 清洗目录选择 */}
                <div className="space-y-1.5 mb-6">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
                      <span className="flex items-center justify-center w-5 h-5 rounded-md text-white text-[10px]" style={{ backgroundColor: '#F59E0B' }}>
                        <HardDrive className="w-4 h-4" />
                      </span>
                      清洗目录
                    </label>
                    
                    {/* 目录选择和开始按钮同一行 */}
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        className="form-input-field group relative flex h-11 flex-1 items-center justify-center gap-2 py-0 cursor-pointer text-center text-gray-500 dark:text-gray-400 hover:border-[#0080ff] hover:text-[#0080ff]"
                      >
                        <input
                          type="text"
                          value={cleanOutputDir}
                          onChange={(e) => setCleanOutputDir(e.target.value)}
                          placeholder={outputDir || '点击选择'}
                          disabled={cleanRunning}
                          onClick={handleCleanSelectDir}
                          readOnly
                          className="absolute inset-0 opacity-0 cursor-pointer"
                        />
                        {cleanSelectingDir ? (
                          <> 
                            <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                            <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">选择中...</span>
                          </>
                        ) : cleanOutputDir || outputDir ? (
                          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">{cleanOutputDir || outputDir}</span>
                        ) : (
                          <span className="text-sm font-medium text-gray-500 dark:text-gray-400 transition-colors group-hover:text-[#0080ff]">点击选择</span>
                        )}
                      </label>

                      {cleanProgress.status === 'idle' && (
                        <div className="flex h-11 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white/5 text-gray-700 shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-[#0080ff] dark:border-white/10 dark:bg-white/[0.03] dark:text-gray-300">
                          <label className="group relative flex w-[220px] items-center justify-center text-center text-gray-500 hover:text-[#0080ff] dark:text-gray-400">
                            <select
                              value={cleanStartStep}
                              onChange={(e) => setCleanStartStep(e.target.value)}
                              disabled={cleanRunning}
                              className="h-full w-full appearance-none bg-transparent px-10 text-center text-sm font-medium text-gray-700 outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-gray-300"
                              style={{ textAlignLast: 'center' }}
                            >
                              {CLEAN_STEPS.map(step => (
                                <option key={step.id} value={String(step.id)}>
                                  {step.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4 text-gray-400 transition-colors group-hover:text-[#0080ff] dark:text-gray-500" />
                          </label>
                          <button
                            onClick={() => handleCleanStart(cleanStartStep)}
                            className="inline-flex items-center justify-center gap-1.5 border-l border-[#0072e6] bg-[#0080ff] px-4 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(0,128,255,0.18),inset_0_1px_0_rgba(255,255,255,0.24)] transition-all hover:bg-[#006fe0] hover:shadow-[0_10px_22px_rgba(0,128,255,0.26),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] active:bg-[#005fc0] dark:border-[#0072e6]"
                          >
                            <Play className="h-3.5 w-3.5" />
                            执行
                          </button>
                        </div>
                      )}
                      
                      {/* 一键清洗按钮 */}
                      {cleanProgress.status === 'idle' && (
                        <button
                          onClick={() => handleCleanStart()}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/40 dark:bg-white/10 backdrop-blur-md border border-gray-300/70 dark:border-white/15 text-gray-700 dark:text-gray-200 text-sm font-semibold hover:bg-gray-900 hover:text-white hover:border-gray-900 active:scale-[0.96] transition-all cursor-pointer shadow-sm hover:shadow-lg hover:shadow-gray-900/20"
                        >
                          <Play className="w-4 h-4" />
                          一键清洗
                        </button>
                      )}
                    </div>
                  </div>

                {/* ═══ 非空闲状态：进度显示 ═══ */}
                {(cleanRunning || cleanProgress.status === 'completed' || cleanProgress.status === 'error' || cleanProgress.status === 'stopped') && cleanProgress.status !== 'idle' && (
                  <div className="mt-6 space-y-6">
                    <style>{`
                      @keyframes glow-pulse {
                        0%, 100% { box-shadow: 0 24px 60px rgba(34,211,238,0.08), 0 18px 42px rgba(15,23,42,0.08), inset 0 1px 0 rgba(255,255,255,0.7); }
                        50% { box-shadow: 0 28px 72px rgba(14,165,233,0.14), 0 20px 50px rgba(15,23,42,0.1), inset 0 1px 0 rgba(255,255,255,0.82); }
                      }
                      @keyframes shimmer-slide {
                        0% { background-position: -200% 0; }
                        100% { background-position: 200% 0; }
                      }
                      @keyframes dot-bounce {
                        0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
                        40% { opacity: 1; transform: scale(1); }
                      }
                      @keyframes scale-in {
                        0% { transform: scale(0); opacity: 0; }
                        100% { transform: scale(1); opacity: 1; }
                      }
                    `}</style>

                    {/* 进度卡片 */}
                    {(cleanRunning || cleanProgress.status === 'completed' || cleanProgress.status === 'error' || cleanProgress.status === 'stopped') && cleanProgress.status !== 'idle' && (
                        <div
                          className={`relative w-full overflow-hidden rounded-[2rem] border border-cyan-100/80 bg-[linear-gradient(135deg,rgba(255,255,255,0.94),rgba(244,251,255,0.92)_42%,rgba(239,248,255,0.96))] p-8 sm:p-10 shadow-[0_18px_48px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.78)] backdrop-blur-xl dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.9),rgba(15,23,42,0.84))] ${cleanRunning ? '' : 'shadow-[0_22px_56px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.82)]'}`}
                          style={cleanRunning ? { animation: 'glow-pulse 3s ease-in-out infinite' } : undefined}
                        >
                          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_18%,rgba(34,211,238,0.16),transparent_22%),radial-gradient(circle_at_82%_82%,rgba(59,130,246,0.08),transparent_24%)]" />
                          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent" />

                          <div className="relative mb-5 text-sm font-medium text-cyan-700 dark:text-emerald-300/80">
                            <div className="flex items-center justify-between">
                              {cleanRunning ? (
                                <span className="inline-flex items-center gap-2 rounded-full border border-cyan-200/90 bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(236,252,255,0.88))] px-4 py-2 text-[13px] font-semibold tracking-[0.14em] text-cyan-800 shadow-[0_6px_18px_rgba(34,211,238,0.12)] dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-200">
                                  STEP <span className="font-bold tabular-nums">{String(cleanProgress.current_step).padStart(2, '0')}</span> / {cleanProgress.total_steps || STEP_NAMES.length}
                                  <span className="ml-2 inline-flex gap-0.5">
                                    <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" style={{ animation: 'dot-bounce 1.4s ease-in-out infinite' }} />
                                    <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" style={{ animation: 'dot-bounce 1.4s ease-in-out 0.2s infinite' }} />
                                    <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" style={{ animation: 'dot-bounce 1.4s ease-in-out 0.4s infinite' }} />
                                  </span>
                                </span>
                              ) : <span />}
                              {cleanRunning && (
                                <button
                                  onClick={handleCleanStop}
                                  disabled={isStopping}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200/90 bg-[linear-gradient(180deg,rgba(255,255,255,0.94),rgba(255,244,247,0.92))] px-4 py-2 text-xs font-semibold text-rose-600 shadow-[0_8px_20px_rgba(244,63,94,0.10)] transition-all hover:border-rose-300 hover:bg-rose-50 active:scale-[0.95] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed dark:border-rose-400/25 dark:bg-white/5 dark:text-rose-300 dark:hover:bg-rose-400/10"
                                >
                                  {isStopping ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      停止中...
                                    </>
                                  ) : (
                                    <>
                                      <Square className="w-3.5 h-3.5" />
                                      停止任务
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="relative mb-10 text-center">
                            {cleanProgress.status === 'completed' ? (
                              <div className="flex flex-col items-center gap-4">
                                <div
                                  className="flex h-20 w-20 items-center justify-center rounded-[1.75rem] border border-cyan-200 bg-[linear-gradient(135deg,rgba(255,255,255,0.96),rgba(236,254,255,0.92))] shadow-[0_16px_38px_rgba(34,211,238,0.14)] dark:border-emerald-300/10 dark:from-emerald-400/8 dark:via-transparent dark:to-teal-400/6 dark:shadow-[0_12px_30px_rgba(16,185,129,0.12)]"
                                  style={{ animation: 'scale-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards' }}
                                >
                                  <CheckCircle2 className="h-11 w-11 text-cyan-700 dark:text-emerald-300" strokeWidth={2.2} />
                                </div>
                                <span className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">清洗完成</span>
                              </div>
                            ) : (
                              <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
                                {cleanProgress.step_name || STEP_NAMES[(cleanProgress.step_id || cleanProgress.current_step || 1) - 1] || (cleanRunning ? 'Processing...' : 'Data Clean')}
                              </h2>
                            )}
                          </div>

                          <div className="relative mb-4">
                            <div className="h-3 w-full overflow-hidden rounded-full bg-[linear-gradient(90deg,rgba(226,232,240,0.85),rgba(219,234,254,0.8))] shadow-[inset_0_1px_3px_rgba(15,23,42,0.08)] dark:bg-white/10">
                              <div
                                className="h-full rounded-full bg-[linear-gradient(90deg,#c4f1ff_0%,#4ade80_8%,#22d3ee_38%,#06b6d4_72%,#0ea5e9_100%)] transition-all duration-700 ease-out shadow-[0_0_18px_rgba(34,211,238,0.28)]"
                                style={{
                                  width: `${cleanProgress.progress}%`,
                                  ...(cleanRunning ? {
                                    backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0.3) 0%, rgba(103,232,249,0.92) 22%, rgba(34,211,238,1) 50%, rgba(14,165,233,0.96) 74%, rgba(255,255,255,0.3) 100%)',
                                    backgroundSize: '200% 100%',
                                    animation: 'shimmer-slide 2s ease-in-out infinite',
                                  } : {}),
                                }}
                              />
                            </div>
                          </div>

                          <div className="mb-8 flex items-center justify-between">
                            <span className="text-base text-slate-500 dark:text-slate-300">Progress</span>
                            <span className="text-xl font-semibold tabular-nums text-cyan-700 dark:text-emerald-400">
                              {cleanProgress.progress.toFixed(2)}%
                            </span>
                          </div>

                          <div className="space-y-3">
                            {cleanProgress.status === 'error' && cleanProgress.error && (
                              <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-3 text-sm leading-relaxed text-rose-700 dark:border-rose-400/20 dark:bg-rose-950/20 dark:text-rose-300">
                                {cleanProgress.error}
                              </div>
                            )}
                          </div>
                        </div>
                    )}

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
    <div className="relative overflow-hidden rounded-xl border border-cyan-100/80 bg-[linear-gradient(180deg,rgba(255,255,255,0.9),rgba(246,251,255,0.86))] p-3 text-center shadow-[0_8px_22px_rgba(15,23,42,0.04),inset_0_1px_0_rgba(255,255,255,0.72)] dark:border-white/10 dark:bg-white/5">
      <div className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-cyan-200/60 to-transparent" />
      <div className="mb-1 flex justify-center">
        <span
          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-white/80 shadow-[0_6px_16px_rgba(15,23,42,0.05)] dark:border-white/10 dark:bg-white/5"
          style={{ color }}
        >
          {icon}
        </span>
      </div>
      <div className="mb-0.5 text-[10px] text-slate-400 dark:text-gray-500">{label}</div>
      <div className="text-sm font-bold tabular-nums text-slate-800 dark:text-gray-100">{value}</div>
    </div>
  );
}
