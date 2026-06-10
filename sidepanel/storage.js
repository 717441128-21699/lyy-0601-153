// storage.js - 数据存储层封装

const Storage = {
  uid() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
  },

  async getAll() {
    return new Promise(resolve => chrome.storage.local.get(null, resolve));
  },

  async get(key, defaultValue = null) {
    return new Promise(resolve => {
      chrome.storage.local.get([key], (result) => {
        resolve(result[key] !== undefined ? result[key] : defaultValue);
      });
    });
  },

  async set(key, value) {
    return new Promise(resolve => chrome.storage.local.set({ [key]: value }, resolve));
  },

  // Courses
  async getCourses() { return this.get('courses', []); },
  async saveCourse(course) {
    const courses = await this.getCourses();
    if (!course.id) {
      course.id = this.uid();
      course.createdAt = Date.now();
      courses.push(course);
    } else {
      const idx = courses.findIndex(c => c.id === course.id);
      if (idx >= 0) courses[idx] = { ...courses[idx], ...course };
    }
    await this.set('courses', courses);
    return course;
  },
  async deleteCourse(id) {
    const courses = (await this.getCourses()).filter(c => c.id !== id);
    await this.set('courses', courses);
    const notes = (await this.getNotes()).filter(n => n.courseId !== id);
    const cards = (await this.getCards()).filter(c => c.courseId !== id);
    const questions = (await this.getQuestions()).filter(q => q.courseId !== id);
    const reviewHistory = (await this.getReviewHistory()).filter(r => r.courseId !== id);
    await this.set('notes', notes);
    await this.set('cards', cards);
    await this.set('questions', questions);
    await this.set('reviewHistory', reviewHistory);
  },

  // Notes (摘录)
  async getNotes() { return this.get('notes', []); },
  async getNotesByCourse(courseId) {
    return (await this.getNotes()).filter(n => n.courseId === courseId);
  },
  async saveNote(note) {
    const notes = await this.getNotes();
    if (!note.id) {
      note.id = this.uid();
      note.createdAt = Date.now();
      note.mastery = note.mastery || 0;
      note.reviewCount = note.reviewCount || 0;
      note.nextReviewAt = note.nextReviewAt || null;
      notes.push(note);
    } else {
      const idx = notes.findIndex(n => n.id === note.id);
      if (idx >= 0) notes[idx] = { ...notes[idx], ...note };
    }
    await this.set('notes', notes);
    return note;
  },
  async deleteNote(id) {
    const notes = (await this.getNotes()).filter(n => n.id !== id);
    await this.set('notes', notes);
  },

  // Cards (问答卡片)
  async getCards() { return this.get('cards', []); },
  async getCardsByCourse(courseId) {
    return (await this.getCards()).filter(c => c.courseId === courseId);
  },
  async saveCard(card) {
    const cards = await this.getCards();
    if (!card.id) {
      card.id = this.uid();
      card.createdAt = Date.now();
      card.mastery = card.mastery || 0;
      card.reviewCount = card.reviewCount || 0;
      card.nextReviewAt = card.nextReviewAt || null;
      cards.push(card);
    } else {
      const idx = cards.findIndex(c => c.id === card.id);
      if (idx >= 0) cards[idx] = { ...cards[idx], ...card };
    }
    await this.set('cards', cards);
    return card;
  },
  async deleteCard(id) {
    const cards = (await this.getCards()).filter(c => c.id !== id);
    await this.set('cards', cards);
  },

  // Questions (选择题)
  async getQuestions() { return this.get('questions', []); },
  async getQuestionsByCourse(courseId) {
    return (await this.getQuestions()).filter(q => q.courseId === courseId);
  },
  async saveQuestion(question) {
    const questions = await this.getQuestions();
    if (!question.id) {
      question.id = this.uid();
      question.createdAt = Date.now();
      question.mastery = question.mastery || 0;
      question.reviewCount = question.reviewCount || 0;
      question.nextReviewAt = question.nextReviewAt || null;
      questions.push(question);
    } else {
      const idx = questions.findIndex(q => q.id === question.id);
      if (idx >= 0) questions[idx] = { ...questions[idx], ...question };
    }
    await this.set('questions', questions);
    return question;
  },
  async deleteQuestion(id) {
    const questions = (await this.getQuestions()).filter(q => q.id !== id);
    await this.set('questions', questions);
  },

  // Settings
  async getSettings() {
    return this.get('settings', {
      dailyGoal: 10,
      reminderEnabled: false,
      reminderTime: '20:00',
      intervalDays: [1, 3, 7, 14, 30],
      masteryLevels: ['未学习', '学习中', '已掌握', '已精通']
    });
  },
  async saveSettings(settings) {
    return this.set('settings', settings);
  },

  // Current course
  async getCurrentCourseId() { return this.get('currentCourseId', null); },
  async setCurrentCourseId(id) { return this.set('currentCourseId', id); },

  // Review
  async getReviewHistory() { return this.get('reviewHistory', []); },
  async addReviewRecord(record) {
    const history = await this.getReviewHistory();
    history.push({ id: this.uid(), ...record, createdAt: Date.now() });
    await this.set('reviewHistory', history);
  },

  calculateNextReview(mastery, settings) {
    const intervals = settings?.intervalDays || [1, 3, 7, 14, 30];
    const idx = Math.min(mastery, intervals.length - 1);
    const days = intervals[idx];
    return Date.now() + days * 24 * 60 * 60 * 1000;
  },

  formatTime(seconds) {
    if (!seconds && seconds !== 0) return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${m}:${String(s).padStart(2, '0')}`;
  },

  parseTime(str) {
    if (!str) return 0;
    const parts = str.split(':').map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return Number(str) || 0;
  },

  search(keyword) {
    return Promise.all([this.getNotes(), this.getCards(), this.getQuestions(), this.getCourses()])
      .then(([notes, cards, questions, courses]) => {
        const kw = keyword.toLowerCase();
        const courseMap = Object.fromEntries(courses.map(c => [c.id, c]));
        const results = [];
        notes.filter(n => (n.content || '').toLowerCase().includes(kw) || (n.tags || []).some(t => t.toLowerCase().includes(kw)))
          .forEach(n => results.push({ type: 'note', data: n, course: courseMap[n.courseId] }));
        cards.filter(c => (c.question || '').toLowerCase().includes(kw) || (c.answer || '').toLowerCase().includes(kw))
          .forEach(c => results.push({ type: 'card', data: c, course: courseMap[c.courseId] }));
        questions.filter(q => (q.question || '').toLowerCase().includes(kw))
          .forEach(q => results.push({ type: 'question', data: q, course: courseMap[q.courseId] }));
        courses.filter(c => (c.name || '').toLowerCase().includes(kw))
          .forEach(c => results.push({ type: 'course', data: c, course: c }));
        return results;
      });
  }
};
