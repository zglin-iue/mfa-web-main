/**
 * 录屏 UI（2026-10-26）
 *
 * 独立模块：自己找 HUD 按钮、提示条和地球画布，不往 main.js 里塞代码（main.js 太大，改一处容易连带）。
 * 画面来源与保存逻辑在 screen-recorder.js；这里只负责按钮状态、计时和「已保存」提示。
 *
 * 行为：
 *   · 点「录屏」→ 浏览器弹出「选择要共享的屏幕 / 窗口」（getDisplayMedia）。
 *   · 当前环境不支持系统录屏时，自动回退为录地球画布（canvas.captureStream），并明确提示。
 *   · 再点一次「结束录制」→ 视频自动下载，并在本地 Node 服务可用时另存到 data/recordings/。
 *   · 录制中刷新/关闭页面会先弹浏览器确认框，避免误丢录像。
 */
import { createScreenRecorder, screenCaptureEnvironment } from './screen-recorder.js?v=screen-recorder-2';

const recordingButton = document.getElementById('toggle-recording');
const recordingToast = document.getElementById('recording-toast');
const recordingToastText = document.getElementById('recording-toast-text');
const recordingToastAction = document.getElementById('recording-toast-action');
const recordingToastClose = document.getElementById('recording-toast-close');

let recordingUiTimer = 0;
let recordingToastTimer = 0;
let activeToastAction = null;

function formatRecordingClock(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function formatRecordingSize(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function hideRecordingToast() {
  window.clearTimeout(recordingToastTimer);
  recordingToastTimer = 0;
  activeToastAction = null;
  if (recordingToast) recordingToast.classList.add('hidden');
}

/**
 * 提示条贴着左下角，但要始终留在底部 HUD 上方：
 * HUD 在窄窗口会折成两行甚至三行，写死 bottom 会压到最左边那颗按钮。
 */
function layoutRecordingToast() {
  if (!recordingToast) return;
  let bottom = 104;
  const hud = document.getElementById('hud');
  if (hud && hud.getBoundingClientRect().height > 0) {
    const hudTop = hud.getBoundingClientRect().top;
    bottom = Math.max(bottom, Math.round(window.innerHeight - hudTop + 12));
  }
  recordingToast.style.bottom = `${bottom}px`;
}

/**
 * 提示条文字超过最大宽度时只显示一行、右侧渐隐（2026-10-27 用户要求）。
 * 只有真的溢出才加 is-truncated，否则短提示（如「已取消录屏」）末尾不会莫名其妙变淡。
 */
function syncToastOverflow() {
  if (!recordingToast || !recordingToastText) return;
  layoutRecordingToast();
  const truncated =
    !recordingToast.classList.contains('hidden') &&
    recordingToastText.scrollWidth > recordingToastText.clientWidth + 1;
  recordingToast.classList.toggle('is-truncated', truncated);
  // 渐隐只是视觉效果，鼠标悬停仍能看到完整内容
  recordingToastText.title = truncated ? recordingToastText.textContent : '';
}

function showRecordingToast(message, options = {}) {
  if (!recordingToast || !recordingToastText) return;
  const { tone = 'info', actionLabel = '', action = null, autoHideMs = 0 } = options;
  recordingToastText.textContent = message;
  recordingToast.dataset.tone = tone;
  if (recordingToastAction) {
    recordingToastAction.textContent = actionLabel;
    recordingToastAction.classList.toggle('hidden', !actionLabel);
  }
  activeToastAction = typeof action === 'function' ? action : null;
  recordingToast.classList.remove('hidden');
  syncToastOverflow();
  window.clearTimeout(recordingToastTimer);
  recordingToastTimer = 0;
  if (autoHideMs > 0) {
    recordingToastTimer = window.setTimeout(hideRecordingToast, autoHideMs);
  }
}

function describeRecordingResult(result) {
  const meta = `${formatRecordingClock(result.durationMs)} · ${formatRecordingSize(result.size)}`;
  if (result.downloadTriggered && result.serverFile) {
    return `已自动保存 ${result.fileName}（${meta}），并存入项目 ${result.serverFile}`;
  }
  if (result.downloadTriggered) {
    return `已自动保存 ${result.fileName}（${meta}）到浏览器下载目录`;
  }
  if (result.serverFile) {
    return `已保存到项目 ${result.serverFile}（${meta}）`;
  }
  return `视频已生成但没能保存：${result.downloadError || result.serverError || '未知原因'}`;
}

const recorder = createScreenRecorder({
  // main.js 的 WebGLRenderer 就是用 #scene 建出来的，直接拿同一块画布。
  getCanvas: () => document.getElementById('scene'),
  onEvent: handleRecordingEvent
});

function startRecordingUiTimer() {
  window.clearInterval(recordingUiTimer);
  recordingUiTimer = window.setInterval(() => {
    const state = recorder.getState();
    if (state.phase !== 'recording') {
      window.clearInterval(recordingUiTimer);
      recordingUiTimer = 0;
      return;
    }
    if (recordingButton && !recordingButton.disabled) {
      recordingButton.textContent = `结束录制 ${formatRecordingClock(state.elapsedMs)}`;
    }
  }, 500);
}

function handleRecordingEvent(state) {
  if (recordingButton) {
    const recording = state.phase === 'recording';
    recordingButton.classList.toggle('is-recording', recording);
    recordingButton.setAttribute('aria-pressed', recording ? 'true' : 'false');

    if (state.phase === 'starting') {
      recordingButton.disabled = true;
      recordingButton.textContent = '准备录屏…';
    } else if (recording) {
      recordingButton.disabled = false;
      recordingButton.textContent = `结束录制 ${formatRecordingClock(state.elapsedMs)}`;
    } else if (state.phase === 'saving') {
      recordingButton.disabled = true;
      recordingButton.textContent = '正在保存…';
    } else {
      recordingButton.disabled = false;
      recordingButton.textContent = '录屏';
    }
  }

  if (state.phase === 'starting') return;

  if (state.phase === 'recording') {
    startRecordingUiTimer();
    if (state.fallback) {
      const reason = state.captureNote ? `${state.captureNote}，` : '';
      showRecordingToast(
        `${reason}已改为录制地球画面；想要整个屏幕请用 Chrome / Edge 打开本页。`,
        { tone: 'live', autoHideMs: 9000 }
      );
    } else {
      showRecordingToast('录制中：点击「结束录制」，视频会自动保存。', {
        tone: 'live',
        autoHideMs: 5000
      });
    }
    return;
  }

  window.clearInterval(recordingUiTimer);
  recordingUiTimer = 0;

  if (state.phase === 'saving') return;

  if (state.phase === 'saved' && state.lastResult) {
    const result = state.lastResult;
    showRecordingToast(describeRecordingResult(result), {
      tone: result.downloadTriggered || result.serverFile ? 'success' : 'error',
      actionLabel: '重新保存',
      action: () => {
        if (!recorder.resave()) return;
        showRecordingToast(`已重新保存 ${result.fileName}`, { tone: 'success', autoHideMs: 8000 });
      },
      autoHideMs: 25000
    });
    return;
  }

  if (state.phase === 'error') {
    showRecordingToast(state.lastError || '录屏失败', { tone: 'error', autoHideMs: 20000 });
    return;
  }

  if (state.lastError === '已取消录屏') {
    showRecordingToast('已取消录屏', { tone: 'info', autoHideMs: 4000 });
  }
}

if (recordingButton) {
  recordingButton.addEventListener('click', () => {
    const state = recorder.getState();
    if (state.phase === 'recording') {
      void recorder.stop();
      return;
    }
    if (state.phase === 'starting' || state.phase === 'saving') return;
    hideRecordingToast();
    void recorder.start('screen');
  });
}

if (recordingToastClose) {
  recordingToastClose.addEventListener('click', hideRecordingToast);
}

if (recordingToastAction) {
  recordingToastAction.addEventListener('click', () => {
    if (typeof activeToastAction === 'function') activeToastAction();
  });
}

// 录制中刷新 / 关页面会丢掉视频，先拦一下（浏览器仍可能按用户选择放行）。
window.addEventListener('beforeunload', (event) => {
  if (recorder.getState().phase !== 'recording') return;
  event.preventDefault();
  event.returnValue = '';
});

// 窗口变窄后可用宽度会变，重新判断要不要渐隐
window.addEventListener('resize', () => {
  window.requestAnimationFrame(syncToastOverflow);
});

// 初始化按钮文案（防止 HTML 里残留旧文案）
handleRecordingEvent(recorder.getState());

const debugParams = new URLSearchParams(window.location.search);
if (debugParams.has('debug')) {
  const recorderDebug = {
    state: () => recorder.getState(),
    environment: () => screenCaptureEnvironment(),
    start: (prefer = 'earth') => recorder.start(prefer),
    stop: () => recorder.stop(),
    resave: () => recorder.resave(),
    toast: (message, options) => showRecordingToast(message, options || {}),
    ui: () => ({
      buttonText: recordingButton ? recordingButton.textContent : null,
      buttonClass: recordingButton ? recordingButton.className : null,
      buttonDisabled: recordingButton ? Boolean(recordingButton.disabled) : null,
      toastVisible: recordingToast ? !recordingToast.classList.contains('hidden') : null,
      toastText: recordingToastText ? recordingToastText.textContent : null,
      toastTone: recordingToast ? recordingToast.dataset.tone : null,
      toastTruncated: recordingToast ? recordingToast.classList.contains('is-truncated') : null,
      toastWidth: recordingToast ? Math.round(recordingToast.getBoundingClientRect().width) : null,
      toastHeight: recordingToast ? Math.round(recordingToast.getBoundingClientRect().height) : null,
      toastBottom: recordingToast ? recordingToast.style.bottom : null,
      toastActionVisible: recordingToastAction
        ? !recordingToastAction.classList.contains('hidden')
        : null
    })
  };
  window.__earthRecorderDebug = recorderDebug;
  if (window.__earthDebug) {
    window.__earthDebug.recorder = recorderDebug.state;
    window.__earthDebug.startRecording = recorderDebug.start;
    window.__earthDebug.stopRecording = recorderDebug.stop;
    window.__earthDebug.recordingUi = recorderDebug.ui;
  }
}
