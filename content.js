// content.js - 注入到视频页面的内容脚本

let floatingBtn = null;

function init() {
  injectFloatingButton();
  observeVideoElements();
  listenForMessages();
}

function injectFloatingButton() {
  if (floatingBtn || !document.querySelector('video')) return;
  floatingBtn = document.createElement('div');
  floatingBtn.className = 'sh-float-btn';
  floatingBtn.innerHTML = '📝 记笔记';
  floatingBtn.title = '记录当前时间点笔记 (Ctrl+Shift+N)';
  floatingBtn.addEventListener('click', captureTimestamp);
  document.body.appendChild(floatingBtn);
}

function observeVideoElements() {
  const observer = new MutationObserver(() => {
    if (document.querySelector('video') && !floatingBtn) {
      injectFloatingButton();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function listenForMessages() {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'captureTimestamp') {
      captureTimestamp();
      sendResponse({ success: true });
    }
  });
}

function captureTimestamp() {
  const video = document.querySelector('video');
  if (!video) {
    showToast('未找到视频元素');
    return;
  }
  const info = {
    timestamp: video.currentTime,
    duration: video.duration,
    title: document.title,
    url: location.href,
    pausedAtCapture: video.paused
  };
  video.pause();
  chrome.runtime.sendMessage({
    action: 'openSidePanelWithNote',
    data: info
  });
  storePendingNote(info);
  showToast('已记录时间点，侧边栏已打开');
}

function storePendingNote(info) {
  chrome.storage.local.get('pendingNote', (data) => {
    chrome.storage.local.set({ pendingNote: info });
  });
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'sh-toast';
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
