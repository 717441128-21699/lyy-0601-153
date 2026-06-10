// sidepanel.js - 主应用逻辑

const App = {
  state: {
    currentPanel: 'notes',
    courses: [],
    currentCourseId: null,
    settings: null,
    filters: { mastery: null, due: null }
  },

  async init() {
    await this.loadData();
    this.bindGlobalEvents();
    this.renderCourseSelect();
    this.switchPanel('notes');
    await this.checkPendingNote();
  },

  async loadData() {
    this.state.courses = await Storage.getCourses();
    this.state.currentCourseId = await Storage.getCurrentCourseId();
    this.state.settings = await Storage.getSettings();
  },

  bindGlobalEvents() {
    document.querySelectorAll('.nav-tab').forEach(tab => {
      tab.addEventListener('click', () => this.switchPanel(tab.dataset.panel));
    });

    document.getElementById('addCourseBtn').addEventListener('click', () => this.showCourseModal());
    document.getElementById('courseSelect').addEventListener('change', (e) => this.onCourseChange(e.target.value));

    const searchInput = document.getElementById('globalSearch');
    let searchTimer;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      const kw = e.target.value.trim();
      searchTimer = setTimeout(() => this.handleSearch(kw), 250);
    });
    searchInput.addEventListener('blur', () => {
      setTimeout(() => this.hideSearchResults(), 200);
    });

    document.getElementById('modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal') this.closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeModal();
    });
  },

  switchPanel(panelId) {
    this.state.currentPanel = panelId;
    document.querySelectorAll('.nav-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.panel === panelId);
    });
    document.querySelectorAll('.panel').forEach(p => {
      p.classList.toggle('active', p.id === `panel-${panelId}`);
    });
    const renderers = {
      notes: () => this.renderNotesPanel(),
      cards: () => this.renderCardsPanel(),
      questions: () => this.renderQuestionsPanel(),
      review: () => this.renderReviewPanel(),
      progress: () => this.renderProgressPanel(),
      settings: () => this.renderSettingsPanel()
    };
    renderers[panelId]?.();
  },

  async renderCourseSelect() {
    const select = document.getElementById('courseSelect');
    select.innerHTML = '<option value="">请选择课程</option>';
    this.state.courses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      if (c.id === this.state.currentCourseId) opt.selected = true;
      select.appendChild(opt);
    });
    if (!this.state.currentCourseId && this.state.courses.length > 0) {
      this.state.currentCourseId = this.state.courses[0].id;
      await Storage.setCurrentCourseId(this.state.currentCourseId);
      select.value = this.state.currentCourseId;
    }
  },

  async onCourseChange(courseId) {
    this.state.currentCourseId = courseId || null;
    await Storage.setCurrentCourseId(this.state.currentCourseId);
    this.switchPanel(this.state.currentPanel);
  },

  async showCourseModal(courseIdOrObj = null) {
    let course = null;
    if (courseIdOrObj) {
      if (typeof courseIdOrObj === 'string') {
        course = this.state.courses.find(c => c.id === courseIdOrObj);
      } else {
        course = courseIdOrObj;
      }
    }
    const isEdit = !!course;
    const html = `
      <div class="modal-header">
        <div class="modal-title">${isEdit ? '编辑课程' : '新建课程'}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <div class="form-group">
        <label class="label">课程名称</label>
        <input type="text" class="text-input" id="courseName" value="${this.escapeHtml(course?.name || '')}" placeholder="例如：高等数学上册">
      </div>
      <div class="form-group">
        <label class="label">课程描述（可选）</label>
        <textarea class="text-area" id="courseDesc" placeholder="课程简介...">${this.escapeHtml(course?.description || '')}</textarea>
      </div>
      ${isEdit ? `<button class="btn btn-danger btn-sm btn-block" style="margin-top:8px" onclick="App.deleteCourse('${course.id}')">删除课程（含所有数据）</button>` : ''}
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.saveCourse(${course?.id ? `'${course.id}'` : 'null'})">保存</button>
      </div>
    `;
    this.openModal(html);
    setTimeout(() => document.getElementById('courseName')?.focus(), 100);
  },

  async saveCourse(id) {
    const name = document.getElementById('courseName').value.trim();
    const description = document.getElementById('courseDesc').value.trim();
    if (!name) { alert('请输入课程名称'); return; }
    const course = id ? this.state.courses.find(c => c.id === id) : {};
    course.name = name;
    course.description = description;
    const saved = await Storage.saveCourse(course);
    if (!id) this.state.currentCourseId = saved.id;
    await this.loadData();
    await this.renderCourseSelect();
    this.closeModal();
    this.switchPanel(this.state.currentPanel);
  },

  async deleteCourse(id) {
    if (!confirm('确定删除此课程及其所有笔记、卡片和题目吗？此操作不可恢复。')) return;
    await Storage.deleteCourse(id);
    if (this.state.currentCourseId === id) this.state.currentCourseId = null;
    await this.loadData();
    await this.renderCourseSelect();
    this.closeModal();
    this.switchPanel(this.state.currentPanel);
  },

  // ============ 摘录面板 ============
  async renderNotesPanel() {
    const panel = document.getElementById('panel-notes');
    if (!this.state.currentCourseId) {
      panel.innerHTML = this.renderEmpty('请先创建或选择一个课程', '📝');
      return;
    }
    let notes = await Storage.getNotesByCourse(this.state.currentCourseId);
    if (this.state.filters.mastery !== null && this.state.filters.mastery !== undefined) {
      notes = notes.filter(n => n.mastery === this.state.filters.mastery);
    }
    notes.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const filterBtns = this.state.settings.masteryLevels.map((l, i) =>
      `<button class="filter-btn ${this.state.filters.mastery === i ? 'active' : ''}" onclick="App.setNoteFilter(${i})">${l}</button>`
    ).join('');

    const notesHtml = notes.length ? notes.map(n => this.renderNoteCard(n)).join('') :
      this.renderEmpty('暂无笔记摘录，点击下方按钮添加', '📋');

    panel.innerHTML = `
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.captureFromVideo()">🎬 从视频记录</button>
        <button class="btn btn-success btn-sm" onclick="App.showNoteModal()">+ 新建笔记</button>
      </div>
      <div class="filter-bar">
        <button class="filter-btn ${this.state.filters.mastery === null ? 'active' : ''}" onclick="App.setNoteFilter(null)">全部</button>
        ${filterBtns}
      </div>
      ${notesHtml}
    `;
  },

  setNoteFilter(mastery) {
    this.state.filters.mastery = mastery;
    this.renderNotesPanel();
  },

  renderNoteCard(note) {
    const masteryLabel = this.state.settings.masteryLevels[note.mastery] || '未学习';
    const tagsHtml = (note.tags || []).map(t => `<span class="tag">#${t}</span>`).join(' ');
    return `
      <div class="card">
        <div class="card-header">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            ${note.timestamp !== undefined && note.url ? `<span class="timestamp-badge" onclick="App.jumpToVideo('${note.url}', ${note.timestamp})">⏱ ${Storage.formatTime(note.timestamp)}</span>` : ''}
            <span class="mastery-badge mastery-${note.mastery}">${masteryLabel}</span>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" onclick="App.cycleMastery('note', '${note.id}')">↻ 掌握</button>
            <button class="btn btn-secondary btn-sm" onclick="App.showNoteModal('${note.id}')">✎</button>
            <button class="btn btn-secondary btn-sm" onclick="App.deleteNote('${note.id}')">🗑</button>
          </div>
        </div>
        ${note.videoTitle ? `<div class="card-meta" style="margin-top:0;color:var(--primary);font-weight:500">🎬 来源：${this.escapeHtml(note.videoTitle)}</div>` : ''}
        ${note.content ? `<div class="card-content" style="${note.videoTitle ? 'margin-top:6px' : ''}">${this.escapeHtml(note.content)}</div>` : ''}
        ${note.screenshot ? `<img src="${note.screenshot}" class="screenshot-thumb" onclick="App.viewImage('${note.screenshot}')" alt="截图">` : ''}
        ${tagsHtml ? `<div class="card-meta">${tagsHtml}</div>` : ''}
        <div class="card-meta">
          ${note.nextReviewAt ? `<span>下次复习: ${new Date(note.nextReviewAt).toLocaleDateString()}</span>` : ''}
          <span>已复习 ${note.reviewCount || 0} 次</span>
          ${note.createdAt ? `<span>${new Date(note.createdAt).toLocaleString()}</span>` : ''}
        </div>
      </div>
    `;
  },

  async showNoteModal(id = null, preset = {}) {
    const note = id ? (await Storage.getNotes()).find(n => n.id === id) : {
      content: preset.content || '',
      timestamp: preset.timestamp,
      url: preset.url,
      title: preset.title,
      tags: preset.tags || [],
      screenshot: preset.screenshot || ''
    };
    const tagsStr = (note.tags || []).join(',');
    const html = `
      <div class="modal-header">
        <div class="modal-title">${id ? '编辑笔记' : '新建笔记摘录'}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      ${note.timestamp !== undefined ? `
        <div class="form-group">
          <label class="label">视频时间点</label>
          <input type="text" class="text-input" id="noteTimestamp" value="${Storage.formatTime(note.timestamp)}" placeholder="如 12:34">
        </div>` : ''}
      <div class="form-group">
        <label class="label">笔记内容</label>
        <textarea class="text-area" id="noteContent" placeholder="记录知识点、重点内容...">${note.content || ''}</textarea>
      </div>
      <div class="form-group">
        <label class="label">标签（用逗号分隔）</label>
        <div class="tag-input-wrap" id="tagInputWrap">
          ${(note.tags || []).map(t => `<span class="tag-item">#${t}<span class="tag-remove" onclick="App.removeTag(this,'${t}')">×</span></span>`).join('')}
          <input type="text" id="tagInput" placeholder="输入后按回车">
        </div>
      </div>
      <div class="form-group">
        <label class="label">掌握程度</label>
        <select class="select-input" id="noteMastery">
          ${this.state.settings.masteryLevels.map((l, i) => `<option value="${i}" ${note.mastery === i ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      ${!id ? `
        <div class="form-group">
          <button class="btn btn-secondary btn-sm btn-block" onclick="App.attachScreenshot()">📷 附加当前页面截图</button>
          <img id="screenshotPreview" class="screenshot-thumb" style="${note.screenshot ? '' : 'display:none'}margin-top:8px" src="${note.screenshot || ''}">
        </div>` : ''}
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.saveNote(${id ? `'${id}'` : 'null'}, ${note.timestamp !== undefined})">保存</button>
      </div>
    `;
    this.openModal(html);
    setTimeout(() => this.initTagInput(note.tags || []), 50);
    setTimeout(() => document.getElementById('noteContent')?.focus(), 100);
  },

  async saveNote(id, hasTimestamp) {
    const content = document.getElementById('noteContent').value.trim();
    let timestamp = null;
    if (hasTimestamp) {
      timestamp = Storage.parseTime(document.getElementById('noteTimestamp').value);
    }
    const mastery = parseInt(document.getElementById('noteMastery').value);
    const tags = this.getTagsFromInput();
    const screenshotEl = document.getElementById('screenshotPreview');
    const screenshot = screenshotEl && screenshotEl.style.display !== 'none' ? screenshotEl.src : '';

    const pending = await Storage.get('pendingNote');
    const note = id ? (await Storage.getNotes()).find(n => n.id === id) : {
      courseId: this.state.currentCourseId,
      url: pending?.url,
      videoTitle: pending?.title,
      screenshot: pending?.screenshot || '',
      timestamp: pending?.timestamp
    };
    if (!id) {
      await Storage.set('pendingNote', null);
    }

    note.content = content;
    if (hasTimestamp) note.timestamp = timestamp;
    note.tags = tags;
    note.mastery = mastery;
    if (screenshot && screenshot !== 'about:blank') note.screenshot = screenshot;
    note.nextReviewAt = Storage.calculateNextReview(mastery, this.state.settings);

    await Storage.saveNote(note);
    this.closeModal();
    this.switchPanel('notes');
  },

  async deleteNote(id) {
    if (!confirm('确定删除这条笔记？')) return;
    await Storage.deleteNote(id);
    this.switchPanel('notes');
  },

  async captureFromVideo() {
    if (!this.state.currentCourseId) {
      alert('请先创建或选择一个课程');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    const info = await chrome.runtime.sendMessage({ action: 'getVideoInfo', tabId: tab.id });
    if (!info) {
      alert('未在当前页面检测到视频，请确保视频页面已打开并正在播放。');
      return;
    }
    const screenshot = await chrome.runtime.sendMessage({ action: 'captureScreenshot', tabId: tab.id });
    this.showNoteModal(null, {
      content: '',
      timestamp: info.currentTime,
      url: info.url,
      title: info.title,
      tags: [],
      screenshot: screenshot || ''
    });
  },

  async attachScreenshot() {
    const screenshot = await chrome.runtime.sendMessage({ action: 'captureScreenshot' });
    if (screenshot) {
      const img = document.getElementById('screenshotPreview');
      img.src = screenshot;
      img.style.display = 'block';
    }
  },

  jumpToVideo(url, timestamp) {
    chrome.tabs.query({}, async (tabs) => {
      let targetTab = tabs.find(t => t.url === url);
      if (targetTab) {
        chrome.windows.update(targetTab.windowId, { focused: true });
        chrome.tabs.update(targetTab.id, { active: true }, async () => {
          await chrome.runtime.sendMessage({
            action: 'jumpToTimestamp',
            tabId: targetTab.id,
            timestamp
          });
        });
      } else {
        await chrome.runtime.sendMessage({
          action: 'jumpToTimestampInNewTab',
          url,
          timestamp
        });
      }
    });
  },

  async checkPendingNote() {
    const pending = await Storage.get('pendingNote');
    if (pending && this.state.currentCourseId) {
      setTimeout(() => {
        this.showNoteModal(null, pending);
      }, 500);
    }
  },

  // ============ 卡片面板 ============
  async renderCardsPanel() {
    const panel = document.getElementById('panel-cards');
    if (!this.state.currentCourseId) {
      panel.innerHTML = this.renderEmpty('请先创建或选择一个课程', '🃏');
      return;
    }
    let cards = await Storage.getCardsByCourse(this.state.currentCourseId);
    cards.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const cardsHtml = cards.length ? cards.map(c => this.renderCardItem(c)).join('') :
      this.renderEmpty('暂无问答卡片，点击下方按钮添加', '💡');

    panel.innerHTML = `
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.showCardModal()">+ 新建问答卡片</button>
        <button class="btn btn-success btn-sm" onclick="App.autoGenerateCards()">✨ 从笔记生成</button>
      </div>
      ${cardsHtml}
    `;
  },

  renderCardItem(card) {
    const masteryLabel = this.state.settings.masteryLevels[card.mastery] || '未学习';
    return `
      <div class="card">
        <div class="card-header">
          <span class="mastery-badge mastery-${card.mastery}">${masteryLabel}</span>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" onclick="App.cycleMastery('card', '${card.id}')">↻ 掌握</button>
            <button class="btn btn-secondary btn-sm" onclick="App.showCardModal('${card.id}')">✎</button>
            <button class="btn btn-secondary btn-sm" onclick="App.deleteCard('${card.id}')">🗑</button>
          </div>
        </div>
        <div class="card-content"><strong>Q:</strong> ${this.escapeHtml(card.question)}</div>
        <div class="card-content" style="margin-top:6px;color:var(--text-secondary)"><strong>A:</strong> ${this.escapeHtml(card.answer)}</div>
        <div class="card-meta">
          ${card.nextReviewAt ? `<span>下次复习: ${new Date(card.nextReviewAt).toLocaleDateString()}</span>` : ''}
          <span>已复习 ${card.reviewCount || 0} 次</span>
        </div>
      </div>
    `;
  },

  async showCardModal(id = null) {
    const card = id ? (await Storage.getCards()).find(c => c.id === id) : { question: '', answer: '' };
    const html = `
      <div class="modal-header">
        <div class="modal-title">${id ? '编辑问答卡片' : '新建问答卡片'}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <div class="form-group">
        <label class="label">问题</label>
        <textarea class="text-area" id="cardQuestion" placeholder="例如：什么是牛顿第二定律？">${card.question || ''}</textarea>
      </div>
      <div class="form-group">
        <label class="label">答案</label>
        <textarea class="text-area" id="cardAnswer" placeholder="输入详细解答...">${card.answer || ''}</textarea>
      </div>
      <div class="form-group">
        <label class="label">掌握程度</label>
        <select class="select-input" id="cardMastery">
          ${this.state.settings.masteryLevels.map((l, i) => `<option value="${i}" ${card.mastery === i ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.saveCard(${id ? `'${id}'` : 'null'})">保存</button>
      </div>
    `;
    this.openModal(html);
    setTimeout(() => document.getElementById('cardQuestion')?.focus(), 100);
  },

  async saveCard(id) {
    const question = document.getElementById('cardQuestion').value.trim();
    const answer = document.getElementById('cardAnswer').value.trim();
    const mastery = parseInt(document.getElementById('cardMastery').value);
    if (!question || !answer) { alert('请填写问题和答案'); return; }

    const card = id ? (await Storage.getCards()).find(c => c.id === id) : { courseId: this.state.currentCourseId };
    card.question = question;
    card.answer = answer;
    card.mastery = mastery;
    card.nextReviewAt = Storage.calculateNextReview(mastery, this.state.settings);

    await Storage.saveCard(card);
    this.closeModal();
    this.switchPanel('cards');
  },

  async deleteCard(id) {
    if (!confirm('确定删除这张卡片？')) return;
    await Storage.deleteCard(id);
    this.switchPanel('cards');
  },

  async autoGenerateCards() {
    const notes = await Storage.getNotesByCourse(this.state.currentCourseId);
    const contentNotes = notes.filter(n => n.content && n.content.length > 10);
    if (contentNotes.length === 0) {
      alert('当前课程没有足够的笔记内容来生成卡片，请先添加一些详细笔记。');
      return;
    }
    const count = Math.min(contentNotes.length, 5);
    let created = 0;
    for (let i = 0; i < count; i++) {
      const note = contentNotes[i];
      const snippet = note.content.substring(0, 80);
      const card = {
        courseId: this.state.currentCourseId,
        question: `关于"${note.tags?.[0] || '知识点'}"：${snippet}... 请回顾相关内容？`,
        answer: note.content,
        mastery: 0,
        noteId: note.id
      };
      await Storage.saveCard(card);
      created++;
    }
    alert(`已从笔记生成 ${created} 张卡片！`);
    this.switchPanel('cards');
  },

  // ============ 题目面板 ============
  async renderQuestionsPanel() {
    const panel = document.getElementById('panel-questions');
    if (!this.state.currentCourseId) {
      panel.innerHTML = this.renderEmpty('请先创建或选择一个课程', '✅');
      return;
    }
    let questions = await Storage.getQuestionsByCourse(this.state.currentCourseId);
    questions.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const qHtml = questions.length ? questions.map(q => this.renderQuestionItem(q)).join('') :
      this.renderEmpty('暂无选择题，点击下方按钮添加', '📝');

    panel.innerHTML = `
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.showQuestionModal()">+ 新建选择题</button>
      </div>
      ${qHtml}
    `;
  },

  renderQuestionItem(q) {
    const masteryLabel = this.state.settings.masteryLevels[q.mastery] || '未学习';
    const options = (q.options || []).map((opt, i) => {
      const isCorrect = i === q.correctIndex;
      return `<div class="card-meta" style="color:${isCorrect ? 'var(--success)' : 'var(--text-secondary)'}">
        ${String.fromCharCode(65 + i)}. ${this.escapeHtml(opt)} ${isCorrect ? '✓' : ''}
      </div>`;
    }).join('');
    return `
      <div class="card">
        <div class="card-header">
          <span class="mastery-badge mastery-${q.mastery}">${masteryLabel}</span>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" onclick="App.cycleMastery('question', '${q.id}')">↻ 掌握</button>
            <button class="btn btn-secondary btn-sm" onclick="App.showQuestionModal('${q.id}')">✎</button>
            <button class="btn btn-secondary btn-sm" onclick="App.deleteQuestion('${q.id}')">🗑</button>
          </div>
        </div>
        <div class="card-content"><strong>${this.escapeHtml(q.question)}</strong></div>
        <div style="margin-top:8px">${options}</div>
        <div class="card-meta">
          ${q.nextReviewAt ? `<span>下次复习: ${new Date(q.nextReviewAt).toLocaleDateString()}</span>` : ''}
          <span>已复习 ${q.reviewCount || 0} 次</span>
        </div>
      </div>
    `;
  },

  async showQuestionModal(id = null) {
    const q = id ? (await Storage.getQuestions()).find(x => x.id === id) : { question: '', options: ['', '', '', ''], correctIndex: 0 };
    const html = `
      <div class="modal-header">
        <div class="modal-title">${id ? '编辑选择题' : '新建选择题'}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <div class="form-group">
        <label class="label">题目</label>
        <textarea class="text-area" id="qQuestion" placeholder="输入题目内容...">${q.question || ''}</textarea>
      </div>
      <div class="form-group">
        <label class="label">选项</label>
        <div id="qOptions">
          ${(q.options || ['', '', '', '']).map((opt, i) => `
            <div style="display:flex;gap:6px;margin-bottom:6px;align-items:center">
              <input type="radio" name="qCorrect" value="${i}" ${q.correctIndex === i ? 'checked' : ''} style="cursor:pointer">
              <span style="font-weight:600;width:18px;color:var(--primary)">${String.fromCharCode(65 + i)}.</span>
              <input type="text" class="text-input" data-idx="${i}" value="${this.escapeHtml(opt)}" placeholder="选项 ${String.fromCharCode(65 + i)}">
            </div>
          `).join('')}
        </div>
      </div>
      <div class="form-group">
        <label class="label">掌握程度</label>
        <select class="select-input" id="qMastery">
          ${this.state.settings.masteryLevels.map((l, i) => `<option value="${i}" ${q.mastery === i ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.saveQuestion(${id ? `'${id}'` : 'null'})">保存</button>
      </div>
    `;
    this.openModal(html);
    setTimeout(() => document.getElementById('qQuestion')?.focus(), 100);
  },

  async saveQuestion(id) {
    const question = document.getElementById('qQuestion').value.trim();
    const mastery = parseInt(document.getElementById('qMastery').value);
    const correctEl = document.querySelector('input[name="qCorrect"]:checked');
    const correctIndex = correctEl ? parseInt(correctEl.value) : 0;
    const options = Array.from(document.querySelectorAll('#qOptions input.text-input')).map(el => el.value.trim());

    if (!question) { alert('请输入题目'); return; }
    if (options.some(o => !o)) { alert('请填写所有选项'); return; }

    const q = id ? (await Storage.getQuestions()).find(x => x.id === id) : { courseId: this.state.currentCourseId };
    q.question = question;
    q.options = options;
    q.correctIndex = correctIndex;
    q.mastery = mastery;
    q.nextReviewAt = Storage.calculateNextReview(mastery, this.state.settings);

    await Storage.saveQuestion(q);
    this.closeModal();
    this.switchPanel('questions');
  },

  async deleteQuestion(id) {
    if (!confirm('确定删除这道题目？')) return;
    await Storage.deleteQuestion(id);
    this.switchPanel('questions');
  },

  // ============ 复习面板 ============
  async renderReviewPanel() {
    const panel = document.getElementById('panel-review');
    const now = Date.now();
    const allNotes = this.state.currentCourseId ? await Storage.getNotesByCourse(this.state.currentCourseId) : [];
    const allCards = this.state.currentCourseId ? await Storage.getCardsByCourse(this.state.currentCourseId) : [];
    const allQuestions = this.state.currentCourseId ? await Storage.getQuestionsByCourse(this.state.currentCourseId) : [];

    const isDue = (item) => !item.nextReviewAt || item.nextReviewAt <= now;

    const dueNotes = allNotes.filter(isDue);
    const dueCards = allCards.filter(isDue);
    const dueQuestions = allQuestions.filter(isDue);
    const totalDue = dueNotes.length + dueCards.length + dueQuestions.length;

    panel.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${totalDue}</div><div class="stat-label">待复习</div></div>
        <div class="stat-card"><div class="stat-value">${allNotes.length + allCards.length + allQuestions.length}</div><div class="stat-label">总条目</div></div>
        <div class="stat-card"><div class="stat-value">${dueNotes.length}</div><div class="stat-label">笔记待复习</div></div>
        <div class="stat-card"><div class="stat-value">${dueCards.length + dueQuestions.length}</div><div class="stat-label">题目待复习</div></div>
      </div>
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.startReview()">▶ 开始复习模式</button>
        <button class="btn btn-success btn-sm" onclick="App.exportReviewList('markdown')">📥 导出 Markdown</button>
        <button class="btn btn-secondary btn-sm" onclick="App.exportReviewList('json')">📥 导出 JSON</button>
      </div>
      <div class="filter-bar">
        <button class="filter-btn active" onclick="App.filterReview('all', this)">全部待复习</button>
        <button class="filter-btn" onclick="App.filterReview('notes', this)">笔记</button>
        <button class="filter-btn" onclick="App.filterReview('cards', this)">卡片</button>
        <button class="filter-btn" onclick="App.filterReview('questions', this)">题目</button>
      </div>
      <div id="reviewList"></div>
    `;
    this.renderReviewList('all');
  },

  async renderReviewList(type) {
    const now = Date.now();
    const isDue = (item) => !item.nextReviewAt || item.nextReviewAt <= now;
    let html = '';
    if (type === 'all' || type === 'notes') {
      const notes = this.state.currentCourseId ? (await Storage.getNotesByCourse(this.state.currentCourseId)).filter(isDue) : [];
      if (notes.length) html += `<h4 style="margin:8px 0;font-size:12px;color:var(--text-secondary)">📝 笔记 (${notes.length})</h4>` + notes.map(n => this.renderNoteCard(n)).join('');
    }
    if (type === 'all' || type === 'cards') {
      const cards = this.state.currentCourseId ? (await Storage.getCardsByCourse(this.state.currentCourseId)).filter(isDue) : [];
      if (cards.length) html += `<h4 style="margin:8px 0;font-size:12px;color:var(--text-secondary)">🃏 卡片 (${cards.length})</h4>` + cards.map(c => this.renderCardItem(c)).join('');
    }
    if (type === 'all' || type === 'questions') {
      const questions = this.state.currentCourseId ? (await Storage.getQuestionsByCourse(this.state.currentCourseId)).filter(isDue) : [];
      if (questions.length) html += `<h4 style="margin:8px 0;font-size:12px;color:var(--text-secondary)">✅ 题目 (${questions.length})</h4>` + questions.map(q => this.renderQuestionItem(q)).join('');
    }
    if (!html) html = this.renderEmpty('没有待复习的内容，太棒了！🎉', '✨');
    document.getElementById('reviewList').innerHTML = html;
  },

  filterReview(type, btn) {
    document.querySelectorAll('#panel-review .filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    this.renderReviewList(type);
  },

  async startReview() {
    const now = Date.now();
    const isDue = (item) => !item.nextReviewAt || item.nextReviewAt <= now;
    const notes = this.state.currentCourseId ? (await Storage.getNotesByCourse(this.state.currentCourseId)).filter(isDue).map(n => ({ type: 'note', data: n })) : [];
    const cards = this.state.currentCourseId ? (await Storage.getCardsByCourse(this.state.currentCourseId)).filter(isDue).map(c => ({ type: 'card', data: c })) : [];
    const questions = this.state.currentCourseId ? (await Storage.getQuestionsByCourse(this.state.currentCourseId)).filter(isDue).map(q => ({ type: 'question', data: q })) : [];
    const queue = [...notes, ...cards, ...questions].sort(() => Math.random() - 0.5);

    if (queue.length === 0) {
      alert('没有待复习的内容！');
      return;
    }
    this.state.reviewQueue = queue;
    this.state.reviewIndex = 0;
    this.showReviewItem();
  },

  showReviewItem() {
    const { reviewQueue: q, reviewIndex: i } = this.state;
    if (i >= q.length) {
      alert(`🎉 复习完成！共复习 ${q.length} 项内容。`);
      this.switchPanel('review');
      return;
    }
    const item = q[i];
    let content = '';
    if (item.type === 'note') {
      content = `
        <div class="card" style="margin-bottom:0">
          ${item.data.timestamp !== undefined ? `<div style="margin-bottom:8px"><span class="timestamp-badge" onclick="App.jumpToVideo('${item.data.url}', ${item.data.timestamp})">⏱ ${Storage.formatTime(item.data.timestamp)} 跳转查看</span></div>` : ''}
          <div class="card-content">${this.escapeHtml(item.data.content || '(无文字内容)')}</div>
          ${item.data.screenshot ? `<img src="${item.data.screenshot}" class="screenshot-thumb" style="margin-top:8px" onclick="App.viewImage('${item.data.screenshot}')">` : ''}
        </div>
      `;
    } else if (item.type === 'card') {
      content = `
        <div class="flashcard" id="reviewFlashcard" onclick="this.classList.toggle('flipped')">
          <div class="flashcard-inner">
            <div class="flashcard-front">
              <div style="font-weight:600;margin-bottom:8px">❓ 问题</div>
              <div style="font-size:14px">${this.escapeHtml(item.data.question)}</div>
              <div class="flashcard-hint">点击查看答案</div>
            </div>
            <div class="flashcard-back">
              <div style="font-weight:600;margin-bottom:8px;color:var(--success)">✅ 答案</div>
              <div class="card-content">${this.escapeHtml(item.data.answer)}</div>
              <div class="flashcard-hint">点击返回问题</div>
            </div>
          </div>
        </div>
      `;
    } else {
      const opts = item.data.options.map((opt, oi) => `
        <div class="option-item" onclick="App.checkReviewAnswer(${oi}, ${item.data.correctIndex}, this)">
          <span class="option-label">${String.fromCharCode(65 + oi)}.</span>
          <span>${this.escapeHtml(opt)}</span>
        </div>
      `).join('');
      content = `
        <div class="card" style="margin-bottom:0">
          <div class="card-content" style="font-weight:600;margin-bottom:10px">${this.escapeHtml(item.data.question)}</div>
          ${opts}
          <div id="reviewQResult" style="display:none;margin-top:10px;padding:8px;border-radius:6px;font-size:12px"></div>
        </div>
      `;
    }

    const html = `
      <div class="modal-header">
        <div class="modal-title">复习模式 (${i + 1}/${q.length})</div>
        <button class="modal-close" onclick="App.closeModal();App.switchPanel('review')">×</button>
      </div>
      <div class="review-counter">${item.type === 'note' ? '📝 笔记摘录' : item.type === 'card' ? '🃏 问答卡片' : '✅ 选择题'}</div>
      ${content}
      <div class="review-actions">
        <button class="btn btn-danger btn-sm" onclick="App.markReview(0)">😵 不熟悉</button>
        <button class="btn btn-warning btn-sm" onclick="App.markReview(1)">🤔 模糊</button>
        <button class="btn btn-success btn-sm" onclick="App.markReview(2)">😊 记得</button>
        <button class="btn btn-primary btn-sm" onclick="App.markReview(3)">💯 熟练</button>
      </div>
    `;
    this.openModal(html);
  },

  checkReviewAnswer(selected, correct, el) {
    const resultDiv = document.getElementById('reviewQResult');
    document.querySelectorAll('.option-item').forEach(o => {
      o.classList.remove('selected', 'correct', 'wrong');
      o.style.pointerEvents = 'none';
    });
    if (selected === correct) {
      el.classList.add('correct');
      resultDiv.style.display = 'block';
      resultDiv.style.background = '#f0fff4';
      resultDiv.style.color = 'var(--success)';
      resultDiv.textContent = '✅ 回答正确！';
    } else {
      el.classList.add('wrong');
      document.querySelectorAll('.option-item')[correct].classList.add('correct');
      resultDiv.style.display = 'block';
      resultDiv.style.background = '#fff5f5';
      resultDiv.style.color = 'var(--danger)';
      resultDiv.textContent = `❌ 回答错误！正确答案是 ${String.fromCharCode(65 + correct)}`;
    }
  },

  async markReview(masteryDelta) {
    const { reviewQueue: q, reviewIndex: i } = this.state;
    const item = q[i];
    const newMastery = Math.max(0, Math.min(3, (item.data.mastery || 0) + (masteryDelta >= 2 ? 1 : -1)));
    item.data.mastery = newMastery;
    item.data.reviewCount = (item.data.reviewCount || 0) + 1;
    item.data.nextReviewAt = Storage.calculateNextReview(newMastery, this.state.settings);

    if (item.type === 'note') await Storage.saveNote(item.data);
    else if (item.type === 'card') await Storage.saveCard(item.data);
    else await Storage.saveQuestion(item.data);

    await Storage.addReviewRecord({
      itemType: item.type,
      itemId: item.data.id,
      courseId: this.state.currentCourseId,
      result: masteryDelta
    });

    this.state.reviewIndex++;
    this.showReviewItem();
  },

  async exportReviewList(format) {
    await chrome.runtime.sendMessage({ action: 'exportData', format });
  },

  // ============ 进度面板 ============
  async renderProgressPanel() {
    const panel = document.getElementById('panel-progress');
    const data = await Storage.getAll();
    const courses = data.courses || [];

    if (courses.length === 0) {
      panel.innerHTML = this.renderEmpty('请先创建课程来查看学习进度', '📊');
      return;
    }

    const now = Date.now();
    const today = new Date().toDateString();
    const reviewHistory = data.reviewHistory || [];
    const todayReviews = reviewHistory.filter(r => new Date(r.createdAt).toDateString() === today).length;
    const goal = data.settings?.dailyGoal || 10;
    const goalProgress = Math.min(100, Math.round((todayReviews / goal) * 100));

    const masteryStats = [0, 0, 0, 0];
    const totalItems = [...(data.notes || []), ...(data.cards || []), ...(data.questions || [])];
    totalItems.forEach(item => masteryStats[item.mastery || 0]++);

    const dueCount = totalItems.filter(i => !i.nextReviewAt || i.nextReviewAt <= now).length;

    let coursesHtml = courses.map(course => {
      const cNotes = (data.notes || []).filter(n => n.courseId === course.id);
      const cCards = (data.cards || []).filter(c => c.courseId === course.id);
      const cQuestions = (data.questions || []).filter(q => q.courseId === course.id);
      const all = [...cNotes, ...cCards, ...cQuestions];
      const mastered = all.filter(x => (x.mastery || 0) >= 2).length;
      const total = all.length;
      const progress = total > 0 ? Math.round((mastered / total) * 100) : 0;
      return `
        <div class="card">
          <div class="card-header">
            <div class="card-title">${this.escapeHtml(course.name)}</div>
            <button class="btn btn-secondary btn-sm" onclick="App.showCourseModal('${course.id}')">✎</button>
          </div>
          <div class="card-meta" style="margin-bottom:8px">
            <span>📝 ${cNotes.length} 笔记</span>
            <span>🃏 ${cCards.length} 卡片</span>
            <span>✅ ${cQuestions.length} 题目</span>
          </div>
          <div class="progress-bar" style="margin-bottom:4px">
            <div class="progress-fill" style="width:${progress}%"></div>
          </div>
          <div class="card-meta">
            <span>掌握率: ${progress}%</span>
            <span>${mastered}/${total} 已掌握</span>
          </div>
        </div>
      `;
    }).join('');

    panel.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-value">${todayReviews}/${goal}</div>
          <div class="stat-label">今日复习目标</div>
          <div class="progress-bar" style="margin-top:6px;height:5px"><div class="progress-fill" style="width:${goalProgress}%"></div></div>
        </div>
        <div class="stat-card"><div class="stat-value">${dueCount}</div><div class="stat-label">待复习</div></div>
        <div class="stat-card"><div class="stat-value">${totalItems.length}</div><div class="stat-label">总学习条目</div></div>
        <div class="stat-card"><div class="stat-value">${reviewHistory.length}</div><div class="stat-label">历史复习次数</div></div>
      </div>

      <h4 style="font-size:13px;margin:8px 0 10px;color:var(--text)">📈 掌握程度分布</h4>
      <div style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap">
        ${this.state.settings.masteryLevels.map((l, i) => `
          <div style="flex:1;min-width:80px;text-align:center;padding:8px;background:var(--bg-card);border-radius:6px;border:1px solid var(--border)">
            <div class="mastery-badge mastery-${i}" style="margin-bottom:4px;display:inline-block">${l}</div>
            <div style="font-size:18px;font-weight:700;color:var(--text)">${masteryStats[i]}</div>
          </div>
        `).join('')}
      </div>

      <h4 style="font-size:13px;margin:8px 0 10px;color:var(--text)">📚 课程进度</h4>
      ${coursesHtml}
    `;
  },

  // ============ 设置面板 ============
  async renderSettingsPanel() {
    const panel = document.getElementById('panel-settings');
    const s = this.state.settings;
    panel.innerHTML = `
      <div class="card">
        <h4 style="font-size:13px;margin-bottom:12px">🎯 学习目标</h4>
        <div class="form-group">
          <label class="label">每日复习目标（条）</label>
          <input type="number" class="text-input" id="dailyGoal" value="${s.dailyGoal}" min="1" max="100">
        </div>
      </div>

      <div class="card">
        <h4 style="font-size:13px;margin-bottom:12px">⏰ 复习提醒</h4>
        <div class="toggle-row">
          <div>
            <div class="toggle-label">启用每日复习提醒</div>
            <div class="toggle-desc">在设定时间通过浏览器通知提醒复习</div>
          </div>
          <div class="toggle-switch ${s.reminderEnabled ? 'active' : ''}" id="reminderToggle" onclick="App.toggleSetting(this, 'reminderEnabled')"></div>
        </div>
        <div class="form-group" style="margin-top:12px">
          <label class="label">提醒时间</label>
          <input type="time" class="text-input" id="reminderTime" value="${s.reminderTime}">
        </div>
      </div>

      <div class="card">
        <h4 style="font-size:13px;margin-bottom:12px">🔄 间隔复习设置</h4>
        <div class="form-group">
          <label class="label">复习间隔（天，用逗号分隔，对应4个掌握等级）</label>
          <input type="text" class="text-input" id="intervalDays" value="${s.intervalDays.join(',')}">
        </div>
      </div>

      <div class="card">
        <h4 style="font-size:13px;margin-bottom:12px">📊 掌握等级标签</h4>
        <div class="form-group">
          <label class="label">用逗号分隔4个等级，从低到高</label>
          <input type="text" class="text-input" id="masteryLevels" value="${s.masteryLevels.join(',')}">
        </div>
      </div>

      <div class="card">
        <h4 style="font-size:13px;margin-bottom:12px">💾 数据管理</h4>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button class="btn btn-success btn-sm" onclick="App.exportReviewList('json')">📥 导出所有数据 (JSON)</button>
          <button class="btn btn-success btn-sm" onclick="App.exportReviewList('markdown')">📥 导出复习清单 (Markdown)</button>
          <button class="btn btn-warning btn-sm" onclick="App.importData()">📤 导入数据 (JSON)</button>
          <button class="btn btn-danger btn-sm" onclick="App.clearAllData()">🗑 清除所有数据</button>
        </div>
      </div>

      <div style="text-align:center;padding:20px 0 30px;color:var(--text-secondary);font-size:11px">
        StudyHelper v1.0.0 · 祝你学习进步！💪
      </div>
    `;

    ['dailyGoal', 'reminderTime', 'intervalDays', 'masteryLevels'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => this.saveSettings());
    });
  },

  async toggleSetting(el, key) {
    el.classList.toggle('active');
    this.state.settings[key] = el.classList.contains('active');
    await this.saveSettings();
  },

  async saveSettings() {
    const s = this.state.settings;
    s.dailyGoal = parseInt(document.getElementById('dailyGoal').value) || 10;
    s.reminderTime = document.getElementById('reminderTime').value || '20:00';
    s.intervalDays = document.getElementById('intervalDays').value.split(',').map(x => parseInt(x.trim())).filter(x => x > 0);
    if (s.intervalDays.length < 4) s.intervalDays = [1, 3, 7, 14, 30];
    s.masteryLevels = document.getElementById('masteryLevels').value.split(',').map(x => x.trim()).filter(x => x);
    if (s.masteryLevels.length < 4) s.masteryLevels = ['未学习', '学习中', '已掌握', '已精通'];

    await Storage.saveSettings(s);
    await chrome.runtime.sendMessage({ action: 'scheduleReminder', data: s });
  },

  async importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      try {
        const data = JSON.parse(text);
        if (!confirm('导入将合并现有数据，是否继续？')) return;
        await chrome.storage.local.set(data);
        await this.loadData();
        await this.renderCourseSelect();
        alert('导入成功！');
        this.switchPanel('progress');
      } catch (err) {
        alert('导入失败：无效的 JSON 文件');
      }
    };
    input.click();
  },

  async clearAllData() {
    if (!confirm('确定清除所有数据？此操作不可恢复！')) return;
    if (!confirm('再次确认：所有笔记、卡片、题目和设置都将被永久删除！')) return;
    await chrome.storage.local.clear();
    await this.loadData();
    await this.renderCourseSelect();
    alert('所有数据已清除');
    this.switchPanel('notes');
  },

  // ============ 全局搜索 ============
  async handleSearch(keyword) {
    const container = document.querySelector('.search-bar');
    const existing = document.getElementById('searchResults');
    existing?.remove();
    if (!keyword) return;
    const results = await Storage.search(keyword);
    if (results.length === 0) return;

    const typeNames = { note: '📝 笔记', card: '🃏 卡片', question: '✅ 题目', course: '📚 课程' };
    const div = document.createElement('div');
    div.className = 'search-results';
    div.id = 'searchResults';
    div.innerHTML = results.slice(0, 20).map(r => `
      <div class="search-result-item" onclick="App.jumpToSearchResult('${r.type}','${r.data.id}','${r.data.courseId || r.data.id}')">
        <div class="search-result-type">${typeNames[r.type] || r.type}</div>
        <div class="search-result-text">${this.escapeHtml(r.data.content || r.data.question || r.data.name || r.data.answer || '')}</div>
        ${r.course ? `<div class="search-result-course">课程: ${this.escapeHtml(r.course.name)}</div>` : ''}
      </div>
    `).join('');
    container.style.position = 'relative';
    container.appendChild(div);
  },

  hideSearchResults() {
    document.getElementById('searchResults')?.remove();
  },

  async jumpToSearchResult(type, id, courseId) {
    this.hideSearchResults();
    if (courseId) {
      this.state.currentCourseId = courseId;
      await Storage.setCurrentCourseId(courseId);
      await this.renderCourseSelect();
    }
    const panelMap = { note: 'notes', card: 'cards', question: 'questions', course: 'progress' };
    this.switchPanel(panelMap[type] || 'notes');
    document.getElementById('globalSearch').value = '';
  },

  // ============ 通用方法 ============
  async cycleMastery(type, id) {
    let item;
    if (type === 'note') {
      item = (await Storage.getNotes()).find(n => n.id === id);
      item.mastery = ((item.mastery || 0) + 1) % 4;
      item.nextReviewAt = Storage.calculateNextReview(item.mastery, this.state.settings);
      await Storage.saveNote(item);
    } else if (type === 'card') {
      item = (await Storage.getCards()).find(c => c.id === id);
      item.mastery = ((item.mastery || 0) + 1) % 4;
      item.nextReviewAt = Storage.calculateNextReview(item.mastery, this.state.settings);
      await Storage.saveCard(item);
    } else {
      item = (await Storage.getQuestions()).find(q => q.id === id);
      item.mastery = ((item.mastery || 0) + 1) % 4;
      item.nextReviewAt = Storage.calculateNextReview(item.mastery, this.state.settings);
      await Storage.saveQuestion(item);
    }
    this.switchPanel(this.state.currentPanel);
  },

  renderEmpty(text, icon = '📭') {
    return `<div class="empty-state">
      <div class="empty-icon">${icon}</div>
      <div class="empty-text">${text}</div>
    </div>`;
  },

  openModal(html) {
    document.getElementById('modalContent').innerHTML = html;
    document.getElementById('modal').classList.remove('hidden');
  },

  closeModal() {
    document.getElementById('modal').classList.add('hidden');
    document.getElementById('modalContent').innerHTML = '';
  },

  viewImage(src) {
    const overlay = document.createElement('div');
    overlay.className = 'image-viewer-overlay';
    overlay.innerHTML = `<img src="${src}">`;
    overlay.onclick = () => overlay.remove();
    document.body.appendChild(overlay);
  },

  escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  },

  initTagInput(tags) {
    this.state.currentTags = [...tags];
    const input = document.getElementById('tagInput');
    if (!input) return;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const val = input.value.trim().replace(/^#/, '');
        if (val && !this.state.currentTags.includes(val)) {
          this.state.currentTags.push(val);
          this.refreshTagDisplay();
        }
        input.value = '';
      } else if (e.key === 'Backspace' && !input.value) {
        this.state.currentTags.pop();
        this.refreshTagDisplay();
      }
    });
  },

  refreshTagDisplay() {
    const wrap = document.getElementById('tagInputWrap');
    const input = document.getElementById('tagInput');
    wrap.querySelectorAll('.tag-item').forEach(el => el.remove());
    this.state.currentTags.forEach(t => {
      const span = document.createElement('span');
      span.className = 'tag-item';
      span.innerHTML = `#${this.escapeHtml(t)}<span class="tag-remove">×</span>`;
      span.querySelector('.tag-remove').onclick = () => {
        this.state.currentTags = this.state.currentTags.filter(x => x !== t);
        this.refreshTagDisplay();
      };
      wrap.insertBefore(span, input);
    });
  },

  removeTag(el, tag) {
    this.state.currentTags = this.state.currentTags.filter(t => t !== tag);
    this.refreshTagDisplay();
  },

  getTagsFromInput() {
    const input = document.getElementById('tagInput');
    const val = input?.value.trim().replace(/^#/, '');
    if (val && !this.state.currentTags.includes(val)) {
      this.state.currentTags.push(val);
    }
    return this.state.currentTags || [];
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
