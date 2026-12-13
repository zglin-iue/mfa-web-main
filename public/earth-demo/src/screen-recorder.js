/**
 * 页面录屏模块（2026-10-26）
 *
 * 两种画面来源：
 *   1) 系统屏幕：navigator.mediaDevices.getDisplayMedia()，浏览器会弹出「选择要共享的屏幕 / 窗口」，
 *      录下来的是整个桌面或某个窗口（含页面 UI），最贴近「录系统屏幕界面」。
 *   2) 地球画面：canvas.captureStream()，直接录 WebGL 画布，不弹权限框、不依赖系统录屏能力，
 *      用于内嵌浏览器/Electron 不支持 getDisplayMedia 的环境（此时只录地球，不录周围的 UI）。
 *
 * 结束录制后自动做两件事：
 *   · 触发浏览器下载（<a download>，无弹窗、无需再点保存）；
 *   · 如果本地 Node 服务在（POST /api/recording 可用），再另存一份到项目 data/recordings/。
 * 用户主动取消系统录屏的权限框时不会偷偷回退到画布录制，只提示「已取消录屏」；
 * 如果选择框根本没机会出现（内嵌浏览器 / Electron 没实现系统共享、iframe 权限策略禁用 display-capture），
 * 自动改录地球画面，并在提示里写明原因（见 screenCaptureEnvironment()）。
 */

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm'
];

// 30 分钟上限：MediaRecorder 的分片全在内存里，不封顶会先把标签页拖垮，而不是先存下视频。
const DEFAULT_MAX_DURATION_MS = 30 * 60 * 1000;
const RECORDER_CHUNK_MS = 1000;
const UPLOAD_TIMEOUT_MS = 120 * 1000;
const UPLOAD_ENDPOINT = '/api/recording';

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const isTypeSupported =
    typeof MediaRecorder.isTypeSupported === 'function'
      ? MediaRecorder.isTypeSupported.bind(MediaRecorder)
      : () => true;
  return MIME_CANDIDATES.find((type) => isTypeSupported(type)) || '';
}

function extensionForMime(mime) {
  return /mp4/i.test(String(mime || '')) ? 'mp4' : 'webm';
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function fileTimestamp(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // 下载是异步读 blob 的，不能马上 revoke；大文件读到一半就撤销会中断下载。
  window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}

/**
 * 系统录屏能力体检：用来区分「用户点了取消」和「当前环境根本没能力录屏」。
 * 内嵌浏览器（Electron / iframe）里 getDisplayMedia 往往直接抛 NotAllowedError，
 * 既不弹选择框、也不是用户取消，旧版会误报「已取消录屏」。
 */
export function screenCaptureEnvironment() {
  const info = {
    mediaDevices: false,
    getDisplayMedia: false,
    secureContext: false,
    embedded: false,
    policyAllows: null,
    electron: false,
    userAgent: ''
  };
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return info;
  info.userAgent = String(navigator.userAgent || '');
  info.electron = /Electron/i.test(info.userAgent);
  info.secureContext = Boolean(window.isSecureContext);
  info.mediaDevices = Boolean(navigator.mediaDevices);
  info.getDisplayMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  try {
    info.embedded = window.top !== window.self;
  } catch {
    info.embedded = true; // 跨域 iframe 连 window.top 都读不到，也算嵌套
  }
  const policy =
    typeof document !== 'undefined' ? document.permissionsPolicy || document.featurePolicy : null;
  if (policy && typeof policy.allowsFeature === 'function') {
    try {
      info.policyAllows = policy.allowsFeature('display-capture');
    } catch {
      info.policyAllows = null;
    }
  }
  return info;
}

export function createScreenRecorder(options = {}) {
  const getCanvas = typeof options.getCanvas === 'function' ? options.getCanvas : () => null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
  const maxDurationMs =
    Number(options.maxDurationMs) > 0 ? Number(options.maxDurationMs) : DEFAULT_MAX_DURATION_MS;
  const uploadEndpoint =
    typeof options.uploadEndpoint === 'string' && options.uploadEndpoint
      ? options.uploadEndpoint
      : UPLOAD_ENDPOINT;

  const isSupported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';

  const state = {
    supported: isSupported,
    phase: 'idle', // idle | starting | recording | saving | saved | error
    source: null, // screen | earth
    fallback: false,
    startedAt: 0,
    elapsedMs: 0,
    bytes: 0,
    chunkCount: 0,
    mimeType: '',
    autoStopped: false,
    lastResult: null,
    lastError: '',
    lastErrorKind: '', // screen-cancelled | screen-denied | ''
    lastErrorName: '',
    lastErrorDetail: '',
    captureNote: '' // 回退到地球画面时的说明，UI 直接显示
  };

  let recorder = null;
  let stream = null;
  let chunks = [];
  let lastBlob = null;
  let stopTimer = 0;
  let stopResolve = null;
  let finalizing = false;

  function snapshot() {
    const live =
      state.startedAt && (state.phase === 'recording' || state.phase === 'saving')
        ? Date.now() - state.startedAt
        : state.elapsedMs;
    return { ...state, elapsedMs: live };
  }

  function emit(phase, patch = {}) {
    state.phase = phase;
    Object.assign(state, patch);
    if (state.startedAt && (phase === 'recording' || phase === 'saving')) {
      state.elapsedMs = Date.now() - state.startedAt;
    }
    onEvent(snapshot());
  }

  function clearStopTimer() {
    if (!stopTimer) return;
    window.clearTimeout(stopTimer);
    stopTimer = 0;
  }

  function handleTrackEnded() {
    // 用户在浏览器地址栏点「停止共享」时，轨道自己结束——这时也要把视频收尾保存。
    if (state.phase === 'recording') void stop();
  }

  function captureCanvasStream() {
    const canvas = getCanvas();
    if (!canvas || typeof canvas.captureStream !== 'function') return null;
    try {
      return canvas.captureStream(60);
    } catch {
      return null;
    }
  }

  function stopStream() {
    if (!stream) return;
    const tracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
    tracks.forEach((track) => {
      try {
        track.removeEventListener('ended', handleTrackEnded);
      } catch {
        /* 忽略 */
      }
      try {
        track.stop();
      } catch {
        /* 忽略 */
      }
    });
    stream = null;
  }

  function canUpload() {
    return (
      typeof location !== 'undefined' &&
      /^https?:$/.test(location.protocol) &&
      typeof fetch === 'function'
    );
  }

  async function upload(blob, fileName) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
    try {
      const response = await fetch(uploadEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': blob.type || 'application/octet-stream',
          'X-Recording-Name': fileName
        },
        body: blob,
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json().catch(() => null);
      return (payload && payload.file) || '';
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function finalize() {
    if (finalizing) return;
    finalizing = true;
    clearStopTimer();
    stopStream();

    const durationMs = state.startedAt ? Math.max(0, Date.now() - state.startedAt) : 0;
    const mimeType = state.mimeType || 'video/webm';
    const blob = new Blob(chunks, { type: mimeType });
    const chunkCount = chunks.length;
    chunks = [];

    try {
      if (!blob.size) {
        state.lastError = '录制时间太短，没有生成视频。';
        emit('error', { lastError: state.lastError, elapsedMs: durationMs, startedAt: 0 });
        return;
      }

      const extension = extensionForMime(mimeType);
      const sourceTag = state.source === 'screen' ? 'screen' : 'earth';
      const fileName = `${sourceTag}-recording-${fileTimestamp()}.${extension}`;
      const result = {
        fileName,
        size: blob.size,
        mimeType: blob.type || mimeType,
        durationMs,
        source: state.source,
        fallback: state.fallback,
        autoStopped: state.autoStopped,
        downloadTriggered: false,
        downloadError: '',
        serverFile: '',
        serverError: '',
        chunkCount
      };

      lastBlob = blob;

      try {
        triggerDownload(blob, fileName);
        result.downloadTriggered = true;
      } catch (error) {
        result.downloadError = String((error && error.message) || error);
      }

      // 另存到项目目录是「锦上添花」：服务没重启 / 不是 node server 时静默失败，不吓用户。
      if (canUpload()) {
        try {
          result.serverFile = await upload(blob, fileName);
        } catch (error) {
          result.serverError = String((error && error.message) || error);
        }
      }

      state.lastResult = result;
      state.startedAt = 0;
      emit('saved', { lastResult: result, elapsedMs: durationMs, startedAt: 0 });
    } finally {
      finalizing = false;
      if (stopResolve) {
        const resolve = stopResolve;
        stopResolve = null;
        resolve(state.lastResult);
      }
    }
  }

  async function start(prefer = 'screen') {
    if (!isSupported) {
      emit('error', { lastError: '当前浏览器不支持 MediaRecorder，无法录屏。' });
      return { ok: false, reason: 'unsupported' };
    }
    if (state.phase === 'starting' || state.phase === 'recording' || state.phase === 'saving') {
      return { ok: false, reason: 'busy' };
    }

    lastBlob = null;
    emit('starting', {
      source: null,
      fallback: false,
      bytes: 0,
      chunkCount: 0,
      mimeType: '',
      autoStopped: false,
      lastError: '',
      lastErrorKind: '',
      lastErrorName: '',
      lastErrorDetail: '',
      captureNote: ''
    });

    let captured = null;
    let source = null;
    let fallback = false;
    let captureError = '';
    let captureNote = '';
    const environment = screenCaptureEnvironment();

    if (prefer !== 'earth' && environment.getDisplayMedia) {
      if (environment.policyAllows === false) {
        // iframe 没给 allow="display-capture"：选择框永远不会出现，直接改录地球画面。
        fallback = true;
        captureError = 'display-capture 被页面的权限策略（Permissions Policy）禁用';
        captureNote = '页面内嵌在 iframe 里，系统录屏被权限策略禁用';
      } else {
        const requestedAt = Date.now();
        try {
          // 注意：这里必须保持「点击后第一个 await 就是 getDisplayMedia」，否则用户激活会过期。
          captured = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 60, max: 60 } },
            audio: false
          });
          source = 'screen';
        } catch (error) {
          const name = (error && error.name) || '';
          const detail = String((error && error.message) || name || error);
          const reason = `${name}${detail && detail !== name ? `: ${detail}` : ''}`;
          if (
            name === 'NotAllowedError' ||
            name === 'AbortError' ||
            name === 'PermissionDeniedError'
          ) {
            // 选择框在 700ms 内就被拒 / Electron 环境 → 不是用户点的取消，而是环境没有系统录屏能力。
            const deniedByEnvironment = environment.electron || Date.now() - requestedAt < 700;
            if (!deniedByEnvironment) {
              emit('idle', {
                lastError: '已取消录屏',
                lastErrorKind: 'screen-cancelled',
                lastErrorName: name,
                lastErrorDetail: detail
              });
              return { ok: false, reason: 'cancelled' };
            }
            fallback = true;
            captureError = reason;
            captureNote = environment.electron
              ? `当前是 Electron 内嵌浏览器，系统录屏不可用（${name}）`
              : `系统录屏没弹出选择框就被拒绝（${name}）`;
          } else {
            // 其余错误（NotSupportedError / TypeError / NotFoundError…）说明当前环境没有系统录屏能力，
            // 静默回退到地球画面，并让 UI 明确告诉用户「这次录的是地球画面」。
            fallback = true;
            captureError = reason;
            captureNote = `当前环境不支持系统录屏（${name || '未知错误'}）`;
          }
        }
      }
    } else if (prefer !== 'earth' && !environment.getDisplayMedia) {
      fallback = true;
      captureNote = environment.secureContext
        ? '当前浏览器没有系统录屏接口（getDisplayMedia 不可用）'
        : '当前页面不是安全上下文（https / localhost），系统录屏不可用';
    }

    if (!captured) {
      captured = captureCanvasStream();
      source = 'earth';
    }

    if (!captured) {
      emit('error', {
        lastError: captureError
          ? `无法获取录屏画面：${captureError}`
          : '无法获取录屏画面：系统录屏不可用，画布也无法录制。'
      });
      return { ok: false, reason: 'no-source' };
    }

    stream = captured;
    const videoTrack = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks()[0] : null;
    if (!videoTrack) {
      stopStream();
      emit('error', { lastError: '无法获取录屏画面：视频轨道为空。' });
      return { ok: false, reason: 'no-track' };
    }

    try {
      // 屏幕内容优先保清晰度（文字/线条），别让编码器为了省码率把它糊掉。
      videoTrack.contentHint = 'detail';
    } catch {
      /* 老浏览器没有这个属性 */
    }

    const trackSettings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
    const canvas = getCanvas();
    const width = Number(trackSettings.width) || Number(canvas && canvas.width) || 1920;
    const height = Number(trackSettings.height) || Number(canvas && canvas.height) || 1080;
    const frameRate = Number(trackSettings.frameRate) || 60;
    const bitrate = Math.round(
      Math.min(24000000, Math.max(4000000, width * height * frameRate * 0.09))
    );

    const preferredMime = pickMimeType();
    state.mimeType = preferredMime;
    chunks = [];

    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, videoBitsPerSecond: bitrate })
        : new MediaRecorder(stream);
    } catch (error) {
      try {
        recorder = new MediaRecorder(stream);
      } catch (secondError) {
        stopStream();
        emit('error', {
          lastError: `无法开始录制：${(secondError && secondError.message) || secondError}`
        });
        return { ok: false, reason: 'recorder-failed' };
      }
    }

    recorder.ondataavailable = (event) => {
      if (!event.data || !event.data.size) return;
      chunks.push(event.data);
      state.bytes += event.data.size;
      state.chunkCount = chunks.length;
    };

    recorder.onerror = (event) => {
      state.lastError = ((event && event.error && event.error.message) || '录制过程中出错');
      if (state.phase === 'recording') void stop();
    };

    recorder.onstop = () => {
      void finalize();
    };

    state.startedAt = Date.now();
    state.elapsedMs = 0;
    state.mimeType = recorder.mimeType || preferredMime || 'video/webm';
    state.bytes = 0;
    state.chunkCount = 0;

    try {
      recorder.start(RECORDER_CHUNK_MS);
    } catch (error) {
      stopStream();
      recorder = null;
      emit('error', { lastError: `无法开始录制：${(error && error.message) || error}` });
      return { ok: false, reason: 'start-failed' };
    }

    if (typeof videoTrack.addEventListener === 'function') {
      videoTrack.addEventListener('ended', handleTrackEnded);
    }

    stopTimer = window.setTimeout(() => {
      state.autoStopped = true;
      void stop();
    }, maxDurationMs);

    emit('recording', { source, fallback, lastError: '', captureNote });
    return { ok: true, source, fallback, captureNote, mimeType: state.mimeType };
  }

  function stop() {
    if (state.phase !== 'recording') return Promise.resolve(state.lastResult);

    clearStopTimer();
    emit('saving', {});

    return new Promise((resolve) => {
      stopResolve = resolve;
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        else void finalize();
      } catch {
        void finalize();
      }
    });
  }

  function resave() {
    if (!lastBlob || !state.lastResult) return false;
    triggerDownload(lastBlob, state.lastResult.fileName);
    return true;
  }

  return {
    start,
    stop,
    resave,
    getState: snapshot,
    environment: screenCaptureEnvironment,
    elapsed: () => snapshot().elapsedMs,
    isRecording: () => state.phase === 'recording',
    isBusy: () => state.phase === 'starting' || state.phase === 'recording' || state.phase === 'saving',
    supported: isSupported
  };
}
