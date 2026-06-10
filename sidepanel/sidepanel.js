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
    if (['notes', 'cards', 'questions'].includes(panelId)) {
      this.scrollToHighlighted();
    }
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
    const isNew = !id;
    if (isNew) this.state.currentCourseId = saved.id;
    await this.loadData();
    await this.renderCourseSelect();
    this.closeModal();

    if (isNew) {
      const pendingNote = await Storage.get('pendingNote');
      if (pendingNote) {
        this.switchPanel('notes');
        setTimeout(() => this.showNoteModal(null, pendingNote), 200);
        return;
      }
    }
    this.switchPanel(this.state.currentPanel);
  },

  async deleteCourse(id) {
    if (!confirm('确定删除此课程及其所有笔记、卡片、题目和复习记录吗？此操作不可恢复。')) return;
    await Storage.deleteCourse(id);
    if (this.state.currentCourseId === id) {
      await this.loadData();
      this.state.currentCourseId = this.state.courses.length > 0 ? this.state.courses[0].id : null;
      await Storage.setCurrentCourseId(this.state.currentCourseId);
    } else {
      await this.loadData();
    }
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
    if (!this.state.selectedNoteIds) this.state.selectedNoteIds = new Set();
    let notes = await Storage.getNotesByCourse(this.state.currentCourseId);
    if (this.state.filters.mastery !== null && this.state.filters.mastery !== undefined) {
      notes = notes.filter(n => n.mastery === this.state.filters.mastery);
    }
    notes.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const selIds = this.state.selectedNoteIds;
    // 清理不存在的ID
    const existIds = new Set(notes.map(n => n.id));
    for (const id of [...selIds]) if (!existIds.has(id)) selIds.delete(id);

    const filterBtns = this.state.settings.masteryLevels.map((l, i) =>
      `<button class="filter-btn ${this.state.filters.mastery === i ? 'active' : ''}" onclick="App.setNoteFilter(${i})">${l}</button>`
    ).join('');

    const notesHtml = notes.length ? notes.map(n => this.renderNoteCard(n, selIds.has(n.id))).join('') :
      this.renderEmpty('暂无笔记摘录，点击下方按钮添加', '📋');

    const hasSelected = selIds.size > 0;

    panel.innerHTML = `
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.captureFromVideo()">🎬 从视频记录</button>
        <button class="btn btn-success btn-sm" onclick="App.showNoteModal()">+ 新建笔记</button>
        ${hasSelected ? `
          <button class="btn btn-sm" style="background:var(--info);color:white" onclick="App.batchAddTags()">🏷 加标签(${selIds.size})</button>
          <button class="btn btn-sm" style="background:var(--warning);color:white" onclick="App.batchGenerateCards()">🃏 生成卡片(${selIds.size})</button>
          <button class="btn btn-secondary btn-sm" onclick="App.batchMoveCourse()">📦 移动课程(${selIds.size})</button>
          <button class="btn btn-danger btn-sm" onclick="App.batchDeleteNotes()">🗑 删除(${selIds.size})</button>
          <button class="btn btn-secondary btn-sm" onclick="App.clearNoteSelection()">× 取消全选</button>
        ` : `
          <button class="btn btn-secondary btn-sm" onclick="App.toggleSelectAllNotes(true)">☑ 全选</button>
        `}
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

  toggleNoteSelect(id, checked) {
    if (!this.state.selectedNoteIds) this.state.selectedNoteIds = new Set();
    if (checked) this.state.selectedNoteIds.add(id);
    else this.state.selectedNoteIds.delete(id);
    this.renderNotesPanel();
  },

  async toggleSelectAllNotes(select) {
    if (!this.state.currentCourseId) return;
    const notes = await Storage.getNotesByCourse(this.state.currentCourseId);
    this.state.selectedNoteIds = new Set(select ? notes.map(n => n.id) : []);
    this.renderNotesPanel();
  },

  clearNoteSelection() {
    this.state.selectedNoteIds = new Set();
    this.renderNotesPanel();
  },

  async batchAddTags() {
    const ids = [...(this.state.selectedNoteIds || [])];
    if (ids.length === 0) return;
    const tagsStr = prompt('输入要添加的标签（用逗号分隔）：');
    if (!tagsStr) return;
    const newTags = tagsStr.split(/[,，]/).map(t => t.trim()).filter(Boolean);
    if (newTags.length === 0) return;
    const notes = await Storage.getNotes();
    for (const note of notes) {
      if (!ids.includes(note.id)) continue;
      const merged = Array.from(new Set([...(note.tags || []), ...newTags]));
      note.tags = merged;
      await Storage.saveNote(note);
    }
    this.state.selectedNoteIds = new Set();
    alert(`已为 ${ids.length} 条笔记添加标签：${newTags.map(t => '#'+t).join(' ')}`);
    this.renderNotesPanel();
  },

  async batchGenerateCards() {
    const ids = [...(this.state.selectedNoteIds || [])];
    if (ids.length === 0) return;
    const notes = await Storage.getNotes();
    let created = 0;
    for (const note of notes) {
      if (!ids.includes(note.id)) continue;
      if (!note.content || note.content.length < 5) continue;
      const snippet = note.content.substring(0, 80);
      await Storage.saveCard({
        courseId: note.courseId,
        question: `关于"${note.tags?.[0] || '知识点'}"：${snippet}${note.content.length > 80 ? '...' : ''} 请回顾相关内容？`,
        answer: note.content,
        mastery: 0,
        noteId: note.id,
        nextReviewAt: Storage.calculateNextReview(0, this.state.settings)
      });
      created++;
    }
    this.state.selectedNoteIds = new Set();
    alert(`已生成 ${created} 张问答卡片！`);
    this.renderNotesPanel();
  },

  async batchMoveCourse() {
    const ids = [...(this.state.selectedNoteIds || [])];
    if (ids.length === 0) return;
    if (this.state.courses.length < 2) {
      alert('需要先创建至少2个课程才能移动。请新建课程。');
      return;
    }
    const otherCourses = this.state.courses.filter(c => c.id !== this.state.currentCourseId);
    const optionsHtml = otherCourses.map(c => `<option value="${c.id}">${this.escapeHtml(c.name)}</option>`).join('');
    const html = `
      <div class="modal-header">
        <div class="modal-title">移动 ${ids.length} 条笔记到其他课程</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <div class="form-group">
        <label class="label">选择目标课程</label>
        <select class="select-input" id="moveTargetCourse">${optionsHtml}</select>
      </div>
      <p style="font-size:11px;color:var(--text-secondary)">提示：移动后，这些笔记的复习记录、全局搜索和复习列表中的课程归属会自动同步更新。</p>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.confirmBatchMove()">确认移动</button>
      </div>
    `;
    this.openModal(html);
  },

  async confirmBatchMove() {
    const targetId = document.getElementById('moveTargetCourse').value;
    const ids = [...(this.state.selectedNoteIds || [])];
    if (!targetId || ids.length === 0) return;
    const notes = await Storage.getNotes();
    for (const note of notes) {
      if (!ids.includes(note.id)) continue;
      note.courseId = targetId;
      await Storage.saveNote(note);
    }
    // 同时更新卡片和题目中关联noteId的那些
    const cards = await Storage.getCards();
    for (const card of cards) {
      if (card.noteId && ids.includes(card.noteId)) {
        card.courseId = targetId;
        await Storage.saveCard(card);
      }
    }
    this.state.selectedNoteIds = new Set();
    this.closeModal();
    alert(`已将 ${ids.length} 条笔记移动到目标课程！`);
    this.renderNotesPanel();
  },

  async batchDeleteNotes() {
    const ids = [...(this.state.selectedNoteIds || [])];
    if (ids.length === 0) return;
    if (!confirm(`确定删除选中的 ${ids.length} 条笔记吗？此操作不可恢复。`)) return;
    for (const id of ids) {
      await Storage.deleteNote(id);
    }
    this.state.selectedNoteIds = new Set();
    this.renderNotesPanel();
  },

  renderNoteCard(note, selected = false) {
    const masteryLabel = this.state.settings.masteryLevels[note.mastery] || '未学习';
    const tagsHtml = (note.tags || []).map(t => `<span class="tag">#${t}</span>`).join(' ');
    const isHighlight = this.state.highlightItemId === note.id;
    if (isHighlight) setTimeout(() => this.clearHighlight(), 2500);
    return `
      <div id="item-${note.id}" class="card" style="${selected ? 'border:2px solid var(--primary);background:#f0f5ff' : ''}${isHighlight ? 'box-shadow:0 0 0 3px rgba(102,126,234,0.4);background:#fffbeb;animation:highlightPulse 0.8s ease-in-out 3' : ''}">
        <div class="card-header">
          <div style="display:flex;gap:8px;align-items:flex-start;flex:1;min-width:0">
            <input type="checkbox" style="width:16px;height:16px;cursor:pointer;margin-top:2px;flex-shrink:0"
                   ${selected ? 'checked' : ''}
                   onchange="App.toggleNoteSelect('${note.id}', this.checked)">
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1;min-width:0">
              ${note.timestamp !== undefined && note.url ? `<span class="timestamp-badge" onclick="App.jumpToVideo('${note.url}', ${note.timestamp})">⏱ ${Storage.formatTime(note.timestamp)}</span>` : ''}
              <span class="mastery-badge mastery-${note.mastery}">${masteryLabel}</span>
            </div>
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
    if (!id && !this.state.currentCourseId && this.state.courses.length === 0) {
      const ok = confirm('还没有课程，先创建一个课程才能保存笔记。是否新建课程？');
      if (ok) {
        await Storage.set('pendingNote', preset);
        this.closeModal();
        this.showCourseModal();
        return;
      } else {
        return;
      }
    }
    if (!id && !this.state.currentCourseId && this.state.courses.length > 0) {
      await Storage.set('pendingNote', preset);
      this.showCoursePickerForNote(preset);
      return;
    }

    const note = id ? (await Storage.getNotes()).find(n => n.id === id) : {
      content: preset.content || '',
      timestamp: preset.timestamp,
      url: preset.url,
      videoTitle: preset.title || preset.videoTitle,
      tags: preset.tags || [],
      screenshot: preset.screenshot || '',
      mastery: 0
    };
    const tagsStr = (note.tags || []).join(',');
    const hasVideo = note.timestamp !== undefined || note.url || note.videoTitle;
    const html = `
      <div class="modal-header">
        <div class="modal-title">${id ? '编辑笔记' : '新建笔记摘录'}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      ${!id && this.state.currentCourseId ? `
        <div class="card-meta" style="margin-bottom:12px;padding:8px;background:var(--bg-hover);border-radius:6px">
          📚 所属课程：<strong>${this.escapeHtml(this.state.courses.find(c=>c.id===this.state.currentCourseId)?.name || '')}</strong>
        </div>` : ''}
      ${hasVideo ? `
        <div class="card-meta" style="margin-bottom:10px;padding:8px;background:#ebf8ff;border-radius:6px;color:#2b6cb0">
          ${note.videoTitle ? `🎬 来源：${this.escapeHtml(note.videoTitle)}<br>` : ''}
          ${note.timestamp !== undefined ? `⏱ 时间点：${Storage.formatTime(note.timestamp)}` : ''}
        </div>
        ${note.timestamp !== undefined ? `
        <div class="form-group">
          <label class="label">调整时间点（可选）</label>
          <input type="text" class="text-input" id="noteTimestamp" value="${Storage.formatTime(note.timestamp)}" placeholder="如 12:34">
        </div>` : ''}` : ''}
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
          <button class="btn btn-secondary btn-sm btn-block" onclick="App.attachScreenshot()">📷 ${note.screenshot ? '重新截取页面截图' : '附加当前页面截图'}</button>
          <img id="screenshotPreview" class="screenshot-thumb" style="${note.screenshot ? '' : 'display:none'}margin-top:8px" src="${note.screenshot || ''}">
        </div>` : ''}
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.saveNote(${id ? `'${id}'` : 'null'}, ${note.timestamp !== undefined})">保存</button>
      </div>
    `;
    this.openModal(html);
    this.state.pendingPreset = preset;
    setTimeout(() => this.initTagInput(note.tags || []), 50);
    setTimeout(() => document.getElementById('noteContent')?.focus(), 100);
  },

  showCoursePickerForNote(preset) {
    const html = `
      <div class="modal-header">
        <div class="modal-title">请选择保存到哪个课程</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <p style="font-size:12px;color:var(--text-secondary);margin-bottom:12px">笔记需要归属到一个课程中，请选择或新建：</p>
      <div style="max-height:300px;overflow-y:auto;margin-bottom:12px;border:1px solid var(--border);border-radius:6px">
        ${this.state.courses.map(c => `
          <div onclick="App.pickCourseForNote('${c.id}')" style="padding:10px 12px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center" onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background=''">
            <span style="font-size:13px;font-weight:500">${this.escapeHtml(c.name)}</span>
            <span style="font-size:11px;color:var(--text-secondary)">${(c.description || '').substring(0, 20)}${c.description?.length > 20 ? '...' : ''}</span>
          </div>
        `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.showCourseModal()">+ 新建课程</button>
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
      </div>
    `;
    this.openModal(html);
  },

  async pickCourseForNote(courseId) {
    this.state.currentCourseId = courseId;
    await Storage.setCurrentCourseId(courseId);
    await this.renderCourseSelect();
    const preset = await Storage.get('pendingNote');
    this.closeModal();
    this.showNoteModal(null, preset || {});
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
    const previewScreenshot = screenshotEl && screenshotEl.style.display !== 'none' ? screenshotEl.src : '';

    const pending = await Storage.get('pendingNote');
    const preset = this.state.pendingPreset || {};
    const note = id ? (await Storage.getNotes()).find(n => n.id === id) : {
      courseId: this.state.currentCourseId,
      url: pending?.url || preset.url,
      videoTitle: pending?.title || pending?.videoTitle || preset.title || preset.videoTitle,
      screenshot: pending?.screenshot || preset.screenshot || '',
      timestamp: pending?.timestamp !== undefined ? pending.timestamp : preset.timestamp
    };
    if (!id) {
      await Storage.set('pendingNote', null);
      this.state.pendingPreset = null;
    }

    note.content = content;
    if (hasTimestamp) note.timestamp = timestamp;
    note.tags = tags;
    note.mastery = mastery;
    if (previewScreenshot && previewScreenshot !== 'about:blank') {
      note.screenshot = previewScreenshot;
    }
    if (!note.screenshot && pending?.screenshot) note.screenshot = pending.screenshot;
    if (!note.screenshot && preset.screenshot) note.screenshot = preset.screenshot;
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
      if (this.state.courses.length === 0) {
        const ok = confirm('还没有课程，需要先创建一个课程才能保存笔记。是否新建课程？');
        if (ok) this.showCourseModal();
        return;
      } else {
        this.showCoursePickerForCapture();
        return;
      }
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

  async showCoursePickerForCapture() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let videoHint = '';
    if (tab) {
      const info = await chrome.runtime.sendMessage({ action: 'getVideoInfo', tabId: tab.id });
      if (info) videoHint = `🎬 检测到视频：${info.title || '未知'}`;
    }
    const html = `
      <div class="modal-header">
        <div class="modal-title">请选择保存笔记的课程</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      ${videoHint ? `<div style="padding:8px 12px;background:#ebf8ff;border-radius:6px;margin-bottom:12px;font-size:11px;color:#2b6cb0">${videoHint}</div>` : ''}
      <p style="font-size:11px;color:var(--text-secondary);margin-bottom:10px">笔记需要归属到一个课程，请选择或新建：</p>
      <div style="max-height:260px;overflow-y:auto;margin-bottom:12px;border:1px solid var(--border);border-radius:6px">
        ${this.state.courses.map(c => `
          <div onclick="App.pickCourseAndCapture('${c.id}')" style="padding:10px 12px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center" onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background=''">
            <span style="font-size:13px;font-weight:500">${this.escapeHtml(c.name)}</span>
            <span style="font-size:11px;color:var(--text-secondary)">${(c.description || '').substring(0, 20)}${(c.description||'').length > 20 ? '...' : ''}</span>
          </div>
        `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.showCourseModal()">+ 新建课程</button>
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
      </div>
    `;
    this.openModal(html);
  },

  async pickCourseAndCapture(courseId) {
    this.state.currentCourseId = courseId;
    await Storage.setCurrentCourseId(courseId);
    await this.renderCourseSelect();
    this.closeModal();
    this.captureFromVideo();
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
    if (!pending) return;
    if (this.state.currentCourseId) {
      setTimeout(() => {
        this.showNoteModal(null, pending);
      }, 500);
    } else if (this.state.courses.length > 0) {
      setTimeout(() => {
        this.showCoursePickerForNote(pending);
      }, 500);
    } else {
      setTimeout(() => {
        const ok = confirm('还没有课程，需要先创建一个课程才能保存笔记。是否新建课程？');
        if (ok) {
          this.showCourseModal();
        } else {
          Storage.set('pendingNote', null);
        }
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
    const isHighlight = this.state.highlightItemId === card.id;
    if (isHighlight) setTimeout(() => this.clearHighlight(), 2500);
    return `
      <div id="item-${card.id}" class="card" style="${isHighlight ? 'box-shadow:0 0 0 3px rgba(102,126,234,0.4);background:#fffbeb;animation:highlightPulse 0.8s ease-in-out 3' : ''}">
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
    const isHighlight = this.state.highlightItemId === q.id;
    if (isHighlight) setTimeout(() => this.clearHighlight(), 2500);
    return `
      <div id="item-${q.id}" class="card" style="${isHighlight ? 'box-shadow:0 0 0 3px rgba(102,126,234,0.4);background:#fffbeb;animation:highlightPulse 0.8s ease-in-out 3' : ''}">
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
    const data = await Storage.getAll();
    const allNotes = data.notes || [];
    const allCards = data.cards || [];
    const allQuestions = data.questions || [];

    const isDue = (item) => !item.nextReviewAt || item.nextReviewAt <= now;
    const dueNotes = allNotes.filter(isDue);
    const dueCards = allCards.filter(isDue);
    const dueQuestions = allQuestions.filter(isDue);
    const totalDue = dueNotes.length + dueCards.length + dueQuestions.length;
    const totalItems = allNotes.length + allCards.length + allQuestions.length;

    panel.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${totalDue}</div><div class="stat-label">待复习</div></div>
        <div class="stat-card"><div class="stat-value">${totalItems}</div><div class="stat-label">总条目</div></div>
        <div class="stat-card"><div class="stat-value">${dueNotes.length}</div><div class="stat-label">笔记待复习</div></div>
        <div class="stat-card"><div class="stat-value">${dueCards.length + dueQuestions.length}</div><div class="stat-label">题目待复习</div></div>
      </div>
      <div class="action-row">
        <button class="btn btn-primary btn-sm" onclick="App.startReview()">▶ 快速复习（待复习）</button>
        <button class="btn btn-sm" style="background:var(--secondary);color:white" onclick="App.showSpecialReviewConfig()">🎯 专项复习</button>
        <button class="btn btn-success btn-sm" onclick="App.exportReviewList('markdown')">📥 导出 MD</button>
        <button class="btn btn-secondary btn-sm" onclick="App.exportReviewList('json')">📥 导出 JSON</button>
      </div>
      <div class="filter-bar">
        <button class="filter-btn active" onclick="App.filterReview('all', this)">全部待复习</button>
        <button class="filter-btn" onclick="App.filterReview('notes', this)">笔记</button>
        <button class="filter-btn" onclick="App.filterReview('cards', this)">卡片</button>
        <button class="filter-btn" onclick="App.filterReview('questions', this)">题目</button>
        <button class="filter-btn" style="color:var(--danger)" onclick="App.filterReview('weak', this)">⚠️ 薄弱点</button>
      </div>
      <div id="reviewList"></div>
    `;
    this.renderReviewList('all');
  },

  async showSpecialReviewConfig() {
    const data = await Storage.getAll();
    const courses = data.courses || [];
    const allTags = new Set();
    (data.notes || []).forEach(n => (n.tags || []).forEach(t => allTags.add(t)));
    const tagList = [...allTags];

    const html = `
      <div class="modal-header">
        <div class="modal-title">🎯 专项复习 - 设置筛选条件</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>

      <div class="form-group">
        <label class="label">课程（多选，留空=全部）</label>
        <div style="display:flex;flex-wrap:wrap;gap:6px;max-height:90px;overflow-y:auto;padding:6px;border:1px solid var(--border);border-radius:6px">
          ${courses.length === 0 ? '<span style="font-size:11px;color:var(--text-secondary)">暂无课程</span>' : courses.map(c => `
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;padding:3px 8px;border-radius:12px;background:var(--bg-hover)" onclick="event.stopPropagation()">
              <input type="checkbox" class="src-course" value="${c.id}" checked> ${this.escapeHtml(c.name)}
            </label>
          `).join('')}
        </div>
      </div>

      <div class="form-group">
        <label class="label">题型</label>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;padding:4px 10px;border-radius:12px;background:var(--bg-hover)">
            <input type="checkbox" class="src-type" value="note" checked> 📝笔记
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;padding:4px 10px;border-radius:12px;background:var(--bg-hover)">
            <input type="checkbox" class="src-type" value="card" checked> 🃏卡片
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;padding:4px 10px;border-radius:12px;background:var(--bg-hover)">
            <input type="checkbox" class="src-type" value="question" checked> ✅题目
          </label>
        </div>
      </div>

      <div class="form-group">
        <label class="label">标签（多选，留空=全部）</label>
        <div style="display:flex;flex-wrap:wrap;gap:5px;max-height:80px;overflow-y:auto;padding:6px;border:1px solid var(--border);border-radius:6px">
          ${tagList.length === 0 ? '<span style="font-size:11px;color:var(--text-secondary)">暂无标签</span>' : tagList.map(t => `
            <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;cursor:pointer;padding:2px 7px;border-radius:10px;background:#ebf4ff;color:var(--primary)">
              <input type="checkbox" class="src-tag" value="${t}"> #${this.escapeHtml(t)}
            </label>
          `).join('')}
        </div>
      </div>

      <div class="form-group">
        <label class="label">掌握程度</label>
        <div style="display:flex;flex-wrap:wrap;gap:5px">
          ${this.state.settings.masteryLevels.map((l, i) => `
            <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;cursor:pointer;padding:3px 7px;border-radius:10px;background:var(--bg-hover)">
              <input type="checkbox" class="src-mastery" value="${i}" checked> <span class="mastery-badge mastery-${i}" style="font-size:10px">${l}</span>
            </label>
          `).join('')}
        </div>
      </div>

      <div class="form-group">
        <label class="label">内容范围</label>
        <select class="select-input" id="srcScope">
          <option value="due">只复习待复习内容</option>
          <option value="all">复习全部匹配内容</option>
          <option value="random20">随机抽取 20 条匹配内容</option>
          <option value="random50">随机抽取 50 条匹配内容</option>
        </select>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="App.closeModal()">取消</button>
        <button class="btn btn-primary" onclick="App.startSpecialReview()">▶ 开始专项复习</button>
      </div>
    `;
    this.openModal(html);
  },

  async startSpecialReview() {
    const data = await Storage.getAll();
    const now = Date.now();
    const selectedCourses = [...document.querySelectorAll('.src-course:checked')].map(el => el.value);
    const selectedTypes = [...document.querySelectorAll('.src-type:checked')].map(el => el.value);
    const selectedTags = [...document.querySelectorAll('.src-tag:checked')].map(el => el.value);
    const selectedMastery = [...document.querySelectorAll('.src-mastery:checked')].map(el => parseInt(el.value));
    const scope = document.getElementById('srcScope').value;

    if (selectedTypes.length === 0) { alert('请至少选择一种题型'); return; }
    if (selectedMastery.length === 0) { alert('请至少选择一种掌握程度'); return; }

    const matchCourse = (item) => selectedCourses.length === 0 || selectedCourses.includes(item.courseId);
    const matchMastery = (item) => selectedMastery.includes(item.mastery || 0);
    const matchTags = (item) => {
      if (selectedTags.length === 0) return true;
      const itemTags = item.tags || [];
      return selectedTags.some(t => itemTags.includes(t));
    };
    const matchDue = (item) => scope === 'all' || !item.nextReviewAt || item.nextReviewAt <= now;

    let queue = [];
    if (selectedTypes.includes('note')) {
      queue.push(...(data.notes || []).filter(n => matchCourse(n) && matchMastery(n) && matchTags(n) && matchDue(n)).map(n => ({ type: 'note', data: n })));
    }
    if (selectedTypes.includes('card')) {
      queue.push(...(data.cards || []).filter(c => matchCourse(c) && matchMastery(c) && matchDue(c)).map(c => ({ type: 'card', data: c })));
    }
    if (selectedTypes.includes('question')) {
      queue.push(...(data.questions || []).filter(q => matchCourse(q) && matchMastery(q) && matchDue(q)).map(q => ({ type: 'question', data: q })));
    }

    // 标签匹配特殊处理：若选择了标签，则进一步过滤笔记中带标签的条目，卡片/题目也按关联noteId或包含标签关键词过滤
    if (selectedTags.length > 0) {
      const noteIdsWithTag = new Set(queue.filter(x => x.type === 'note').map(x => x.data.id));
      queue = queue.filter(x => {
        if (x.type === 'note') return true;
        if (x.type === 'card') {
          const txt = (x.data.question || '') + (x.data.answer || '');
          return selectedTags.some(t => txt.includes(t)) || noteIdsWithTag.has(x.data.noteId);
        }
        if (x.type === 'question') {
          const txt = (x.data.question || '') + (x.data.options || []).join(' ');
          return selectedTags.some(t => txt.includes(t));
        }
        return true;
      });
    }

    // 打乱
    queue.sort(() => Math.random() - 0.5);
    // 范围限制
    if (scope === 'random20' && queue.length > 20) queue = queue.slice(0, 20);
    if (scope === 'random50' && queue.length > 50) queue = queue.slice(0, 50);

    if (queue.length === 0) {
      alert('没有匹配的复习内容，请放宽筛选条件');
      return;
    }

    // 保存初始掌握度用于统计
    const initialMastery = {};
    queue.forEach(({ type, data }) => { initialMastery[`${type}:${data.id}`] = data.mastery || 0; });

    this.state.reviewQueue = queue;
    this.state.reviewIndex = 0;
    this.state.reviewMode = 'special';
    this.state.reviewStats = {
      initialMastery,
      results: [],
      correctCount: 0,
      questionTotal: 0
    };
    this.closeModal();
    this.showReviewItem();
  },

  async renderReviewList(type) {
    const now = Date.now();
    const isDue = (item) => !item.nextReviewAt || item.nextReviewAt <= now;

    if (type === 'weak') {
      this.renderWeakPoints();
      return;
    }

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

  async renderWeakPoints() {
    const data = await Storage.getAll();
    const reviewHistory = data.reviewHistory || [];
    const allNotes = data.notes || [];
    const allCards = data.cards || [];
    const allQuestions = data.questions || [];
    const courses = data.courses || [];
    const courseMap = Object.fromEntries(courses.map(c => [c.id, c.name]));

    const recent7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentReviews = reviewHistory.filter(r => r.createdAt >= recent7d);

    // 找做错(题目result=0/1且itemType=question) 或掌握下降的条目
    const weakItemIds = new Map();
    recentReviews.forEach(r => {
      if (r.result <= 1) {
        const key = `${r.itemType}:${r.itemId}`;
        if (!weakItemIds.has(key)) weakItemIds.set(key, { type: r.itemType, id: r.itemId, courseId: r.courseId, failCount: 0 });
        weakItemIds.get(key).failCount++;
      }
    });

    // 也加入 mastery=0 的条目（未学习/学习中）
    const lowMasteryItems = [
      ...allNotes.filter(n => n.mastery <= 1).map(n => ({ type: 'note', id: n.id, courseId: n.courseId, data: n, failCount: 0 })),
      ...allCards.filter(c => c.mastery <= 1).map(c => ({ type: 'card', id: c.id, courseId: c.courseId, data: c, failCount: 0 })),
      ...allQuestions.filter(q => q.mastery <= 1).map(q => ({ type: 'question', id: q.id, courseId: q.courseId, data: q, failCount: 0 }))
    ];

    // 合并去重
    const weakMap = new Map();
    weakItemIds.forEach((v, k) => {
      weakMap.set(v.id, { ...v, data: null });
    });
    lowMasteryItems.forEach(v => {
      if (weakMap.has(v.id)) {
        const existing = weakMap.get(v.id);
        existing.failCount = Math.max(existing.failCount, v.failCount);
      } else {
        weakMap.set(v.id, { type: v.type, id: v.id, courseId: v.courseId, data: v.data, failCount: v.failCount });
      }
    });

    // 填充 data
    let weakList = [...weakMap.values()];
    weakList.forEach(w => {
      if (!w.data) {
        if (w.type === 'note') w.data = allNotes.find(n => n.id === w.id);
        else if (w.type === 'card') w.data = allCards.find(c => c.id === w.id);
        else w.data = allQuestions.find(q => q.id === w.id);
      }
    });
    weakList = weakList.filter(w => w.data);

    // 收集所有标签用于筛选
    const allTags = new Set();
    weakList.forEach(w => { if (w.data.tags) w.data.tags.forEach(t => allTags.add(t)); });

    if (!this.state.weakFilters) this.state.weakFilters = { courseId: null, tag: null };
    const wf = this.state.weakFilters;

    // 筛选
    let filtered = weakList;
    if (wf.courseId) filtered = filtered.filter(w => w.courseId === wf.courseId);
    if (wf.tag) filtered = filtered.filter(w => (w.data.tags || []).includes(wf.tag));

    // 排序：failCount 高的在前
    filtered.sort((a, b) => (b.failCount || 0) - (a.failCount || 0));

    const typeIcon = { note: '📝', card: '🃏', question: '✅' };
    const resultIcon = { 0: '😵', 1: '🤔' };

    const courseOptions = courses.map(c =>
      `<option value="${c.id}" ${wf.courseId === c.id ? 'selected' : ''}>${this.escapeHtml(c.name)}</option>`
    ).join('');
    const tagOptions = [...allTags].map(t =>
      `<option value="${t}" ${wf.tag === t ? 'selected' : ''}>#${this.escapeHtml(t)}</option>`
    ).join('');

    const listHtml = filtered.length ? filtered.map(w => {
      const item = w.data;
      const masteryLabel = this.state.settings.masteryLevels[item.mastery] || '未学习';
      return `
        <div class="card" style="border-left:3px solid var(--danger)">
          <div class="card-header">
            <div style="display:flex;gap:6px;align-items:center">
              <span>${typeIcon[w.type]}</span>
              <span class="mastery-badge mastery-${item.mastery}">${masteryLabel}</span>
              ${w.failCount > 0 ? `<span class="tag" style="background:#fed7d7;color:#c53030">错${w.failCount}次</span>` : ''}
            </div>
            <div class="card-actions">
              <button class="btn btn-secondary btn-sm" onclick="App.locateItem('${w.type}','${w.id}','${w.courseId}')">📍 定位</button>
            </div>
          </div>
          <div class="card-content" style="font-size:12px">${this.escapeHtml(w.type === 'note' ? item.content?.substring(0, 60) : w.type === 'card' ? item.question : item.question)}</div>
          <div class="card-meta">
            <span>📚 ${courseMap[w.courseId] || '未知'}</span>
            ${(item.tags || []).map(t => `<span class="tag">#${t}</span>`).join(' ')}
          </div>
        </div>
      `;
    }).join('') : this.renderEmpty('暂无薄弱点内容，太棒了！🎉', '💪');

    document.getElementById('reviewList').innerHTML = `
      <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;align-items:center">
        <select class="select-input" style="width:auto;flex:1;min-width:100px;font-size:11px" onchange="App.setWeakFilter('courseId',this.value)">
          <option value="">全部课程</option>
          ${courseOptions}
        </select>
        <select class="select-input" style="width:auto;flex:1;min-width:80px;font-size:11px" onchange="App.setWeakFilter('tag',this.value)">
          <option value="">全部标签</option>
          ${tagOptions}
        </select>
        ${filtered.length > 0 ? `<button class="btn btn-danger btn-sm" onclick="App.reviewWeakPoints()">🔄 重新复习这组</button>` : ''}
      </div>
      <div style="font-size:11px;color:var(--text-secondary);margin-bottom:8px">
        近7天做错或掌握度低的条目共 <strong style="color:var(--danger)">${weakList.length}</strong> 项${wf.courseId || wf.tag ? `，筛选后 ${filtered.length} 项` : ''}
      </div>
      ${listHtml}
    `;
  },

  setWeakFilter(key, value) {
    if (!this.state.weakFilters) this.state.weakFilters = {};
    this.state.weakFilters[key] = value || null;
    this.renderWeakPoints();
  },

  async reviewWeakPoints() {
    const data = await Storage.getAll();
    const wf = this.state.weakFilters || {};
    const reviewHistory = data.reviewHistory || [];
    const recent7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentReviews = reviewHistory.filter(r => r.createdAt >= recent7d);

    const weakItemIds = new Set();
    recentReviews.forEach(r => { if (r.result <= 1) weakItemIds.add(`${r.itemType}:${r.itemId}`); });

    let queue = [];
    const addIfWeak = (items, type) => {
      items.forEach(item => {
        const key = `${type}:${item.id}`;
        const isLow = (item.mastery || 0) <= 1;
        const isFailed = weakItemIds.has(key);
        if (isLow || isFailed) {
          if (wf.courseId && item.courseId !== wf.courseId) return;
          if (wf.tag && !(item.tags || []).includes(wf.tag)) return;
          queue.push({ type, data: item });
        }
      });
    };
    addIfWeak(data.notes || [], 'note');
    addIfWeak(data.cards || [], 'card');
    addIfWeak(data.questions || [], 'question');

    if (queue.length === 0) { alert('没有薄弱点内容可复习'); return; }
    queue.sort(() => Math.random() - 0.5);

    const initialMastery = {};
    queue.forEach(({ type, data }) => { initialMastery[`${type}:${data.id}`] = data.mastery || 0; });

    this.state.reviewQueue = queue;
    this.state.reviewIndex = 0;
    this.state.reviewMode = 'special';
    this.state.reviewStats = { initialMastery, results: [], correctCount: 0, questionTotal: 0 };
    this.showReviewItem();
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
      if (this.state.reviewMode === 'special') {
        this.showReviewSummary();
      } else {
        alert(`🎉 复习完成！共复习 ${q.length} 项内容。`);
        this.switchPanel('review');
      }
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
    const oldMastery = item.data.mastery || 0;
    const newMastery = Math.max(0, Math.min(3, oldMastery + (masteryDelta >= 2 ? 1 : -1)));
    item.data.mastery = newMastery;
    item.data.reviewCount = (item.data.reviewCount || 0) + 1;
    item.data.nextReviewAt = Storage.calculateNextReview(newMastery, this.state.settings);

    // 检查选项题是否答对过（通过DOM结果div）
    let questionCorrect = null;
    if (item.type === 'question') {
      const resultDiv = document.getElementById('reviewQResult');
      if (resultDiv && resultDiv.style.display === 'block') {
        questionCorrect = resultDiv.style.color.includes('success') || resultDiv.textContent.includes('正确');
      }
    }

    if (item.type === 'note') await Storage.saveNote(item.data);
    else if (item.type === 'card') await Storage.saveCard(item.data);
    else await Storage.saveQuestion(item.data);

    await Storage.addReviewRecord({
      itemType: item.type,
      itemId: item.data.id,
      courseId: item.data.courseId || this.state.currentCourseId,
      result: masteryDelta
    });

    // 统计
    if (this.state.reviewStats) {
      this.state.reviewStats.results.push({
        type: item.type,
        id: item.data.id,
        oldMastery,
        newMastery,
        result: masteryDelta,
        questionCorrect,
        nextReviewAt: item.data.nextReviewAt
      });
      if (item.type === 'question' && questionCorrect !== null) {
        this.state.reviewStats.questionTotal++;
        if (questionCorrect) this.state.reviewStats.correctCount++;
      }
    }

    this.state.reviewIndex++;
    this.showReviewItem();
  },

  showReviewSummary() {
    const { reviewStats: s, reviewQueue: q } = this.state;
    if (!s) { this.switchPanel('review'); return; }

    const total = q.length;
    const questionAcc = s.questionTotal > 0 ? Math.round((s.correctCount / s.questionTotal) * 100) : null;

    let masteryUp = 0, masteryDown = 0, masterySame = 0;
    const resultsByType = { note: [], card: [], question: [] };
    s.results.forEach(r => {
      if (r.newMastery > r.oldMastery) masteryUp++;
      else if (r.newMastery < r.oldMastery) masteryDown++;
      else masterySame++;
      resultsByType[r.type].push(r);
    });

    const nextReviewSoon = s.results.filter(r => {
      const days = Math.round((r.nextReviewAt - Date.now()) / (24 * 60 * 60 * 1000));
      return days <= 3;
    }).length;
    const nextReviewLater = s.results.filter(r => {
      const days = Math.round((r.nextReviewAt - Date.now()) / (24 * 60 * 60 * 1000));
      return days > 7;
    }).length;

    const avgNextReviewDays = s.results.length > 0
      ? Math.round(s.results.reduce((sum, r) => sum + Math.max(0, (r.nextReviewAt - Date.now()) / (24 * 60 * 60 * 1000)), 0) / s.results.length)
      : 0;

    // 建议
    let suggestion = '';
    if (questionAcc !== null) {
      if (questionAcc >= 80) suggestion = '🎉 正确率很高！可以考虑加快学习新内容。';
      else if (questionAcc >= 60) suggestion = '📈 正确率不错，建议 3 天后再复习一次这些内容。';
      else suggestion = '⚠️ 正确率较低，建议明天就重新复习这些题目。';
    } else if (masteryUp > masteryDown) {
      suggestion = '📈 掌握程度整体提升，继续保持节奏！';
    } else if (masteryDown > masteryUp) {
      suggestion = '⚠️ 掌握程度有所下降，建议缩短复习间隔。';
    } else {
      suggestion = '✨ 稳定发挥，按计划继续复习即可。';
    }

    const html = `
      <div style="position:relative;max-height:85vh;overflow-y:auto;padding-right:4px">
        <div class="modal-header" style="position:sticky;top:0;background:white;z-index:10;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:14px">
          <div>
            <div class="modal-title">🎉 专项复习完成！</div>
            <div style="font-size:11px;color:var(--text-secondary);margin-top:2px">共复习 ${total} 项内容 · ${new Date().toLocaleTimeString()}</div>
          </div>
          <button class="modal-close" onclick="App.closeModal();App.switchPanel('review')">×</button>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-value">${total}</div>
            <div class="stat-label">复习总数</div>
          </div>
          ${questionAcc !== null ? `
            <div class="stat-card">
              <div class="stat-value" style="color:${questionAcc >= 60 ? 'var(--success)' : 'var(--danger)'}">${questionAcc}%</div>
              <div class="stat-label">题目正确率 (${s.correctCount}/${s.questionTotal})</div>
            </div>
          ` : ''}
          <div class="stat-card">
            <div class="stat-value" style="color:var(--success)">${masteryUp}</div>
            <div class="stat-label">掌握提升</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--danger)">${masteryDown}</div>
            <div class="stat-label">掌握下降</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--info)">${avgNextReviewDays}天</div>
            <div class="stat-label">平均下次复习</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--warning)">${nextReviewSoon}</div>
            <div class="stat-label">3 天内需复习</div>
          </div>
        </div>

        <div style="padding:12px;background:linear-gradient(135deg,#ebf8ff,#e9d8fd);border-radius:8px;margin-bottom:14px">
          <div style="font-size:12px;font-weight:600;margin-bottom:4px">💡 学习建议</div>
          <div style="font-size:12px">${suggestion}</div>
        </div>

        <h4 style="font-size:12px;margin:4px 0 8px">📋 各题型统计</h4>
        <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:8px">
          ${[['note', '📝 笔记'], ['card', '🃏 卡片'], ['question', '✅ 题目']].map(([t, label]) => {
            const rs = resultsByType[t];
            if (rs.length === 0) return '';
            const up = rs.filter(r => r.newMastery > r.oldMastery).length;
            const down = rs.filter(r => r.newMastery < r.oldMastery).length;
            const acc = t === 'question' && s.questionTotal > 0
              ? ` · 正确 ${rs.filter(r=>r.questionCorrect).length}/${rs.length}`
              : '';
            return `
              <div style="padding:8px 10px;background:var(--bg-card);border:1px solid var(--border);border-radius:6px">
                <div style="font-size:12px;font-weight:500;margin-bottom:4px">${label} · ${rs.length} 项${acc}</div>
                <div class="progress-bar"><div class="progress-fill" style="width:${Math.round(rs.length/total*100)}%"></div></div>
                <div style="display:flex;gap:10px;margin-top:6px;font-size:11px">
                  <span style="color:var(--success)">↑ ${up} 提升</span>
                  <span style="color:var(--danger)">↓ ${down} 下降</span>
                  <span style="color:var(--text-secondary)">= ${rs.length - up - down} 持平</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <h4 style="font-size:12px;margin:4px 0 8px">📆 下次复习安排</h4>
        <div style="margin-bottom:14px;display:flex;gap:6px;flex-wrap:wrap">
          <span class="tag" style="background:#fed7d7;color:#c53030">3天内: ${nextReviewSoon} 项</span>
          <span class="tag" style="background:#feebc8;color:#c05621">4-7天: ${s.results.length - nextReviewSoon - nextReviewLater} 项</span>
          <span class="tag" style="background:#c6f6d5;color:#276749">7天以上: ${nextReviewLater} 项</span>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border)">
          <button class="btn btn-primary btn-sm" style="flex:1;min-width:100px;justify-content:center"
                  onclick="App.closeModal();App.switchPanel('progress')">
            📊 查看进度
          </button>
          <button class="btn btn-success btn-sm" style="flex:1;min-width:100px;justify-content:center"
                  onclick="App.closeModal();App.switchPanel('review')">
            🔄 返回复习
          </button>
          <button class="btn btn-secondary btn-sm"
                  onclick="App.exportReviewList('markdown')">
            📥 导出报告
          </button>
        </div>
      </div>
    `;
    this.openModal(html);
    this.state.reviewMode = null;
    this.state.reviewStats = null;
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
      const cDue = all.filter(i => !i.nextReviewAt || i.nextReviewAt <= now).length;
      const cRecent = reviewHistory.filter(r => r.courseId === course.id).slice(-5).length;
      return `
        <div class="card" style="cursor:pointer" onclick="App.showCourseDetail('${course.id}')">
          <div class="card-header">
            <div class="card-title">${this.escapeHtml(course.name)}</div>
            <button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();App.showCourseModal('${course.id}')">✎</button>
          </div>
          <div class="card-meta" style="margin-bottom:8px">
            <span>📝 ${cNotes.length}</span>
            <span>🃏 ${cCards.length}</span>
            <span>✅ ${cQuestions.length}</span>
            <span style="color:var(--danger)">⏰ ${cDue}待复习</span>
            <span style="color:var(--info)">📖 ${cRecent}次最近复习</span>
          </div>
          <div class="progress-bar" style="margin-bottom:4px">
            <div class="progress-fill" style="width:${progress}%"></div>
          </div>
          <div class="card-meta">
            <span>掌握率: ${progress}%</span>
            <span>${mastered}/${total} 已掌握</span>
            <span style="color:var(--primary);margin-left:auto">查看详情 →</span>
          </div>
        </div>
      `;
    }).join('');

    // =============== 学习趋势计算 ===============
    if (!this.state.trendDays) this.state.trendDays = 7;
    const days = this.state.trendDays;
    const trendData = [];
    const allNotes = data.notes || [];
    const allCards = data.cards || [];
    const allQuestions = data.questions || [];
    const courseMap = Object.fromEntries(courses.map(c => [c.id, c]));

    // 构建每天的数据
    for (let d = days - 1; d >= 0; d--) {
      const dt = new Date();
      dt.setHours(0, 0, 0, 0);
      dt.setDate(dt.getDate() - d);
      const dayStart = dt.getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const dayKey = dt.toDateString();
      const dayLabel = `${dt.getMonth() + 1}/${dt.getDate()}`;
      const isToday = d === 0;

      // 当天复习记录
      const dayReviews = reviewHistory.filter(r => r.createdAt >= dayStart && r.createdAt < dayEnd);
      const reviewCount = dayReviews.length;

      // 当天掌握提升 = 复习结果 >= 2 (记得/熟练) 的数量 - 结果 < 2 的数量
      // 简化：计算当天所有复习项中最终 mastery 比初始高的数量
      let masteryGain = 0, masteryLoss = 0;
      dayReviews.forEach(r => {
        if (r.result >= 2) masteryGain++;
        else masteryLoss++;
      });
      const masteryDelta = masteryGain - masteryLoss;

      // 待复习变化（模拟：用当天复习的条数作为减少量，结合新增内容量估算）
      // 简化：待复习减少 = 当天复习数，新增 = 当天所有创建条目
      const newItems = [
        ...allNotes.filter(n => n.createdAt >= dayStart && n.createdAt < dayEnd),
        ...allCards.filter(c => c.createdAt >= dayStart && c.createdAt < dayEnd),
        ...allQuestions.filter(q => q.createdAt >= dayStart && q.createdAt < dayEnd)
      ].length;
      const dueChange = newItems - reviewCount;

      trendData.push({
        dayKey, dayLabel, isToday, reviewCount, masteryGain, masteryLoss, masteryDelta, dueChange, newItems, reviews: dayReviews
      });
    }

    const maxReview = Math.max(1, ...trendData.map(t => t.reviewCount));
    const trendTab = days === 7 ? '最近7天' : '最近30天';

    // =============== 展开的天数 ===============
    if (!this.state.expandedTrendDays) this.state.expandedTrendDays = new Set();
    const expandedDays = this.state.expandedTrendDays;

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

      <h4 style="font-size:13px;margin:8px 0 10px;color:var(--text);display:flex;justify-content:space-between;align-items:center">
        <span>📈 学习趋势 - ${trendTab}</span>
        <span style="display:flex;gap:4px">
          <button class="filter-btn ${days===7?'active':''}" onclick="App.setTrendDays(7)">7天</button>
          <button class="filter-btn ${days===30?'active':''}" onclick="App.setTrendDays(30)">30天</button>
        </span>
      </h4>

      <div class="card" style="margin-bottom:14px;padding:10px">
        <div style="display:flex;gap:4px;align-items:flex-end;height:120px;margin-bottom:4px">
          ${trendData.map(t => {
            const hReview = Math.max(2, Math.round((t.reviewCount / maxReview) * 70));
            const hMastery = Math.max(1, Math.min(30, Math.abs(t.masteryDelta) * 6));
            const dueBarH = Math.max(1, Math.min(20, (t.dueChange > 0 ? t.dueChange : 0) * 4));
            const expanded = expandedDays.has(t.dayKey);
            return `
              <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer"
                   onclick="App.toggleTrendDay('${t.dayKey}')"
                   title="${t.dayLabel}: 复习${t.reviewCount}次 · 掌握${t.masteryDelta>=0?'+':''}${t.masteryDelta} · 待复习${t.dueChange>=0?'+':''}${t.dueChange}">
                <div style="font-size:8px;color:${t.masteryDelta>=0?'var(--success)':'var(--danger)'};font-weight:700;line-height:1">
                  ${t.masteryDelta>=0?'+':''}${t.masteryDelta}
                </div>
                <div style="width:100%;display:flex;justify-content:center;gap:1px;align-items:flex-end;height:76px">
                  <div style="width:${days===7?'45%':'48%'};max-width:14px;height:${hReview}px;
                              background:${t.isToday?'linear-gradient(180deg,var(--primary),var(--secondary))':'linear-gradient(180deg,#a3bffa,#667eea)'};
                              border-radius:${days===7?'3px':'1px'} ${days===7?'3px':'1px'} 0 0;
                              opacity:${expanded?1:0.85}" title="复习${t.reviewCount}次"></div>
                  <div style="width:${days===7?'25%':'26%'};max-width:8px;height:${hMastery}px;
                              background:${t.masteryDelta>=0?'var(--success)':'var(--danger)'};
                              border-radius:${days===7?'2px':'1px'} 0 0;
                              opacity:0.7" title="掌握${t.masteryDelta>=0?'+':''}${t.masteryDelta}"></div>
                  <div style="width:${days===7?'20%':'18%'};max-width:6px;height:${dueBarH}px;
                              background:var(--warning);
                              border-radius:${days===7?'2px':'1px'} 0 0;
                              opacity:0.6" title="待复习${t.dueChange>=0?'+':''}${t.dueChange}"></div>
                </div>
                <div style="font-size:${days===7?'9px':'7px'};color:${t.isToday?'var(--primary)':'var(--text-secondary)'};font-weight:${t.isToday?'700':'500'};white-space:nowrap">
                  ${t.dayLabel}
                </div>
                <div style="font-size:${days===7?'9px':'7px'};color:var(--text-secondary);font-weight:600">${t.reviewCount}</div>
              </div>
            `;
          }).join('')}
        </div>
        <div style="display:flex;gap:12px;font-size:9px;color:var(--text-secondary);padding:0 4px;flex-wrap:wrap;align-items:center">
          <span style="display:flex;align-items:center;gap:3px"><span style="width:8px;height:8px;background:var(--primary);border-radius:2px;display:inline-block"></span>复习量</span>
          <span style="display:flex;align-items:center;gap:3px"><span style="width:6px;height:8px;background:var(--success);border-radius:2px;display:inline-block"></span>掌握提升</span>
          <span style="display:flex;align-items:center;gap:3px"><span style="width:5px;height:8px;background:var(--danger);border-radius:2px;display:inline-block"></span>掌握下降</span>
          <span style="display:flex;align-items:center;gap:3px"><span style="width:5px;height:8px;background:var(--warning);border-radius:2px;display:inline-block"></span>待复习增加</span>
          <span style="margin-left:auto">${days}天总复习：<strong style="color:var(--primary)">${trendData.reduce((s,t)=>s+t.reviewCount,0)}</strong> · 净提升：<strong style="color:var(--success)">${trendData.reduce((s,t)=>s+t.masteryDelta,0)}</strong></span>
        </div>
      </div>

      ${trendData.filter(t => expandedDays.has(t.dayKey)).map(t => {
        const typeMap = { note: '📝笔记', card: '🃏卡片', question: '✅题目' };
        const resultMap = ['😵不熟悉', '🤔模糊', '😊记得', '💯熟练'];
        const getItemInfo = (r) => {
          if (r.itemType === 'note') return allNotes.find(n => n.id === r.itemId)?.content?.substring(0, 25) || '笔记';
          if (r.itemType === 'card') return allCards.find(c => c.id === r.itemId)?.question?.substring(0, 25) || '卡片';
          return allQuestions.find(q => q.id === r.itemId)?.question?.substring(0, 25) || '题目';
        };
        const getItemDest = (r) => {
          let item = allNotes.find(n => n.id === r.itemId);
          if (!item) item = allCards.find(c => c.id === r.itemId);
          if (!item) item = allQuestions.find(q => q.id === r.itemId);
          if (!item) return '';
          const masteryNow = this.state.settings.masteryLevels[item.mastery] || '';
          const nextDate = item.nextReviewAt ? new Date(item.nextReviewAt).toLocaleDateString() : '—';
          return `→ ${masteryNow} · 下次${nextDate}`;
        };
        return `
          <div class="card" style="margin-bottom:10px;padding:10px;border-left:3px solid var(--primary)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <div style="font-size:12px;font-weight:600">📅 ${t.dayLabel} 复习详情 (${t.reviews.length})</div>
              <div style="font-size:11px;color:var(--text-secondary)">
                <span style="color:var(--success)">↑${t.masteryGain}</span>
                <span style="color:var(--danger);margin-left:6px">↓${t.masteryLoss}</span>
                <span style="margin-left:6px">+${t.newItems} 新增</span>
              </div>
            </div>
            ${t.reviews.length === 0 ? `<div style="font-size:11px;color:var(--text-secondary);text-align:center;padding:10px">当天没有复习记录</div>` :
              `<div style="max-height:200px;overflow-y:auto">
                ${t.reviews.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map(r => {
                  const dest = getItemDest(r);
                  return `
                  <div style="padding:6px 8px;margin-bottom:4px;background:var(--bg-hover);border-radius:4px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:6px"
                       onclick="App.locateItem('${r.itemType}','${r.itemId}','${r.courseId}')">
                    <div style="flex:1;min-width:0">
                      <div style="font-size:10px;color:var(--text-secondary)">${typeMap[r.itemType]} · ${courseMap[r.courseId]?.name || '未知课程'} · ${new Date(r.createdAt).toLocaleTimeString().slice(0,5)}</div>
                      <div style="font-size:11px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(getItemInfo(r))}</div>
                    </div>
                    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex-shrink:0">
                      <span class="tag" style="font-size:9px">${resultMap[r.result] || ''}</span>
                      ${dest ? `<span style="font-size:8px;color:var(--text-secondary);white-space:nowrap">${dest}</span>` : ''}
                    </div>
                  </div>`;
                }).join('')}
              </div>`
            }
          </div>
        `;
      }).join('')}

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

  setTrendDays(days) {
    this.state.trendDays = days;
    this.renderProgressPanel();
  },

  toggleTrendDay(dayKey) {
    if (!this.state.expandedTrendDays) this.state.expandedTrendDays = new Set();
    if (this.state.expandedTrendDays.has(dayKey)) this.state.expandedTrendDays.delete(dayKey);
    else this.state.expandedTrendDays.add(dayKey);
    this.renderProgressPanel();
  },

  async locateItem(type, itemId, courseId) {
    if (courseId) {
      this.state.currentCourseId = courseId;
      await Storage.setCurrentCourseId(courseId);
      await this.renderCourseSelect();
    }
    this.state.highlightItemId = itemId;
    this.closeModal();
    const panelMap = { note: 'notes', card: 'cards', question: 'questions' };
    this.switchPanel(panelMap[type] || 'notes');
  },

  async showCourseDetail(courseId) {
    const data = await Storage.getAll();
    const course = (data.courses || []).find(c => c.id === courseId);
    if (!course) return;
    const now = Date.now();

    const cNotes = (data.notes || []).filter(n => n.courseId === courseId);
    const cCards = (data.cards || []).filter(c => c.courseId === courseId);
    const cQuestions = (data.questions || []).filter(q => q.courseId === courseId);
    const all = [...cNotes, ...cCards, ...cQuestions];

    const mastered = all.filter(x => (x.mastery || 0) >= 2).length;
    const progress = all.length > 0 ? Math.round((mastered / all.length) * 100) : 0;
    const dueAll = all.filter(i => !i.nextReviewAt || i.nextReviewAt <= now);
    const dueNotes = cNotes.filter(i => !i.nextReviewAt || i.nextReviewAt <= now);
    const dueCards = cCards.filter(i => !i.nextReviewAt || i.nextReviewAt <= now);
    const dueQuestions = cQuestions.filter(i => !i.nextReviewAt || i.nextReviewAt <= now);

    const masteryStats = [0, 0, 0, 0];
    all.forEach(item => masteryStats[item.mastery || 0]++);

    const recentReviews = (data.reviewHistory || [])
      .filter(r => r.courseId === courseId)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 10);

    const screenshotNotes = cNotes.filter(n => n.screenshot).slice(0, 8);

    const typeLabel = { note: '📝笔记', card: '🃏卡片', question: '✅题目' };
    const resultLabel = ['😵不熟悉', '🤔模糊', '😊记得', '💯熟练'];
    const getItemText = (r) => {
      if (r.itemType === 'note') return cNotes.find(n => n.id === r.itemId)?.content?.substring(0, 20) || '笔记';
      if (r.itemType === 'card') return cCards.find(c => c.id === r.itemId)?.question?.substring(0, 20) || '卡片';
      return cQuestions.find(q => q.id === r.itemId)?.question?.substring(0, 20) || '题目';
    };
    window.__cd_courseId = courseId;
    window.__cd_cNotes = cNotes;
    const jumpToCourseItem = (type, itemId) => {
      this.locateItem(type, itemId, courseId);
    };
    const jumpFromScreenshot = (noteId) => {
      const note = window.__cd_cNotes.find(n => n.id === noteId);
      if (note?.url && note?.timestamp !== undefined) {
        this.jumpToVideo(note.url, note.timestamp);
      }
      this.state.highlightItemId = noteId;
      this.state.currentCourseId = window.__cd_courseId;
      Storage.setCurrentCourseId(window.__cd_courseId);
      this.renderCourseSelect();
      this.closeModal();
      this.switchPanel('notes');
    };
    const viewScreenshot = (noteId, src, evt) => {
      evt.stopPropagation();
      this.viewImage(src);
    };
    window.jumpFromScreenshot = jumpFromScreenshot;
    window.jumpToCourseItem = jumpToCourseItem;
    window.viewScreenshot = viewScreenshot;

    const html = `
      <div style="position:relative;max-height:85vh;overflow-y:auto;padding-right:4px">
        <div class="modal-header" style="position:sticky;top:0;background:white;z-index:10;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:12px">
          <div>
            <div class="modal-title">📚 ${this.escapeHtml(course.name)}</div>
            ${course.description ? `<div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${this.escapeHtml(course.description)}</div>` : ''}
          </div>
          <button class="modal-close" onclick="App.closeModal()">×</button>
        </div>

        <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">
          <span class="mastery-badge mastery-2">掌握率 ${progress}%</span>
          <span class="tag">${all.length} 条目</span>
          <span style="color:var(--danger);font-size:12px">⏰ ${dueAll.length} 待复习</span>
        </div>

        <div style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap">
          ${this.state.settings.masteryLevels.map((l, i) => `
            <div style="flex:1;min-width:70px;text-align:center;padding:6px 4px;background:var(--bg-hover);border-radius:6px">
              <div class="mastery-badge mastery-${i}" style="margin-bottom:2px">${l}</div>
              <div style="font-weight:700;font-size:15px">${masteryStats[i]}</div>
            </div>
          `).join('')}
        </div>

        <h4 style="font-size:12px;margin:4px 0 8px">⏰ 待复习 (${dueAll.length})</h4>
        <div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap">
          <div style="flex:1;min-width:80px;text-align:center;padding:10px 4px;background:#fff5f5;border:1px solid #fed7d7;border-radius:8px;cursor:pointer"
               onclick="App.closeModal();App.state.currentCourseId='${courseId}';Storage.setCurrentCourseId('${courseId}');App.renderCourseSelect();App.switchPanel('review')">
            <div style="font-size:20px;font-weight:700;color:var(--danger)">${dueAll.length}</div>
            <div style="font-size:10px;color:var(--text-secondary)">全部待复习</div>
          </div>
          <div style="flex:1;min-width:80px;text-align:center;padding:10px 4px;background:#ebf8ff;border:1px solid #bee3f8;border-radius:8px">
            <div style="font-size:20px;font-weight:700;color:#2b6cb0">${dueNotes.length}</div>
            <div style="font-size:10px;color:var(--text-secondary)">📝笔记</div>
          </div>
          <div style="flex:1;min-width:80px;text-align:center;padding:10px 4px;background:#f0fff4;border:1px solid #c6f6d5;border-radius:8px">
            <div style="font-size:20px;font-weight:700;color:#276749">${dueCards.length}</div>
            <div style="font-size:10px;color:var(--text-secondary)">🃏卡片</div>
          </div>
          <div style="flex:1;min-width:80px;text-align:center;padding:10px 4px;background:#fefcbf;border:1px solid #f6e05e;border-radius:8px">
            <div style="font-size:20px;font-weight:700;color:#975a16">${dueQuestions.length}</div>
            <div style="font-size:10px;color:var(--text-secondary)">✅题目</div>
          </div>
        </div>

        ${screenshotNotes.length > 0 ? `
          <h4 style="font-size:12px;margin:4px 0 8px">🖼 摘录截图 (${screenshotNotes.length}) <span style="font-size:10px;color:var(--text-secondary);font-weight:400">点击跳转 · 双击看大图</span></h4>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:14px">
            ${screenshotNotes.map(n => `
              <div style="position:relative;cursor:pointer" onclick="jumpFromScreenshot('${n.id}')" ondblclick="viewScreenshot('${n.id}','${n.screenshot}',event)">
                <img src="${n.screenshot}" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;border:1px solid var(--border);display:block">
                <div style="position:absolute;bottom:2px;right:2px;background:rgba(0,0,0,0.5);color:white;font-size:8px;padding:1px 4px;border-radius:2px">🔍</div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <h4 style="font-size:12px;margin:4px 0 8px">📖 最近复习记录 (${recentReviews.length})</h4>
        <div style="max-height:180px;overflow-y:auto;margin-bottom:14px;border:1px solid var(--border);border-radius:6px">
          ${recentReviews.length === 0 ? `
            <div style="padding:16px;text-align:center;color:var(--text-secondary);font-size:12px">暂无复习记录</div>
          ` : recentReviews.map(r => `
            <div style="padding:8px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;cursor:pointer"
                 onclick="jumpToCourseItem('${r.itemType}','${r.itemId}')">
              <div style="flex:1;min-width:0">
                <div style="font-size:11px;color:var(--text-secondary)">${typeLabel[r.itemType]} · ${new Date(r.createdAt).toLocaleString()}</div>
                <div style="font-size:12px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(getItemText(r))}</div>
              </div>
              <span class="tag" style="flex-shrink:0">${resultLabel[r.result] || ''}</span>
            </div>
          `).join('')}
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border)">
          <button class="btn btn-primary btn-sm" style="flex:1;min-width:80px;justify-content:center"
                  onclick="App.closeModal();App.state.currentCourseId='${courseId}';Storage.setCurrentCourseId('${courseId}');App.renderCourseSelect();App.switchPanel('notes')">
            📝 看摘录
          </button>
          <button class="btn btn-success btn-sm" style="flex:1;min-width:80px;justify-content:center"
                  onclick="App.closeModal();App.state.currentCourseId='${courseId}';Storage.setCurrentCourseId('${courseId}');App.renderCourseSelect();App.switchPanel('review')">
            🔄 去复习
          </button>
          <button class="btn btn-secondary btn-sm" onclick="App.showCourseModal('${courseId}')">✎ 编辑课程</button>
        </div>
      </div>
    `;
    this.openModal(html);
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
  },

  clearHighlight() {
    const id = this.state.highlightItemId;
    if (!id) return;
    document.querySelectorAll(`#item-${id}`).forEach(el => {
      el.style.boxShadow = '';
      el.style.background = '';
      el.style.animation = '';
    });
    this.state.highlightItemId = null;
  },

  scrollToHighlighted() {
    if (!this.state.highlightItemId) return;
    const id = this.state.highlightItemId;
    let attempts = 0;
    const tryScroll = () => {
      attempts++;
      const el = document.getElementById(`item-${id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (attempts < 8) {
        setTimeout(tryScroll, 100);
      }
    };
    setTimeout(tryScroll, 80);
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
