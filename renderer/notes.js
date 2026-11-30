// 쪽지 — 만들기 · 화면에 그리기 · 수정 상태 · 선택 · 복사/고정/스타일/삭제
// (InfiniteCanvas 에 붙는 메서드 모음 — renderer/app.js 에서 합쳐짐)
import {
  ICON_DIR, NOTE_COLORS, LEGACY_NOTE_COLORS, RANDOM_COLORS, INK_COLORS,
  NOTE_FONTS, NOTE_TEXT_SIZES, NEW_NOTE_SIZES, NOTE_ALIGNS,
} from './constants.js';
import { t, formatClock } from './i18n.js';
import { customFoldImage, isHexColor, isDarkColor } from './color.js';
import { CODE_LANGUAGES } from './syntax.js';
import { buildTemplate, WEB_NOTE } from './templates.js';
import { cleanSpans } from './text-color.js';

// 쪽지 요소에 잠깐 붙었다 떨어지는 표시 — refreshNote 가 class 를 다시 쓸 때도 남김
//   fan-anim: 캘린더에서 펼치기 · 접기 움직임 (calendar.js) · search-hit: 찾기로 간 쪽지 반짝임 (search.js)
//   culled: 화면 밖에 빼 둠 (view.js cullItem) — 지워지면 자리를 받지 못한 채 왼쪽 위에 그려짐
const PASSING_CLASSES = ['fan-anim', 'search-hit', 'culled'];

export const noteMethods = {
  newId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  },

  // 새 쪽지 기본값 (색·크기는 설정 창에서 정한 값)
  newNote(extra = {}) {
    const s = this.settings;
    const size = NEW_NOTE_SIZES[s.noteSize] || NEW_NOTE_SIZES.small;
    let color = s.noteColor;
    let customColor = '';
    if (color === 'random') color = RANDOM_COLORS[Math.floor(Math.random() * RANDOM_COLORS.length)];
    if (color === 'custom') customColor = s.noteCustomColor;
    if (!NOTE_COLORS[color] && color !== 'custom') color = 'yellow';
    return Object.assign({
      id: this.newId('note'),
      x: 0,
      y: 0,
      width: size.width,
      height: size.height,
      color,                 // 색 이름 또는 'custom'
      customColor,           // 'custom' 일 때 쓰는 #rrggbb
      title: '',
      content: '',
      type: 'text',          // 'text' | 'checklist' | 'code' | 'markdown' | 'web'(웹 페이지 — note.url, web-note.js) | 'table'(표 — note.table, table-note.js)
      items: [],             // 할 일 목록 [{ id, text, done }]
      image: '',             // 쪽지에 넣은 사진 주소
      pinned: false,
      font: 'default',       // 스타일: 글꼴
      size: 'm',             // 스타일: 글자 크기 단계
      ink: 'default',        // 스타일: 글자 색
      codeLang: 'python',    // 코드 쪽지의 언어
      codeTheme: 'dark',     // 코드 칸 밝기
      updatedAt: Date.now(),
    }, extra);
  },

  // 메모 추가: 우클릭한 자리에 새 쪽지, 바로 제목 입력
  addNoteAt(at, extra = {}, { edit = true } = {}) {
    this.record();
    const note = this.newNote(Object.assign({ x: at.x, y: at.y }, extra));
    this.notes.push(note);
    this.createNoteElement(note);
    this.scheduleSave();
    if (edit) {
      this.startEditing(note);
      this.typingRecorded = true;   // 새 쪽지 + 바로 쓴 글은 되돌리기 한 단계로
    } else {
      this.selectItem(note.id);
    }
    return note;
  },

  // 웹 페이지 쪽지 — 만들고 바로 주소 칸 (web-note.js)
  addWebNoteAt(at) {
    return this.addNoteAt(at, WEB_NOTE(), { edit: true });
  },

  // 템플릿 추가 (코드 셀 · 마크다운 노트 · 회의록)
  addTemplateAt(at, kind) {
    return this.addNoteAt(at, buildTemplate(kind), { edit: true });
  },

  // 저장된 쪽지(예전 형식 포함)를 지금 형식으로 맞춤
  normalizeNote(n) {
    const note = { ...n };
    if (note.color === 'custom') {
      if (!isHexColor(note.customColor)) note.color = 'yellow';
    } else if (!NOTE_COLORS[note.color]) {
      note.color = LEGACY_NOTE_COLORS[String(note.color || '').toLowerCase()] || 'yellow';
    }
    if (!isHexColor(note.customColor)) note.customColor = '';
    if (note.color !== 'custom') note.customColor = '';
    if (typeof note.title !== 'string') note.title = '';
    if (typeof note.content !== 'string') note.content = '';
    if (typeof note.image !== 'string') note.image = '';
    // 사진 배치 — 왼쪽(기본) · 오른쪽 · 위 · 아래 · 배경 (note-body.js). 왼쪽은 적지 않음
    if (!['right', 'top', 'bottom', 'cover'].includes(note.imageLayout)) delete note.imageLayout;
    if (note.folded) note.folded = true;                              // 접은 쪽지 — 제목 줄만 (toggleNoteFold)
    else delete note.folded;
    if (!note.folded || !(note.foldHeight > 0)) delete note.foldHeight;   // 접기 전 높이 (timeline.js timelineNoteFull)
    if (note.hideTime) note.hideTime = true;                          // 왼쪽 아래 시각 숨김 (toggleNoteTime)
    else delete note.hideTime;
    if (note.type === 'image') note.type = 'text';                    // 예전 '이미지 메모' → 사진이 든 글 쪽지
    if (!['text', 'checklist', 'code', 'markdown', 'web', 'table'].includes(note.type)) note.type = 'text';
    if (note.type === 'table') note.table = this.normalizeTable(note.table);   // 표 (table-note.js)
    else delete note.table;
    if (note.type === 'web') {                                        // 웹 페이지 쪽지 — http · https 주소만
      if (typeof note.url !== 'string' || !/^https?:\/\//i.test(note.url)) note.url = '';
    } else {
      delete note.url;
    }
    // 마크다운 셀은 제목 칸이 없음 (styles.css) — 예전에 쓴 제목은 본문 맨 위 '# 제목' 으로 옮김
    if (note.type === 'markdown' && note.title.trim()) {
      const heading = `# ${note.title.trim()}`;
      if (note.content.split('\n')[0].trim() !== heading) note.content = `${heading}\n${note.content}`;
      note.title = '';
    }
    if (!Array.isArray(note.items)) note.items = [];
    note.items = note.items.map(it => {
      const item = { id: it.id || this.newId('item'), text: String(it.text || ''), done: !!it.done };
      const spans = cleanSpans(it.spans, item.text.length);              // 고른 글자 색 (text-color.js)
      if (spans.length) item.spans = spans;
      return item;
    });
    const spans = cleanSpans(note.spans, note.content.length);
    if (spans.length) note.spans = spans;
    else delete note.spans;
    const titleSpans = cleanSpans(note.titleSpans, note.title.length);   // 제목의 고른 글자 서식 (text-color.js)
    if (titleSpans.length) note.titleSpans = titleSpans;
    else delete note.titleSpans;
    note.pinned = !!note.pinned;
    if (!NOTE_FONTS.includes(note.font)) note.font = 'default';
    if (!NOTE_ALIGNS.includes(note.align) || note.align === 'left') delete note.align;   // 글 정렬 — 왼쪽은 적지 않음
    if (!NOTE_TEXT_SIZES.includes(note.size)) note.size = 'm';
    if (note.ink === 'custom' ? !isHexColor(note.inkCustom) : !INK_COLORS[note.ink]) note.ink = 'default';   // 글자 색 — 6색 · 직접 고른 색
    if (typeof note.pt !== 'number' || !Number.isFinite(note.pt) || note.pt < 6 || note.pt > 72) delete note.pt;   // 글자 크기 pt (없으면 size 단계)
    if (note.lang && !note.codeLang) note.codeLang = note.lang;      // 예전 이름
    delete note.lang;
    if (!CODE_LANGUAGES[note.codeLang]) note.codeLang = 'python';
    if (note.codeTheme !== 'light') note.codeTheme = 'dark';
    if (note.linkView !== 'embed' && note.linkView !== 'link') delete note.linkView;   // 글 속 주소 보기 — 없으면 설정 따라
    if (typeof note.updatedAt !== 'number') {
      const made = Number(String(note.id).split('-')[1]);             // id 안의 만든 시각
      note.updatedAt = Number.isFinite(made) && made > 0 ? made : Date.now();
    }
    if (typeof note.width !== 'number') note.width = 200;
    if (typeof note.height !== 'number') note.height = 150;
    // 판에 붙은 쪽지 (board-notes.js) — 캘린더 날짜 또는 연대표 칸 자리가 있어야 함
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(note.date || '');
    const hasSegment = typeof note.segmentId === 'string' && Number.isFinite(note.ratio);
    if (typeof note.boardId !== 'string' || (!hasDate && !hasSegment)) {
      this.detachNoteFields(note);
    } else {
      if (!hasDate) delete note.date;
      if (!hasSegment) { delete note.segmentId; delete note.ratio; }
      else note.ratio = Math.min(1, Math.max(0, note.ratio));
      if (typeof note.boardAt !== 'number') note.boardAt = 0;
      if (note.side !== 'up') delete note.side;                       // 연대표 막대 위에 얹은 쪽지 (없으면 아래에 건 쪽지)
      if (!(note.off > 0)) delete note.off;                           // 연대표 막대에서 띄운 높이 (timeline.js)
    }
    delete note.pinColor;                                             // 예전 동그란 핀 색 (더 이상 안 씀)
    return note;
  },

  createNoteElement(note) {
    const el = document.createElement('div');
    el.className = 'sticky-note';
    el.id = note.id;
    el.innerHTML = `
      <div class="note-header">
        <img class="note-state-icon" alt="" draggable="false">
        <img class="note-fold" src="${ICON_DIR}note-fold.svg" alt="" draggable="false">
      </div>
      <textarea class="note-title" rows="1" spellcheck="false"></textarea>
      <div class="note-fold-preview"></div>
      <div class="note-body"></div>
      <div class="note-time"></div>
      <div class="note-resize"></div>
    `;

    // 제목
    const title = el.querySelector('.note-title');
    title.value = note.title || '';
    title.addEventListener('input', () => {
      this.recordTyping();
      const before = note.title;
      note.title = title.value.replace(/\n/g, ' ');
      if (title.value !== note.title) title.value = note.title;
      this.shiftFieldSpans(title, before);          // 서식 칠한 글자 자리도 따라 옮김
      this.touch(note);
      this.fitNote(note, el);
    });
    title.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.shiftKey) { this.stopEditing(); return; }                 // Shift+Enter: 수정 끝내기
      const next = el.querySelector('.note-text, .check-text, .code-input, .md-input, .table-cell');
      if (next) { next.focus(); next.setSelectionRange(0, 0); }
    });

    // 제목도 고른 글자 서식 (굵게 · 색 …) — 서식 층과 함께 감쌈 (text-color.js)
    const titleNext = title.nextSibling;
    const titleWrap = this.inkField(note, title, {
      spans: () => note.titleSpans || [],
      set: (spans) => {
        if (spans.length) note.titleSpans = spans;
        else delete note.titleSpans;
      },
    });
    el.insertBefore(titleWrap, titleNext);

    // 누르면 선택 + 어디를 잡아도 옮기기
    //  - 체크박스·마크다운 할 일은 체크만 (쪽지 선택·옮기기 없음)
    //  - 아이콘·접힌 모서리·코드 칸 버튼은 제외 (누르는 기능)
    //  - 수정 중인 쪽지의 글자칸은 제외 (글자 고르기·커서)
    //  - 고정된 쪽지 · 잠근 판의 쪽지는 못 옮김 → 끌면 화면 이동 (boards.js startGrabPan)
    el.addEventListener('mousedown', (e) => {
      if (e.target.closest('.check-box, .md-check, .code-copy, .code-lang, .note-link-chip, .note-embed video, .note-embed-poster, .table-add, .note-fold')) return;   // 누르는 기능 · 영상 조작
      const editing = this.editingId === note.id;
      const onText = e.target.matches('input, textarea') || !!e.target.closest('.ink-field.rich-edit');   // 서식 층 위에서 고치는 글 (text-color.js)
      if (!editing && onText) e.preventDefault();                     // 보통 상태: 글자칸에 커서가 생기지 않게
      const canDrag = this.pressSelect(e, note.id);                 // Ctrl · Shift: 여러 개 고르기 — 고정한 쪽지도 (selection.js)

      if (e.button !== 0) return;
      if (e.target.closest('.note-state-icon, .note-resize')) return;
      if (editing && onText) return;
      e.preventDefault();
      if (this.noteLocked(note)) {                                     // 고정한 쪽지 · 잠근 판의 쪽지: 끌면 화면 이동
        this.startGrabPan(e);
        return;
      }
      if (!canDrag) return;
      this.syncNoteSlotPosition(note);                                // 캘린더 칸에 붙은 쪽지: 보이는 자리에서 끌기 시작
      this.startItemDrag(e, 'note', note);
    });

    // 접은 쪽지: 아무 데나 눌러도 펼침 (접기 화살표 말고도 — 끈 것 · Ctrl · Shift 로 고른 것은 빼고)
    el.addEventListener('click', (e) => {
      if (!note.folded || !this.isPlainClick(e) || e.target.closest('.note-fold')) return;
      this.markUnfolded(note.id);
      this.toggleNoteFold(note);
    });

    // 더블클릭 → 바로 수정 (누른 글자칸에 커서)
    //   머리 줄(맨 위 아이콘 · 접기 화살표가 있는 줄)을 두 번 누르면 접기 — 파일 묶음 머리처럼. 글 칸을 두 번 누르면 그대로 수정
    el.addEventListener('dblclick', (e) => {
      if (e.target.closest('.check-box, .md-check, .note-state-icon, .note-resize, .code-copy, .code-lang, .table-add, .note-fold')) return;
      if (this.editingId === note.id) return;
      e.preventDefault();
      if (e.target.closest('.note-header')) {
        if (!note.folded && !this.justUnfolded(note.id)) this.toggleNoteFold(note);   // 첫 번 누르기로 막 펼친 것은 다시 접지 않음
        return;
      }
      const td = e.target.closest('.note-table td');
      const cell = e.target.closest('.table-cell') || (td && td.querySelector('.table-cell'));   // 표: 누른 칸에 커서 (table-note.js)
      if (cell) {
        this.startEditing(note);
        this.focusField(cell);
        return;
      }
      const field = e.target.closest('.note-title, .note-text, .check-text') || null;
      this.startEditing(note, field ? field.className.split(' ')[0] : '');
    });

    // 캘린더 칸에 겹쳐 쌓인 맨 위 쪽지를 누르면 → 그 날짜 쪽지들이 둥글게 펼쳐짐 (calendar.js)
    el.addEventListener('click', (e) => {
      if (e.target.closest('.check-box, .md-check, .note-state-icon, .note-resize, .code-copy, .code-lang, .table-add')) return;
      if (this.editingId === note.id || !note.date || e.ctrlKey || e.shiftKey) return;   // Ctrl · Shift 는 여러 개 고르기
      const board = this.noteBoard(note);
      if (!board || board.kind !== 'calendar' || !el.classList.contains('stack-top') || el.classList.contains('fanned')) return;
      if (this.dateStack(board.id, note.date).length > 1) this.toggleCalendarFan(board, note.date);
    });

    // 우클릭 → 이 쪽지의 메뉴 (여럿 고른 것 가운데 하나면 여러 개 메뉴)
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ensureSelected(note.id);
      if (this.multiSelected(note.id)) this.openSelectionMenu(e.clientX, e.clientY);
      else this.openNoteMenu(note, e.clientX, e.clientY);
    });

    // 헤더 왼쪽 아이콘: 텍스트 ↔ 체크리스트 (수정 중에만)
    el.querySelector('.note-state-icon').addEventListener('click', () => {
      if (this.editingId === note.id) this.toggleNoteType(note);
    });

    // 헤더 오른쪽 접기(⌃ · ⌄): 제목 줄만 남기고 접기 · 펼치기
    el.querySelector('.note-fold').addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleNoteFold(note);
    });

    // 더보기(…) 단추는 없앰 — 쪽지 메뉴는 우클릭으로 (사용자 요청)

    // 오른쪽 아래 접힌 모서리를 잡고 크기 조절 (고정된 쪽지는 못 바꿈)
    el.querySelector('.note-resize').addEventListener('mousedown', (e) => {
      if (e.button !== 0 || note.pinned) return;
      e.preventDefault();
      e.stopPropagation();
      this.selectItem(note.id);
      this.startItemResize(e, 'note', note);
    });

    this.uiLayer.appendChild(el);
    this.renderNoteBody(note, el);
    this.refreshNote(note, el);
    this.updateNotePosition(el, note);
    this.fitNote(note, el);        // 크기는 내용에 맞춰 (설정: 글자가 넘칠 때)
  },

  // 헤더 왼쪽 아이콘: 고정됨 > 사진 > 종류
  noteIcon(note) {
    if (note.pinned) return 'note-pinned.svg';
    if (note.type === 'code') return 'note-code.svg';
    if (note.type === 'markdown') return 'note-markdown.svg';
    if (note.type === 'web') return 'note-link.svg';
    if (note.type === 'table') return 'note-table.svg';
    if (note.image) return 'note-image.svg';
    if (note.type === 'checklist') return 'note-checklist.svg';
    return 'note-text.svg';
  },

  // 색·스타일·상태·아이콘·시각을 지금 값에 맞춤 (크기·글꼴 값은 styles.css 의 class 가 가지고 있음)
  refreshNote(note, el = document.getElementById(note.id)) {
    if (!el) return;
    const selected = this.selection.has(note.id) && !note.pinned;    // 고정된 쪽지는 선택 표시를 하지 않음
    const editing = this.editingId === note.id;
    const custom = note.color === 'custom' && isHexColor(note.customColor);
    // 잠깐 붙는 표시(펼치기 · 접기 움직임, 찾기 반짝임)는 선택 · 수정 상태가 바뀌어도 끝까지 이어지게 남김
    const passing = PASSING_CLASSES.filter(c => el.classList.contains(c));
    el.className = ['sticky-note',
      custom ? 'note-custom' : `note-${note.color}`,
      `type-${note.type}`,
      `size-${note.size}`,
      `font-${note.font}`,
      `ink-${note.ink}`,
      this.noteAlignClass(note),
      note.pinned ? 'pinned' : '',
      note.pinned && this.multiSelected(note.id) ? 'picked' : '',   // 고정한 쪽지를 여럿 가운데 고름 — 파란 테두리만
      selected ? 'selected' : '',
      editing ? 'editing' : '',
      note.image ? 'has-photo' : '',
      note.folded ? 'folded' : '',
      note.hideTime ? 'hide-time' : '',             // 시각 숨김 (styles.css .note-time)
      note.folded && !note.title.trim() ? 'no-title' : '',
      custom && isDarkColor(note.customColor) ? 'note-dark' : '',
      ...passing,
    ].filter(Boolean).join(' ');
    this.applyBoardState(el, note);                   // 캘린더 칸에 붙은 쪽지: 칸 크기 · 겹침 · 숨김 (calendar.js)
    // 수정 중 ↔ 보기 가 바뀌면 서식 층을 다시 — 줄 정렬은 보기에서만 (text-color.js)
    const inkMode = editing ? 'edit' : 'view';
    if (el.inkMode !== inkMode) {
      el.inkMode = inkMode;
      el.querySelectorAll('textarea').forEach(f => { if (f.inkPaint) f.inkPaint(); });
    }

    // 직접 고른 색: 배경과 접힌 모서리를 그 자리에서 만들어 넣음
    if (custom) {
      el.style.setProperty('--note-bg', note.customColor);
      el.style.setProperty('--fold-img', customFoldImage(note.customColor));
    } else {
      el.style.removeProperty('--note-bg');
      el.style.removeProperty('--fold-img');
    }
    this.applyNoteTextVars(el, note);

    el.querySelectorAll('.note-title, .note-text, .check-text, .code-input, .md-input, .table-cell')
      .forEach(input => { input.readOnly = !editing; });
    const title = el.querySelector('.note-title');
    if (title) title.placeholder = t('note.title');
    const fold = el.querySelector('.note-fold');
    if (fold) fold.title = t(note.folded ? 'note.expand' : 'note.collapse');
    const preview = el.querySelector('.note-fold-preview');
    if (preview) preview.textContent = note.folded && !note.title.trim() ? this.noteFirstLine(note) : '';

    const canToggle = editing && (note.type === 'text' || note.type === 'checklist');
    const icon = this.noteIcon(note);
    const img = el.querySelector('.note-state-icon');
    if (img.getAttribute('src') !== ICON_DIR + icon) img.src = ICON_DIR + icon;
    img.classList.toggle('clickable', canToggle);
    img.title = canToggle ? t('note.toggleType') : '';

    el.querySelector('.note-time').textContent = formatClock(note.updatedAt);
  },

  // 내용이 바뀌었을 때: 고친 시각 갱신 + 저장
  touch(note) {
    note.updatedAt = Date.now();
    const el = document.getElementById(note.id);
    if (el) el.querySelector('.note-time').textContent = formatClock(note.updatedAt);
    this.scheduleSave();
  },

  toggleNoteType(note) {
    if (note.type !== 'text' && note.type !== 'checklist') return;    // 코드·마크다운 쪽지는 종류 전환 없음
    this.record();
    delete note.spans;                                                // 고른 글자 색은 종류를 바꾸면 없어짐 (글자 자리가 달라져서)
    if (note.type === 'checklist') {
      // 체크리스트 → 텍스트: 할 일을 한 줄씩
      note.content = note.items.map(it => it.text).filter(t2 => t2.trim() !== '').join('\n');
      note.items = [];
      note.type = 'text';
    } else {
      // 텍스트 → 체크리스트: 한 줄 = 할 일 하나 (앞의 -, • 는 떼어냄)
      note.items = (note.content || '').split('\n')
        .map(text => text.replace(/^\s*([-*•□☐]\s*)?/, '').trim())
        .filter(Boolean)
        .map(text => ({ id: this.newId('item'), text, done: false }));
      note.content = '';
      note.type = 'checklist';
    }
    this.renderNoteBody(note);
    this.refreshNote(note);
    this.touch(note);
  },

  // ---- 우클릭 메뉴 동작 ----
  editNote(note) {                        // 수정하기
    this.startEditing(note);
  },

  // 수정 상태: 글자칸을 입력 가능하게 하고 커서를 넣음
  startEditing(note, preferField = '') {
    if (this.editingId && this.editingId !== note.id) this.stopEditing();
    if (note.folded) {                                   // 접은 쪽지를 고치면 펼침
      delete note.folded;
      delete note.foldHeight;
      this.scheduleSave();
    }
    this.editingId = note.id;
    this.selectedId = note.id;
    this.typingRecorded = false;
    const el = document.getElementById(note.id);
    if (el && (note.type === 'code' || note.type === 'markdown')) this.renderNoteBody(note, el);
    this.updateSelection();
    if (!el) return;
    const target = (note.type === 'web' ? el.querySelector('.web-address') : null)   // 웹 페이지: 주소 칸
      || el.querySelector(preferField ? `.${preferField}` : 'nothing')
      || (note.type === 'table' ? el.querySelector('.table-cell') : null)   // 표: 첫 칸 (제목은 눌러서)
      || (!note.title ? el.querySelector('.note-title') : null)
      || el.querySelector('.code-input, .md-input')
      || (note.type === 'checklist' ? [...el.querySelectorAll('.check-text')].pop() : el.querySelector('.note-text'))
      || el.querySelector('.note-title');
    this.focusField(target);
    this.fitNote(note, el);
  },

  focusField(field) {
    if (!field) return;
    field.focus();
    if (field.setSelectionRange) field.setSelectionRange(field.value.length, field.value.length);
  },

  stopEditing() {
    this.hideTextColorBar();                          // 고른 글자 색 막대 (text-color.js)
    this.clearTableSel();                             // 표에서 고른 여러 칸 (table-note.js)
    const id = this.editingId;
    this.editingId = null;
    this.typingRecorded = false;
    const note = this.notes.find(n => n.id === id);
    if (note) {
      const el = document.getElementById(note.id);
      if (note.type === 'code' || note.type === 'markdown') this.renderNoteBody(note, el);
      else this.refreshNoteLinks(note, el);                         // 고친 글 속 주소로 링크 · 영상 다시 (note-links.js)
      this.refreshNote(note, el);
      this.fitNote(note, el);
    }
    const active = document.activeElement;
    if (active && active.blur && active !== document.body) active.blur();
  },

  duplicateNote(note) {                   // 복사하기: 살짝 옆에 같은 쪽지
    this.record();
    const copy = JSON.parse(JSON.stringify(note));
    copy.id = this.newId('note');
    delete copy.z;                                      // 순서: 맨 위 (layer-order.js)
    delete copy.pz;
    copy.x += 24;
    copy.y += 24;
    copy.pinned = false;
    copy.items = copy.items.map(it => ({ ...it, id: this.newId('item') }));
    copy.updatedAt = Date.now();
    if (copy.boardId) copy.boardAt = Date.now();        // 캘린더 칸: 같은 날짜 맨 위에
    this.notes.push(copy);
    this.createNoteElement(copy);
    this.selectItem(copy.id);
    if (copy.boardId) this.refreshAllBoards();
    this.scheduleSave();
  },

  togglePin(note) {                       // 고정하기 / 고정 해제하기
    this.record();
    note.pinned = !note.pinned;
    this.restackLock('note', note);       // 나중에 고정한 것이 고정한 것들 가운데 위 (layer-order.js)
    this.refreshNote(note);
    this.scheduleSave();
  },

  // 스타일 변경 — 색 / 글자 색 / 글꼴 / 크기
  setNoteColor(note, key, customHex = '') {
    this.record();
    note.color = key;
    note.customColor = key === 'custom' ? customHex : '';
    this.refreshNote(note);
    this.touch(note);
  },

  setNoteStyle(note, patch, { record = true } = {}) {
    if (record) this.record();
    Object.assign(note, patch);
    this.refreshNote(note);
    this.fitNote(note);
    this.touch(note);
  },

  // 여러 쪽지에 한꺼번에 (여러 개 메뉴 › 스타일 변경 — style-panel.js) — 되돌리기 한 번에 모두
  setNotesStyle(notes, patch, { record = true } = {}) {
    if (record) this.record();
    notes.forEach(note => this.setNoteStyle(note, patch, { record: false }));
  },

  resetNoteStyle(note) {                  // '기본 스타일로' — 글꼴·크기·글자 색 · 정렬만 되돌림 (쪽지 색은 그대로)
    this.setNoteStyle(note, { font: 'default', size: 'm', ink: 'default', pt: null, align: 'left' });
  },

  // 글 정렬 class (styles.css .align-*) — 왼쪽은 없음. 코드 · 웹 페이지 쪽지는 정렬하지 않음
  noteAlignClass(note) {
    if (note.type === 'code' || note.type === 'web') return '';
    return note.align && note.align !== 'left' && NOTE_ALIGNS.includes(note.align) ? `align-${note.align}` : '';
  },

  // 글자 크기 (pt) — 정한 값, 없으면 크기 단계(작게 · 보통 · 크게 · 아주 크게)의 본문 크기 (styles.css .size-*)
  notePt(note) {
    if (typeof note.pt === 'number') return note.pt;
    return ({ s: 12, m: 13, l: 15, xl: 17 }[note.size] || 13) * 0.75;
  },

  // 쪽지 글자 색 · 크기를 요소에 (쪽지 · 연대표에 걸린 쪽지 그림이 같이 씀)
  //   pt 를 정했으면 본문 = pt, 제목 = 본문 × 15/13 (보통 크기의 제목 · 본문 비율)
  applyNoteTextVars(el, note) {
    if (note.ink === 'custom' && isHexColor(note.inkCustom)) el.style.setProperty('--ink', note.inkCustom);
    else if (note.ink !== 'default' && INK_COLORS[note.ink]) el.style.setProperty('--ink', INK_COLORS[note.ink]);
    else el.style.removeProperty('--ink');
    if (typeof note.pt === 'number') {
      const px = note.pt * 4 / 3;
      el.style.setProperty('--body-size', `${px.toFixed(2)}px`);
      el.style.setProperty('--title-size', `${(px * 15 / 13).toFixed(2)}px`);
    } else {
      el.style.removeProperty('--body-size');
      el.style.removeProperty('--title-size');
    }
  },

  // ---- 쪽지 접기 — 제목 줄만 남김 (제목이 없으면 글 첫 줄을 보여 줌). 고치기 시작하면 펼침 ----
  // 쪽지 우클릭 › 시각 숨기기 · 보이기 — 자리는 그대로 두어 쪽지 크기는 안 바뀜
  toggleNoteTime(note) {
    this.record();
    if (note.hideTime) delete note.hideTime;
    else note.hideTime = true;
    this.refreshNote(note);
    this.scheduleSave();
  },

  toggleNoteFold(note) {
    this.record();
    if (this.editingId === note.id) this.stopEditing();
    if (note.folded) {
      delete note.folded;
      delete note.foldHeight;
    } else {
      note.foldHeight = Math.round(this.noteSize(note).height);   // 펼쳤을 때 높이 — 연대표가 이만큼 자리를 둠 (timeline.js timelineNoteFull)
      note.folded = true;
    }
    this.refreshNote(note);
    this.fitNote(note);
    this.touch(note);
    if (note.boardId) this.refreshAllBoards();
  },

  // 접었을 때 보일 글 첫 줄 (글 · 할 일 · 마크다운 · 표 · 웹 페이지)
  noteFirstLine(note) {
    let text = '';
    if (note.type === 'checklist') text = (note.items.find(it => it.text.trim()) || {}).text || '';
    else if (note.type === 'table' && note.table) text = note.table.rows.flat().find(v => v.trim()) || '';
    else if (note.type === 'web') text = note.url || '';
    else text = (note.content || '').split('\n').find(l => l.trim()) || '';
    if (note.type === 'markdown') text = text.replace(/^\s*(#{1,6}|[-*]\s\[[ xX]\]|[-*]|\d+[.)]|>)\s*/, '').replace(/[*_~=`]/g, '');
    return text.trim() || t('note.folded');
  },

  // 사진 배치 — 왼쪽 · 오른쪽 · 위 · 아래 · 배경 (우클릭 › 사진 배치 ›)
  setNoteImageLayout(note, layout) {
    if ((note.imageLayout || 'left') === layout) return;
    this.record();
    if (layout === 'left') delete note.imageLayout;
    else note.imageLayout = layout;
    this.renderNoteBody(note);
    this.fitNote(note);
    this.touch(note);
  },

  // 사진 넣기 / 빼기
  async pickNotePhoto(note) {
    if (!window.canvasAPI || !window.canvasAPI.pickImage) return;
    const image = await window.canvasAPI.pickImage(t('dialog.pickImage'));
    if (!image) return;
    this.setNotePhoto(note, image);
  },

  setNotePhoto(note, url) {
    this.record();
    note.image = url;
    if (note.width < 300) note.width = 300;
    if (note.height < 220) note.height = 220;
    this.renderNoteBody(note);
    this.refreshNote(note);
    this.touch(note);
    this.fitNote(note);
    this.restoreEditFocus(note);
  },

  removeNotePhoto(note) {
    this.record();
    note.image = '';
    this.renderNoteBody(note);
    this.refreshNote(note);
    this.touch(note);
    this.fitNote(note);
    this.restoreEditFocus(note);
  },

  // 본문을 다시 그린 뒤, 수정 중이던 쪽지에 커서를 되돌림
  restoreEditFocus(note) {
    if (this.editingId !== note.id) return;
    const el = document.getElementById(note.id);
    if (!el) return;
    this.focusField(el.querySelector('.note-text, .code-input, .md-input')
      || [...el.querySelectorAll('.check-text')].pop()
      || el.querySelector('.note-title'));
  },

  // ---- 선택 ----
  // 그것 하나만 고름 (여러 개 선택은 selection.js)
  selectItem(id) {
    if (this.selection.size === 1 && this.selection.has(id)) return;
    this.selectedId = id;
    this.updateSelection();
  },

  updateSelection() {
    this.notes.forEach(note => this.refreshNote(note));
    this.photos.forEach(photo => this.refreshPhoto(photo));
    document.querySelectorAll('.file-icon').forEach(el => {
      el.classList.toggle('selected', this.selection.has(el.id));
    });
    this.updateFileNameOpen();                      // 하나만 고른 파일은 긴 이름을 끝까지 (files.js)
    this.updateGroupSelection();                    // 파일 묶음 (groups.js)
    this.updateBoardSelection();                    // 캘린더 · 연대표 (boards.js)
    this.requestLinks();                            // 고르면 층이 바뀜 — 안쪽에 고정한 선의 층도 맞춤 (links.js linkHost)
  },

  deleteNote(id) {
    this.record();
    if (this.editingId === id) this.editingId = null;
    const board = this.noteBoard(this.notes.find(n => n.id === id) || {});
    this.notes = this.notes.filter(n => n.id !== id);
    const el = document.getElementById(id);
    if (el) el.remove();
    this.selection.delete(id);
    if (board) this.refreshBoardsAfterDelete(board);   // 캘린더 칸의 장수 · 겹침 · 연대표 층 (연대표는 떼어지는 모습이 끝난 뒤 — board-notes.js)
    this.scheduleSave();
  },

  // 되돌리기 뒤처럼 전부 다시 그려야 할 때
  renderAll() {
    this.uiLayer.innerHTML = '';
    this.calendarCache.clear();
    this.timelineLayouts.clear();
    this.cleanGroupMembership();                   // 파일 묶음: 없어진 파일 · 두 묶음에 겹친 파일 정리
    this.normalizeLayerOrder();                    // 순서 (layer-order.js) — 0, 1, 2 … 로 다시 매김
    this.boards.forEach(board => this.createBoardElement(board));   // 판은 맨 아래 (판끼리는 나중 판이 위)
    this.notes.forEach(note => this.createNoteElement(note));
    this.photos.forEach(photo => this.createPhotoElement(photo));
    this.files.forEach(file => this.createFileElement(file));
    this.updateSelection();
    this.requestLinks();                           // 연결선 층도 판 바로 뒤에 다시 (links.js)
    this.updateSpotBackgrounds();                  // 저장한 자리 바탕 사진도 다시 (background.js)
  },
};
