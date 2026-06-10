// background.js - Service Worker

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  initStorage();
  setupAlarms();
});

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.windowId) {
    chrome.sidePanel.open({ windowId: tab.windowId });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'capture-note') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, { action: 'captureTimestamp' });
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.action) {
    case 'getVideoInfo':
      handleGetVideoInfo(msg.tabId || sender.tab?.id).then(sendResponse);
      return true;
    case 'jumpToTimestamp':
      handleJumpToTimestamp(msg.tabId || sender.tab?.id, msg.timestamp).then(sendResponse);
      return true;
    case 'jumpToTimestampInNewTab':
      handleJumpToTimestampInNewTab(msg.url, msg.timestamp).then(sendResponse);
      return true;
    case 'captureScreenshot':
      handleCaptureScreenshot(msg.tabId || sender.tab?.id).then(sendResponse);
      return true;
    case 'openSidePanelWithNote':
      handleOpenSidePanel(msg.data, sender).then(sendResponse);
      return true;
    case 'scheduleReminder':
      handleScheduleReminder(msg.data);
      sendResponse({ success: true });
      return;
    case 'exportData':
      handleExportData(msg.format).then(sendResponse);
      return true;
  }
});

async function handleGetVideoInfo(tabId) {
  if (!tabId) return null;
  try {
    const result = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const video = document.querySelector('video');
        if (!video) return null;
        return {
          currentTime: video.currentTime,
          duration: video.duration,
          paused: video.paused,
          title: document.title,
          url: location.href
        };
      }
    });
    return result[0]?.result || null;
  } catch (e) {
    return null;
  }
}

async function handleJumpToTimestamp(tabId, timestamp) {
  if (!tabId) return { success: false };
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (ts) => {
        const video = document.querySelector('video');
        if (video) {
          video.currentTime = ts;
          video.play();
          return true;
        }
        return false;
      },
      args: [timestamp]
    });
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function handleCaptureScreenshot(tabId) {
  if (!tabId) return null;
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    return dataUrl;
  } catch (e) {
    return null;
  }
}

async function handleOpenSidePanel(data, sender) {
  try {
    const screenshot = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    const noteData = { ...data, screenshot };
    await chrome.storage.local.set({ pendingNote: noteData });
    if (sender.tab?.windowId) {
      await chrome.sidePanel.open({ windowId: sender.tab.windowId });
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.windowId) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function handleJumpToTimestampInNewTab(url, timestamp) {
  return new Promise((resolve) => {
    chrome.tabs.create({ url }, (tab) => {
      const tabId = tab.id;
      let attempts = 0;
      const maxAttempts = 30;
      const tryJump = () => {
        attempts++;
        chrome.scripting.executeScript({
          target: { tabId },
          func: (ts) => {
            const video = document.querySelector('video');
            if (video) {
              video.currentTime = ts;
              video.play();
              return true;
            }
            return false;
          },
          args: [timestamp]
        }).then((result) => {
          if (result[0]?.result) {
            resolve({ success: true });
          } else if (attempts < maxAttempts) {
            setTimeout(tryJump, 500);
          } else {
            resolve({ success: false, error: 'Timeout waiting for video' });
          }
        }).catch(() => {
          if (attempts < maxAttempts) {
            setTimeout(tryJump, 500);
          } else {
            resolve({ success: false, error: 'Failed to inject script' });
          }
        });
      };
      setTimeout(tryJump, 1000);
    });
  });
}

function handleScheduleReminder(settings) {
  chrome.alarms.clear('dailyReview', () => {
    if (settings?.reminderEnabled && settings?.reminderTime) {
      const [hour, minute] = settings.reminderTime.split(':').map(Number);
      chrome.alarms.create('dailyReview', {
        when: getNextAlarmTime(hour, minute),
        periodInMinutes: 24 * 60
      });
    }
  });
}

function initStorage() {
  chrome.storage.local.get(null, (data) => {
    const defaults = {
      courses: [],
      notes: [],
      cards: [],
      questions: [],
      settings: {
        dailyGoal: 10,
        reminderEnabled: false,
        reminderTime: '20:00',
        intervalDays: [1, 3, 7, 14, 30],
        masteryLevels: ['未学习', '学习中', '已掌握', '已精通']
      },
      currentCourseId: null,
      reviewHistory: []
    };
    const merged = { ...defaults, ...data };
    if (!data.settings) merged.settings = defaults.settings;
    chrome.storage.local.set(merged);
  });
}

function setupAlarms() {
  chrome.storage.local.get('settings', ({ settings }) => {
    if (settings?.reminderEnabled && settings?.reminderTime) {
      const [hour, minute] = settings.reminderTime.split(':').map(Number);
      chrome.alarms.clear('dailyReview', () => {
        chrome.alarms.create('dailyReview', {
          when: getNextAlarmTime(hour, minute),
          periodInMinutes: 24 * 60
        });
      });
    }
  });
}

function getNextAlarmTime(hour, minute) {
  const now = new Date();
  const next = new Date();
  next.setHours(hour, minute, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'dailyReview') {
    chrome.storage.local.get(['notes', 'cards', 'questions'], (data) => {
      const dueCount = countDueItems(data);
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: '学习备考助手 - 复习提醒',
        message: `您有 ${dueCount} 项内容待复习，现在开始吧！`,
        priority: 2
      });
    });
  }
});

function countDueItems(data) {
  const now = Date.now();
  let count = 0;
  (data.notes || []).forEach(n => {
    if (isDueForReview(n, now)) count++;
  });
  (data.cards || []).forEach(c => {
    if (isDueForReview(c, now)) count++;
  });
  (data.questions || []).forEach(q => {
    if (isDueForReview(q, now)) count++;
  });
  return count;
}

function isDueForReview(item, now) {
  if (!item.nextReviewAt) return true;
  return item.nextReviewAt <= now;
}

async function handleExportData(format) {
  const data = await chrome.storage.local.get(null);
  let content, filename, mimeType;
  if (format === 'json') {
    content = JSON.stringify(data, null, 2);
    filename = `study-helper-export-${Date.now()}.json`;
    mimeType = 'application/json';
  } else {
    content = generateMarkdown(data);
    filename = `study-helper-export-${Date.now()}.md`;
    mimeType = 'text/markdown';
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename });
  return { success: true };
}

function generateMarkdown(data) {
  let md = '# 学习备考助手 - 复习清单导出\n\n';
  md += `导出时间：${new Date().toLocaleString()}\n\n---\n\n`;
  (data.courses || []).forEach(course => {
    md += `## 📚 ${course.name}\n\n`;
    const courseNotes = (data.notes || []).filter(n => n.courseId === course.id);
    const courseCards = (data.cards || []).filter(c => c.courseId === course.id);
    const courseQuestions = (data.questions || []).filter(q => q.courseId === course.id);
    if (courseNotes.length) {
      md += '### 📝 笔记摘录\n\n';
      courseNotes.forEach(n => {
        md += `- **${formatTime(n.timestamp)}** ${n.content || ''}`;
        if (n.tags?.length) md += `  [${n.tags.join(', ')}]`;
        md += '\n';
      });
      md += '\n';
    }
    if (courseCards.length) {
      md += '### 🃏 问答卡片\n\n';
      courseCards.forEach((c, i) => {
        md += `**Q${i + 1}: ${c.question}**\n\n> ${c.answer}\n\n`;
      });
    }
    if (courseQuestions.length) {
      md += '### ✅ 选择题\n\n';
      courseQuestions.forEach((q, i) => {
        md += `${i + 1}. ${q.question}\n\n`;
        q.options?.forEach((opt, oi) => {
          md += `   ${String.fromCharCode(65 + oi)}. ${opt}\n`;
        });
        md += `\n   **答案：${String.fromCharCode(65 + q.correctIndex)}**\n\n`;
      });
    }
    md += '---\n\n';
  });
  return md;
}

function formatTime(seconds) {
  if (!seconds && seconds !== 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
