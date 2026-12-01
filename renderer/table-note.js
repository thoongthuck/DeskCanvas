// 표 쪽지 — 쪽지 추가 › 표. 칸마다 글을 쓰고, 행 · 열을 넣고 뺌 (styles/table-note.css)
//   note.table = { rows: [['제목', …], ['', …], …], widths?, heights? } — 첫 행은 머리 행 (옅은 바탕). 모든 행의 칸 수는 같음
//     widths: 열 너비 비율 (합 1 — 없으면 똑같이), heights: 행 높이 (월드 px, 0 = 글에 맞게 — 없으면 모두 글에 맞게)
//     spans: 칸마다 고른 글자 서식 [행][열] (text-color.js — 없으면 서식 없음), fills: 칸 색 [행][열] ('#RRGGBB' | null)
//     merges: 합친 칸 [{ r, c, rs, cs }] (아래 '칸 합치기')
//   안쪽 선을 끌면 칸 크기: 세로 선은 양옆 열이 너비를 주고받고, 가로 선은 그 위 행 높이 (쪽지도 같이) — startTableBorderDrag
//   수정 중: Tab / Shift+Tab 옆 칸 (마지막 칸에서 Tab 은 새 행) · Enter 아래 칸 (마지막 행이면 새 행)
//            ↑ ↓ 위 · 아래 칸 (칸 안 첫 줄 · 마지막 줄에서) · Alt+Enter 칸 안에서 줄 바꾸기 · Shift+Enter 수정 끝내기
//            오른쪽 · 아래 가장자리의 + — 누르면 열 · 행 하나, 누른 채 끌면 끄는 만큼 늘고 되돌아오면 줄어듦 (startTableAddDrag)
//   우클릭 › 표 › 위 · 아래에 행 추가 · 왼쪽 · 오른쪽에 열 추가 · 행 · 열 삭제 (누른 칸 기준)
//   표는 쪽지를 가득 채움 — 쪽지를 크게 하면 칸이 넓어지고, 작게 하면 칸이 좁아짐 (한 열 최소 24px · 그보다 작게는 못 줄임 — fit.js)
//   행 · 열을 넣고 빼면 칸 크기는 그대로 두고 쪽지가 한 행 · 한 열만큼 커지고 작아짐
//   (새 표 · 표에 딱 맞은 쪽지는 표 높이를 따라 저절로 — 정한 높이를 가장 작게 두어서)
// (InfiniteCanvas 에 붙는 메서드 모음 — renderer/app.js 에서 합쳐짐)
import { t } from './i18n.js';
import { TABLE_NOTE_MIN_WIDTH, TABLE_NOTE_MIN_HEIGHT, TABLE_MIN_COL } from './constants.js';
import { cleanSpans } from './text-color.js';

const MAX_ROWS = 60;
const HEX = /^#[0-9A-F]{6}$/i;
// 칸 색 — 쪽지 위에서 글이 잘 보이는 옅은 색 (노랑 · 초록 · 파랑 · 분홍 · 보라 · 회색)
export const CELL_FILLS = ['#FEF3C7', '#DCFCE7', '#DBEAFE', '#FCE7F3', '#EDE9FE', '#E5E7EB'];
const MAX_COLS = 20;
const MAX_WIDTH = 2400;          // 열을 넣어 넓어질 수 있는 한계 (fit.js 와 같게)
const MAX_HEIGHT = 4000;         // 행을 넣어 높아질 수 있는 한계
// 수정 중에만 보이는 + 단추 자리 (단추 16 + 사이 4, table-note.css) — 그동안 쪽지를 이만큼 오른쪽 · 아래로 늘림
//   표 크기는 수정 중 · 보기에서 같고, + 가 사라지면 쪽지가 줄어듦 (fit.js · drag.js)
const EDIT_PAD = 20;

// 붙여 넣은 글 → 칸 (탭 · 줄로 나눔, 따옴표로 감싼 칸 안의 탭 · 줄 · "" 도 — 엑셀에서 복사한 것)
function parseTsv(text) {
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

// 웹 · 워드 · 한글에서 복사한 표 (HTML) → 칸. 합친 칸은 왼쪽 위 칸에 글, 나머지는 빈 칸. 표가 없으면 null
function parseHtmlTable(html) {
  if (!html || !/<table[\s>]/i.test(html)) return null;
  let doc;
  try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (_) { return null; }
  const table = doc.querySelector('table');
  if (!table) return null;
  const grid = [];
  [...table.rows].slice(0, MAX_ROWS).forEach((tr, r) => {
    grid[r] = grid[r] || [];
    let c = 0;
    [...tr.cells].forEach(td => {
      while (grid[r][c] !== undefined) c++;                       // 위 행의 합친 칸이 차지한 자리는 건너뜀
      const text = (td.innerText || td.textContent || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').trim();
      const rs = Math.max(1, Math.min(MAX_ROWS, td.rowSpan || 1));
      const cs = Math.max(1, Math.min(MAX_COLS, td.colSpan || 1));
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) {
        grid[r + i] = grid[r + i] || [];
        grid[r + i][c + j] = i === 0 && j === 0 ? text : '';
      }
      c += cs;
    });
  });
  const rows = grid.filter(Boolean).map(row => Array.from(row, v => v ?? ''));
  return rows.some(row => row.length) ? rows : null;
}

// 붙여넣는 것 → 칸. 탭이 든 글(엑셀 · 한셀 · 구글 시트)은 탭 · 줄로 나누고, 아니면 HTML 표(웹 · 워드 · 한글),
//   둘 다 아니면 한 칸 (줄이 여럿인 그냥 글은 한 칸 안에 — 행으로 나누지 않음)
function clipboardGrid(data) {
  if (!data) return null;
  const text = data.getData('text/plain');
  if (text && /\t/.test(text)) return parseTsv(text);
  const html = parseHtmlTable(data.getData('text/html'));
  if (html) return html;
  return text ? [[text.replace(/\r\n?/g, '\n')]] : null;
}

// 새 표 — 머리 행 + 두 행, 세 열
export function newTable(rows = 3, cols = 3) {
  return { rows: Array.from({ length: rows }, () => Array(cols).fill('')) };
}

export const tableNoteMethods = {
  // 저장된 표를 지금 형식으로 — 글자만, 칸 수를 맞추고 너무 크면 자름
  normalizeTable(table) {
    let rows = table && Array.isArray(table.rows) ? table.rows : [];
    rows = rows.slice(0, MAX_ROWS).map(r => (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map(c => String(c ?? '')));
    const cols = Math.max(1, ...rows.map(r => r.length));
    if (!rows.length) return newTable();
    const out = { rows: rows.map(r => r.concat(Array(cols - r.length).fill(''))) };
    // 칸 크기 — 수가 맞고 값이 올바를 때만 (아니면 버리고 똑같이 · 글에 맞게)
    const w = table.widths;
    if (Array.isArray(w) && w.length === cols && w.every(v => Number.isFinite(v) && v > 0)) {
      const sum = w.reduce((a, b) => a + b, 0);
      out.widths = w.map(v => +(v / sum).toFixed(4));
    }
    const h = table.heights;
    if (Array.isArray(h) && h.length === out.rows.length && h.every(v => Number.isFinite(v) && v >= 0 && v < 4000)) {
      if (h.some(v => v > 0)) out.heights = h.map(v => +v.toFixed(1));
    }
    const sp = table.spans;
    if (Array.isArray(sp) && sp.length === out.rows.length && sp.every(r => Array.isArray(r) && r.length === cols)) {
      const clean = out.rows.map((row, r) => row.map((text, c) => {
        const list = cleanSpans(sp[r][c], text.length);
        return list.length ? list : null;
      }));
      if (clean.some(r => r.some(Boolean))) out.spans = clean;
    }
    const fl = table.fills;
    if (Array.isArray(fl) && fl.length === out.rows.length && fl.every(r => Array.isArray(r) && r.length === cols)) {
      const clean = fl.map(r => r.map(v => (HEX.test(String(v || '')) ? String(v).toUpperCase() : null)));
      if (clean.some(r => r.some(Boolean))) out.fills = clean;
    }
    // 합친 칸 — 표 안 · 두 칸 이상 · 서로 겹치지 않는 것만
    if (Array.isArray(table.merges)) {
      const taken = new Set();
      const list = [];
      table.merges.forEach(m => {
        if (!m || ![m.r, m.c, m.rs, m.cs].every(Number.isInteger)) return;
        if (m.r < 0 || m.c < 0 || m.rs < 1 || m.cs < 1 || m.rs * m.cs < 2 || m.r + m.rs > out.rows.length || m.c + m.cs > cols) return;
        const keys = [];
        for (let r = m.r; r < m.r + m.rs; r++) for (let c = m.c; c < m.c + m.cs; c++) keys.push(r * cols + c);
        if (keys.some(k => taken.has(k))) return;
        keys.forEach(k => taken.add(k));
        list.push({ r: m.r, c: m.c, rs: m.rs, cs: m.cs });
      });
      if (list.length) out.merges = list;
    }
    return out;
  },

  // 표를 글자로 — 칸은 탭, 행은 줄 (엑셀 · 한글에 붙여넣으면 표가 됨 · 찾기)
  tableText(note) {
    const rows = note.table && note.table.rows ? note.table.rows : [];
    return rows.map(r => r.map(c => String(c).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
  },

  addTableNoteAt(at) {
    // 높이는 가장 작게 — 표 높이에 딱 맞게 늘어난 채로 시작 (fit.js)
    return this.addNoteAt(at, { type: 'table', width: 340, height: TABLE_NOTE_MIN_HEIGHT, table: newTable() }, { edit: true });
  },

  // ---- 그리기 ----
  createTableBody(note) {
    const wrap = document.createElement('div');
    wrap.className = 'note-table-wrap';
    wrap.tabIndex = -1;                                // 여러 칸을 고른 동안 키보드를 받음
    wrap.addEventListener('keydown', (e) => this.handleTableSelKey(e, note));
    wrap.addEventListener('paste', (e) => {
      if (!this.tableSelFor(note)) return;
      e.preventDefault();
      e.stopPropagation();                             // 캔버스 붙여넣기(쪽지 · 사진)로 가지 않게
      this.pasteTableGrid(note, clipboardGrid(e.clipboardData));
    });
    const table = document.createElement('table');
    table.className = 'note-table';
    const rows = note.table.rows;
    table.style.setProperty('--cols', rows[0].length);    // 열이 많으면 쪽지보다 넓어짐 (table-note.css)
    // 안쪽 선 끌기 — 칸 글자칸이나 쪽지보다 먼저 받음 (선 가까이에서만)
    table.addEventListener('mousedown', (e) => {
      const hit = e.button === 0 && !note.pinned ? this.tableBorderAt(table, e, note) : null;
      if (hit) this.startTableBorderDrag(e, note, hit, table);
    }, true);
    table.addEventListener('mousemove', (e) => {
      if (document.body.classList.contains('table-drag-row') || document.body.classList.contains('table-drag-col')) return;
      const hit = !note.pinned ? this.tableBorderAt(table, e, note) : null;
      table.style.cursor = hit ? (hit.axis === 'col' ? 'col-resize' : 'row-resize') : '';
    });
    table.addEventListener('mouseleave', () => { table.style.cursor = ''; });
    rows.forEach((row, r) => {
      const tr = table.insertRow();
      row.forEach((text, c) => {
        const m = this.mergeAt(note, r, c);
        if (m && (m.r !== r || m.c !== c)) return;              // 합친 칸에 덮인 칸은 그리지 않음
        const td = tr.insertCell();
        td.dataset.r = r;
        td.dataset.c = c;
        if (m) {
          td.rowSpan = m.rs;
          td.colSpan = m.cs;
        }
        td.appendChild(this.createTableCell(note, r, c));
        // 늘어난 칸의 빈 곳을 눌러도 그 칸 글자칸으로 (수정 중)
        td.addEventListener('mousedown', (e) => {
          if (e.target !== td || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || this.editingId !== note.id) return;
          e.preventDefault();
          this.focusTableCell(note, r, c);
        });
      });
    });
    this.markTableEdges(table, note);
    this.applyTableSizes(table, note);
    this.applyTableFills(table, note);
    // 여러 칸 고르기 — 다시 그려도 고른 칸 그대로 (표 크기 안으로)
    const sel = this.tableSelFor(note);
    if (sel) this.setTableSel(note, sel.r0, sel.c0, sel.r1, sel.c1, sel.extra);
    this.paintTableSel(note, table);
    table.addEventListener('mousedown', (e) => this.startTableCellSelect(e, note, table));
    // 고른 칸 위 우클릭 → 서식 막대 (고른 칸 밖이면 고르기를 풀고 보통대로)
    table.addEventListener('contextmenu', (e) => {
      const now = this.tableSelFor(note);
      const td = now && e.target.closest('td');
      if (!td) return;
      const p = this.tableCellOf(td);
      if (!this.tableSelHas(now, p.r, p.c)) {
        this.clearTableSel();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this.closeMenus();
      this.showTableRangeBar(note, { x: e.clientX, y: e.clientY });
    }, true);
    const addCol = document.createElement('button');
    addCol.type = 'button';
    addCol.className = 'table-add table-add-col';
    addCol.title = t('table.addCol');
    addCol.textContent = '+';
    addCol.addEventListener('mousedown', (e) => this.startTableAddDrag(e, note, 'col'));
    const addRow = document.createElement('button');
    addRow.type = 'button';
    addRow.className = 'table-add table-add-row';
    addRow.title = t('table.addRow');
    addRow.textContent = '+';
    addRow.addEventListener('mousedown', (e) => this.startTableAddDrag(e, note, 'row'));
    wrap.append(table, addCol, addRow);
    return wrap;
  },

  createTableCell(note, r, c) {
    const t = note.table;
    const ta = document.createElement('textarea');
    ta.className = 'table-cell';
    ta.rows = 1;
    ta.spellcheck = false;
    ta.value = note.table.rows[r][c];
    ta.readOnly = this.editingId !== note.id;
    ta.dataset.r = r;
    ta.dataset.c = c;
    ta.addEventListener('input', () => {
      this.recordTyping();
      const before = note.table.rows[r][c];
      note.table.rows[r][c] = ta.value;
      this.shiftFieldSpans(ta, before);              // 서식 칠한 글자 자리도 따라 옮김
      this.touch(note);
      this.fitNote(note);
    });
    ta.addEventListener('keydown', (e) => this.handleTableKey(e, note, r, c));
    // 엑셀 · 표에서 복사한 여러 칸 — 이 칸부터 칸에 맞춰 (한 칸짜리 글은 글자칸에 그대로)
    ta.addEventListener('paste', (e) => {
      if (ta.readOnly) return;
      const grid = clipboardGrid(e.clipboardData);
      if (!grid) return;
      if (grid.length === 1 && grid[0].length <= 1) {               // 한 칸 — 글자칸에 그대로 (엑셀 한 칸 복사의 끝 줄바꿈은 뺌)
        const plain = e.clipboardData.getData('text/plain');
        const one = grid[0][0] ?? '';
        if (one === plain.replace(/\r\n?/g, '\n')) return;
        e.preventDefault();
        if (!document.execCommand('insertText', false, one)) {
          ta.setRangeText(one, ta.selectionStart, ta.selectionEnd, 'end');
          ta.dispatchEvent(new Event('input'));
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();                             // 캔버스 붙여넣기(쪽지 · 사진)로 가지 않게
      this.setTableSel(note, r, c, r, c);
      this.pasteTableGrid(note, grid);
    });
    // 우클릭 › 표 › 가 이 칸을 기준으로 (쪽지 우클릭 메뉴가 바로 뒤에 열림 — notes.js)
    ta.addEventListener('contextmenu', () => { this.tableMenuCell = { id: note.id, r, c, at: Date.now() }; });
    ta.addEventListener('focus', () => { this.tableMenuCell = { id: note.id, r, c, at: Date.now() }; });
    // 고른 글자 서식 (굵게 · 색 …) — 서식 층과 함께 (text-color.js)
    return this.inkField(note, ta, {
      spans: () => (t.spans && t.spans[r] && t.spans[r][c]) || [],
      set: (list) => {
        if (!t.spans) t.spans = t.rows.map(row => row.map(() => null));
        t.spans[r][c] = list.length ? list : null;
        if (!t.spans.some(row => row.some(Boolean))) delete t.spans;
      },
    });
  },

  // 수정 중인 표에서 (r, c) 칸으로 — 없으면 가장 가까운 칸
  focusTableCell(note, r, c, caret = 'end') {
    const el = document.getElementById(note.id);
    if (!el) return;
    const rows = note.table.rows;
    r = Math.max(0, Math.min(rows.length - 1, r));
    c = Math.max(0, Math.min(rows[0].length - 1, c));
    const m = this.mergeAt(note, r, c);                       // 합친 칸 안이면 그 왼쪽 위 칸
    if (m) {
      r = m.r;
      c = m.c;
    }
    const cell = el.querySelector(`.table-cell[data-r="${r}"][data-c="${c}"]`);
    if (!cell) return;
    cell.focus();
    const at = caret === 'start' ? 0 : cell.value.length;
    cell.setSelectionRange(at, at);
  },

  handleTableKey(e, note, r, c) {
    const ta = e.target;
    if (ta.readOnly || e.isComposing || e.keyCode === 229) return;   // 한글 조합 중에는 무시
    const rows = note.table.rows;
    const merged = this.mergeAt(note, r, c);                  // 합친 칸이면 그만큼 건너뜀
    const rs = merged ? merged.rs : 1, cs = merged ? merged.cs : 1;
    const lastRow = r + rs - 1 === rows.length - 1, lastCol = c + cs - 1 === rows[0].length - 1;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        if (c > 0) this.focusTableCell(note, r, c - 1);
        else if (r > 0) this.focusTableCell(note, r - 1, rows[0].length - 1);
      } else if (!lastCol) {
        this.focusTableCell(note, r, c + cs);
      } else if (!lastRow) {
        this.focusTableCell(note, r + rs, 0);
      } else {
        this.insertTableRow(note, rows.length, 0);             // 마지막 칸에서 Tab: 새 행
      }
    } else if (e.key === 'Enter' && e.altKey) {                   // 칸 안에서 줄 바꾸기
      e.preventDefault();
      if (!document.execCommand('insertText', false, '\n')) {
        ta.setRangeText('\n', ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    } else if (e.key === 'Enter' && e.shiftKey) {                 // 수정 끝내기
      e.preventDefault();
      this.stopEditing();
    } else if (e.key === 'Enter' && !e.ctrlKey) {
      e.preventDefault();
      if (!lastRow) this.focusTableCell(note, r + rs, c);
      else this.insertTableRow(note, rows.length, c);            // 마지막 행에서 Enter: 새 행
    } else if (e.key === 'ArrowUp' && r > 0 && !ta.value.slice(0, ta.selectionStart).includes('\n')) {
      e.preventDefault();
      this.focusTableCell(note, r - 1, c);
    } else if (e.key === 'ArrowDown' && !lastRow && !ta.value.slice(ta.selectionEnd).includes('\n')) {
      e.preventDefault();
      this.focusTableCell(note, r + rs, c);
    } else if (e.key === 'ArrowLeft' && !e.shiftKey && !e.ctrlKey && !e.altKey
      && ta.selectionStart === 0 && ta.selectionEnd === 0 && (c > 0 || r > 0)) {
      e.preventDefault();                                         // 칸 맨 앞에서 ← : 왼쪽 칸 끝 (첫 열이면 위 행 마지막 칸)
      if (c > 0) this.focusTableCell(note, r, c - 1);
      else this.focusTableCell(note, r - 1, rows[0].length - 1);
    } else if (e.key === 'ArrowRight' && !e.shiftKey && !e.ctrlKey && !e.altKey
      && ta.selectionStart === ta.value.length && ta.selectionEnd === ta.value.length && (!lastCol || !lastRow)) {
      e.preventDefault();                                         // 칸 맨 끝에서 → : 오른쪽 칸 앞 (마지막 열이면 아래 행 첫 칸)
      if (!lastCol) this.focusTableCell(note, r, c + cs, 'start');
      else this.focusTableCell(note, r + rs, 0, 'start');
    }
  },

  // ---- 행 · 열 넣고 빼기 (되돌리기 한 단계씩) ----
  //   focusCol: 넣은 행에서 커서를 둘 열 (수정 중일 때)
  insertTableRow(note, at, focusCol = 0) {
    const rows = note.table.rows;
    if (rows.length >= MAX_ROWS) return;
    const grow = this.tableStretched(note) ? this.tableRowHeight(note) : 0;   // 늘려 둔 표: 한 행만큼 쪽지도
    this.record();
    rows.splice(at, 0, Array(rows[0].length).fill(''));
    if (note.table.heights) note.table.heights.splice(at, 0, 0);    // 새 행은 글에 맞게
    if (note.table.spans) note.table.spans.splice(at, 0, Array(rows[0].length).fill(null));
    if (note.table.fills) note.table.fills.splice(at, 0, Array(rows[0].length).fill(null));
    this.shiftTableMerges(note, 'row', at, 1);
    if (grow) this.setTableHeight(note, note.height + grow);
    this.redrawTable(note, at, focusCol);
  },

  insertTableCol(note, at) {
    const rows = note.table.rows;
    if (rows[0].length >= MAX_COLS) return;
    const colW = this.tableColWidth(note);
    const px = this.tableColPx(note);
    this.record();
    rows.forEach(r => r.splice(at, 0, ''));
    if (note.table.spans) note.table.spans.forEach(r => r.splice(at, 0, null));
    if (note.table.fills) note.table.fills.forEach(r => r.splice(at, 0, null));
    this.shiftTableMerges(note, 'col', at, 1);
    if (note.table.widths) this.setTableColPx(note, [...px.slice(0, at), colW, ...px.slice(at)]);   // 다른 열 너비는 그대로
    this.setTableWidth(note, this.tableBaseSize(note).width + colW);   // 열 너비는 그대로 — 쪽지가 한 열만큼 넓어짐
    this.redrawTable(note, 0, at);
  },

  deleteTableRow(note, r) {
    const rows = note.table.rows;
    if (rows.length <= 1) return;
    const shrink = this.tableStretched(note) ? this.tableRowHeight(note, r) : 0;   // 늘려 둔 표: 그 행만큼 쪽지도
    this.record();
    this.moveMergeAnchors(note, 'row', r);
    rows.splice(r, 1);
    if (note.table.heights) note.table.heights.splice(r, 1);
    if (note.table.spans) note.table.spans.splice(r, 1);
    if (note.table.fills) note.table.fills.splice(r, 1);
    this.shiftTableMerges(note, 'row', r, -1);
    if (shrink) this.setTableHeight(note, note.height - shrink);
    this.redrawTable(note, Math.min(r, rows.length - 1), 0);
  },

  deleteTableCol(note, c) {
    const rows = note.table.rows;
    if (rows[0].length <= 1) return;
    const px = this.tableColPx(note);
    const colW = px[c] || this.tableColWidth(note);
    this.record();
    this.moveMergeAnchors(note, 'col', c);
    rows.forEach(r => r.splice(c, 1));
    if (note.table.spans) note.table.spans.forEach(r => r.splice(c, 1));
    if (note.table.fills) note.table.fills.forEach(r => r.splice(c, 1));
    this.shiftTableMerges(note, 'col', c, -1);
    if (note.table.widths) this.setTableColPx(note, px.filter((_, i) => i !== c));
    this.setTableWidth(note, this.tableBaseSize(note).width - colW);   // 쪽지도 그 열만큼 좁아짐
    this.redrawTable(note, 0, Math.min(c, rows[0].length - 1));
  },

  // 지금 한 열의 너비 (월드 좌표) — 화면에 그려진 표에서 잼
  tableColWidth(note) {
    const el = document.getElementById(note.id);
    const table = el && el.querySelector('.note-table');
    const cols = note.table.rows[0].length;
    const w = table ? table.getBoundingClientRect().width / this.zoom : this.tableBaseSize(note).width - 40;
    return Math.max(TABLE_MIN_COL, w / cols);
  },

  // 열마다 지금 너비 (월드 좌표) — 그려진 표 너비 × 열 비율 (첫 행에 합친 칸이 있어도 맞게)
  tableColPx(note) {
    const el = document.getElementById(note.id);
    const table = el && el.querySelector('.note-table');
    const cols = note.table.rows[0].length;
    const total = table ? table.getBoundingClientRect().width / this.zoom : Math.max(TABLE_MIN_COL * cols, this.tableBaseSize(note).width - 40);
    return this.tableColFractions(note).map(f => f * total);
  },

  // 열 너비 비율 (정한 것 · 없으면 똑같이)
  tableColFractions(note) {
    const cols = note.table.rows[0].length;
    const w = note.table.widths;
    return w && w.length === cols ? w : Array(cols).fill(1 / cols);
  },

  // 열 너비(월드 좌표) 목록 → 비율로 저장
  setTableColPx(note, px) {
    const sum = px.reduce((a, b) => a + b, 0) || 1;
    note.table.widths = px.map(v => +(v / sum).toFixed(4));
  },

  // 정한 열 너비 · 행 높이를 그린 표에 (열 = <col> 비율, 행 = 최소 높이 — 글이 더 길면 늘어남)
  applyTableSizes(table, note) {
    const { heights } = note.table;
    // 열은 늘 <col> 로 (합친 칸이 있어도 열 수 · 너비가 맞게) — 정한 비율, 없으면 똑같이
    const fr = this.tableColFractions(note);
    let group = table.querySelector('colgroup');
    if (!group) {
      group = document.createElement('colgroup');
      table.prepend(group);
    }
    while (group.children.length < fr.length) group.appendChild(document.createElement('col'));
    while (group.children.length > fr.length) group.lastChild.remove();
    fr.forEach((w, i) => { group.children[i].style.width = `${(w * 100).toFixed(3)}%`; });
    [...table.rows].forEach((tr, i) => {
      const h = heights && heights[i];
      tr.style.height = h ? `calc(${h}px * var(--z))` : '';
    });
  },

  // 누른 자리가 안쪽 선 가까이인지 — { axis: 'col', index: 왼쪽 열 } · { axis: 'row', index: 위 행 } · null
  //   글자칸 위는 아님 (글 고르기 · 커서). 선 양쪽 4px (칸 안 여백 자리)
  tableBorderAt(table, e, note) {
    if (e.target.closest && e.target.closest('.table-cell, .ink-field')) return null;
    const near = 4;
    if (!table.rows[0]) return null;
    const box = table.getBoundingClientRect();
    if (e.clientY >= box.top && e.clientY <= box.bottom) {
      const fr = this.tableColFractions(note);               // 열 경계 = 표 너비 × 비율 (합친 칸이 있어도)
      let x = box.left;
      for (let c = 0; c < fr.length - 1; c++) {
        x += fr[c] * box.width;
        if (Math.abs(e.clientX - x) <= near) return { axis: 'col', index: c };
      }
    }
    if (e.clientX >= box.left && e.clientX <= box.right) {
      const trs = [...table.rows];
      for (let r = 0; r < trs.length - 1; r++) {
        if (Math.abs(e.clientY - trs[r].getBoundingClientRect().bottom) <= near) return { axis: 'row', index: r };
      }
    }
    return null;
  },

  // 안쪽 선 끌기 — 세로 선: 양옆 열이 너비를 주고받음 (표 너비 그대로), 가로 선: 위 행 높이 (늘려 둔 표면 쪽지도 그만큼)
  //   되돌리기는 끌기 한 번에 한 단계 (바뀐 게 없으면 버림)
  startTableBorderDrag(e, note, hit, table) {
    e.preventDefault();
    e.stopPropagation();
    const z = this.zoom;
    const t = note.table;
    const cls = hit.axis === 'col' ? 'table-drag-col' : 'table-drag-row';
    document.body.classList.add(cls);
    this.record();
    const before = JSON.stringify([t.widths, t.heights, note.height]);
    let move;
    if (hit.axis === 'col') {
      const px = this.tableColPx(note);
      const c = hit.index;
      const pair = px[c] + px[c + 1];
      const min = Math.min(TABLE_MIN_COL, pair / 2);
      move = (ev) => {
        const w = Math.max(min, Math.min(pair - min, px[c] + (ev.clientX - e.clientX) / z));
        const next = px.slice();
        next[c] = w;
        next[c + 1] = pair - w;
        this.setTableColPx(note, next);
        this.applyTableSizes(table, note);
        this.fitNote(note);
      };
    } else {
      const hs = [...table.rows].map(tr => tr.getBoundingClientRect().height / z);
      const r = hit.index;
      const stretched = this.tableStretched(note);
      const startNoteH = note.height;
      // 늘려 둔 표는 모든 행을 지금 높이로 고정 (한 행만 고정하면 남는 높이가 다른 행으로 몰려 튀어서)
      if (stretched) t.heights = hs.map(h => +h.toFixed(1));
      else if (!t.heights) t.heights = hs.map(() => 0);
      move = (ev) => {
        const h = Math.max(12, hs[r] + (ev.clientY - e.clientY) / z);
        t.heights[r] = +h.toFixed(1);
        if (stretched) this.setTableHeight(note, startNoteH + h - hs[r]);
        this.applyTableSizes(table, note);
        this.fitNote(note);
      };
    }
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove(cls);
      if (t.heights && !t.heights.some(v => v > 0)) delete t.heights;
      if (JSON.stringify([t.widths, t.heights, note.height]) === before) this.dropHistoryIfUnchanged();
      else this.touch(note);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  },

  // 쪽지가 정한 너비 — 표가 넓어 늘어나 있던 너비(fit.js)에서 이어서 (한계 안에서)
  setTableWidth(note, width) {
    note.width = Math.round(Math.max(TABLE_NOTE_MIN_WIDTH, Math.min(MAX_WIDTH, width)));
  },

  setTableHeight(note, height) {
    note.height = Math.round(Math.max(TABLE_NOTE_MIN_HEIGHT, Math.min(MAX_HEIGHT, height)));
  },

  // 쪽지를 표보다 크게 늘려 둔 것인지 — 그때는 정한 높이가 크기를 정함 (표에 딱 맞은 쪽지는 fit.js 가 늘림)
  tableStretched(note) {
    return this.tableBaseSize(note).height <= note.height + 0.5;
  },

  // 수정 중 + 단추 자리 (월드 좌표) — 표 쪽지를 고치는 동안만
  noteEditPad(note) {
    return note.type === 'table' && this.editingId === note.id ? EDIT_PAD : 0;
  },

  // 보이는 크기에서 + 단추 자리를 뺀 것 — 표 쪽지의 크기 계산은 이것으로 (수정 중에도 보기와 같게)
  tableBaseSize(note) {
    const size = this.noteSize(note);
    const pad = this.noteEditPad(note);
    return { width: size.width - pad, height: size.height - pad };
  },

  // 한 행의 높이 (월드 좌표) — r 이 없으면 가장 낮은 행 (빈 행 하나만큼)
  tableRowHeight(note, r = -1) {
    const el = document.getElementById(note.id);
    const trs = el ? [...el.querySelectorAll('.note-table tr')] : [];
    if (!trs.length) return 28;
    const h = r >= 0 && trs[r] ? trs[r].getBoundingClientRect().height : Math.min(...trs.map(tr => tr.getBoundingClientRect().height));
    return h / this.zoom;
  },

  // + 를 누른 채 끌기 — 아래(오른쪽)로 끄는 만큼 행(열)이 늘고, 되돌아오면 줄어듦
  //   줄일 때는 끝에 붙은 빈 행 · 열만 (글이 든 칸은 끌어서 지우지 않음 — 지우기는 우클릭 › 표 ›)
  //   한 칸 = 표에서 가장 낮은 행 높이 · 지금 한 열 너비. 끌지 않고 떼면 하나 추가. 되돌리기는 끌기 한 번에 한 단계
  startTableAddDrag(e, note, axis) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = document.getElementById(note.id);
    const rows = note.table.rows;
    const size = () => (axis === 'row' ? rows.length : rows[0].length);
    const max = axis === 'row' ? MAX_ROWS : MAX_COLS;
    const heights = [...el.querySelectorAll('.note-table tr')].map(tr => tr.getBoundingClientRect().height);
    const colW = this.tableColWidth(note);              // 열은 이 너비 그대로 — 쪽지가 열 수만큼 넓어지고 좁아짐
    const step = axis === 'row' ? Math.max(12, Math.min(...heights)) : Math.max(TABLE_MIN_COL, colW * this.zoom);
    const start = axis === 'row' ? e.clientY : e.clientX;
    const startCount = size();
    const startWidth = this.tableBaseSize(note).width;
    const startBase = note.width;                        // 제자리로 돌아오면 정한 너비 · 높이도 그대로 (되돌리기 단계가 남지 않게)
    const startBaseH = note.height;
    const stretched = axis === 'row' && this.tableStretched(note);   // 늘려 둔 표: 행 높이 그대로 쪽지가 한 행씩
    const startPx = this.tableColPx(note);                // 정한 열 너비가 있으면 새 열은 평균 너비로
    const startWidths = note.table.widths;
    const startHeights = note.table.heights;
    let moved = false;
    const cursor = axis === 'row' ? 'table-drag-row' : 'table-drag-col';
    document.body.classList.add(cursor);
    this.record();                                   // 끌기 한 번 = 되돌리기 한 단계 (바뀐 게 없으면 끝에서 버림)
    const merges = note.table.merges || [];
    const lastEmpty = () => (axis === 'row'
      ? rows[rows.length - 1].every(c => !c.trim()) && !merges.some(m => m.r + m.rs >= rows.length)
      : rows.every(r => !r[r.length - 1].trim()) && !merges.some(m => m.c + m.cs >= rows[0].length));
    const move = (ev) => {
      const d = (axis === 'row' ? ev.clientY : ev.clientX) - start;
      if (!moved && Math.abs(d) < 4) return;
      moved = true;
      const want = Math.max(1, Math.min(max, startCount + Math.round(d / step)));
      let changed = false;
      while (size() < want) {
        if (axis === 'row') {
          rows.push(Array(rows[0].length).fill(''));
          if (note.table.heights) note.table.heights.push(0);
          if (note.table.spans) note.table.spans.push(Array(rows[0].length).fill(null));
          if (note.table.fills) note.table.fills.push(Array(rows[0].length).fill(null));
        } else {
          rows.forEach(r => r.push(''));
          if (note.table.spans) note.table.spans.forEach(r => r.push(null));
          if (note.table.fills) note.table.fills.forEach(r => r.push(null));
        }
        changed = true;
      }
      while (size() > want && size() > 1 && lastEmpty()) {
        if (axis === 'row') {
          rows.pop();
          if (note.table.heights) note.table.heights.pop();
          if (note.table.spans) note.table.spans.pop();
          if (note.table.fills) note.table.fills.pop();
        } else {
          rows.forEach(r => r.pop());
          if (note.table.spans) note.table.spans.forEach(r => r.pop());
          if (note.table.fills) note.table.fills.forEach(r => r.pop());
        }
        changed = true;
      }
      if (!changed) return;
      if (axis === 'col' && startWidths) {
        const n = size();
        if (n === startCount) note.table.widths = startWidths;
        else this.setTableColPx(note, n > startCount ? [...startPx, ...Array(n - startCount).fill(colW)] : startPx.slice(0, n));
      }
      if (axis === 'row' && startHeights && size() === startCount) note.table.heights = startHeights;
      if (axis === 'col') {
        if (size() === startCount) note.width = startBase;
        else this.setTableWidth(note, startWidth + (size() - startCount) * colW);
      } else if (stretched) {
        if (size() === startCount) note.height = startBaseH;
        else this.setTableHeight(note, startBaseH + (size() - startCount) * step / this.zoom);
      }
      this.renderNoteBody(note);
      this.fitNote(note);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove(cursor);
      if (!moved) {                                  // 누르기만: 하나 추가
        this.dropHistoryIfUnchanged();
        if (axis === 'row') this.insertTableRow(note, rows.length);
        else this.insertTableCol(note, rows[0].length);
        return;
      }
      if (size() === startCount) {                   // 늘렸다가 다시 줄여 제자리
        this.dropHistoryIfUnchanged();
        return;
      }
      this.touch(note);
      if (this.editingId === note.id) {
        if (axis === 'row') this.focusTableCell(note, rows.length - 1, 0, 'start');
        else this.focusTableCell(note, 0, rows[0].length - 1, 'start');
      }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  },

  // 표를 다시 그리고 크기를 맞춤 — 수정 중이면 (r, c) 칸에 커서
  redrawTable(note, r, c) {
    this.renderNoteBody(note);
    this.touch(note);
    this.fitNote(note);
    if (this.editingId === note.id) this.focusTableCell(note, r, c);
  },

  // 쪽지 우클릭 메뉴의 '표 ›' — 누른 칸(없으면 마지막 칸) 기준
  tableMenuItems(note) {
    const rows = note.table.rows;
    const hit = this.tableMenuCell;
    const fresh = hit && hit.id === note.id && Date.now() - hit.at < 1500;
    const r = fresh ? Math.min(hit.r, rows.length - 1) : rows.length - 1;
    const c = fresh ? Math.min(hit.c, rows[0].length - 1) : rows[0].length - 1;
    const full = { rows: rows.length >= MAX_ROWS, cols: rows[0].length >= MAX_COLS };
    const merged = this.mergeAt(note, r, c);
    const unmerge = merged
      ? [{ label: t('table.unmerge'), action: () => this.unmergeTableCells(note, { r0: merged.r, r1: merged.r + merged.rs - 1, c0: merged.c, c1: merged.c + merged.cs - 1 }) }]
      : [];
    return [{
      icon: 'add-table.svg', label: t('menu.table'), arrow: true,
      submenu: [
        { label: t('table.rowAbove'), disabled: full.rows, action: () => this.insertTableRow(note, r, c) },
        { label: t('table.rowBelow'), disabled: full.rows, action: () => this.insertTableRow(note, r + 1, c) },
        { label: t('table.colLeft'), disabled: full.cols, action: () => this.insertTableCol(note, c) },
        { label: t('table.colRight'), disabled: full.cols, action: () => this.insertTableCol(note, c + 1) },
        { separator: true },
        { label: t('table.deleteRow'), disabled: rows.length <= 1, action: () => this.deleteTableRow(note, r) },
        { label: t('table.deleteCol'), disabled: rows[0].length <= 1, action: () => this.deleteTableCol(note, c) },
        { separator: true },
        ...unmerge,
        { label: t('table.cellColorMenu'), action: () => this.openCellColor(note, r, c) },
        { label: t('table.equalColsAll'), disabled: rows[0].length <= 1, action: () => this.equalizeTableCols(note) },
        { label: t('table.equalRowsAll'), disabled: rows.length <= 1, action: () => this.equalizeTableRows(note) },
      ],
    }];
  },

  // ---- 여러 칸 고르기 (수정 중) ----
  //   칸에서 누른 채 다른 칸으로 끌면 네모로 고름 · Shift+누르기도 — 고른 칸은 파랗게 (table-note.css .cell-selected)
  //   Ctrl+누르기: 떨어진 칸을 하나씩 더하거나 뺌 (Ctrl+끌기는 네모를 더함) — tableSel.extra ("행,열" 모음, 네모 밖에 더한 칸)
  //     비우기 · 서식 · 칸 색 · 한 칸 붙여넣기는 고른 칸마다, 복사는 감싸는 네모로 (안 고른 칸은 빈칸), 칸 합치기는 붙은 네모일 때만
  //   고른 채: 우클릭 → 서식 막대 (고른 칸 글 전체에 · 열 너비 같게 · 행 높이 같게 · 칸 비우기)
  //            Delete · Backspace 비우기 · Ctrl+C · X 복사 · 잘라내기 (탭 · 줄 — 엑셀 · 한글과 주고받음) · Ctrl+V 붙여넣기
  //            Ctrl+B · I · U 서식 · Ctrl+A 모든 칸 · Shift+화살표 늘리기 · 화살표 · Esc · Enter 칸 하나로 · 글자를 치면 그 칸을 새로
  //   고른 동안 키보드는 표(wrap, tabindex -1)가 받음 — 캔버스 단축키(Delete 로 쪽지 지우기 · 화살표로 옮기기)로 가지 않게
  tableSelFor(note) {
    const sel = this.tableSel;
    return sel && sel.id === note.id ? sel : null;
  },

  tableSelRect(sel) {
    const R = { r0: Math.min(sel.r0, sel.r1), r1: Math.max(sel.r0, sel.r1), c0: Math.min(sel.c0, sel.c1), c1: Math.max(sel.c0, sel.c1) };
    const note = this.notes.find(n => n.id === sel.id);
    return note ? this.expandToMerges(note, R) : R;          // 합친 칸에 걸치면 합친 칸 전체
  },

  // 고르기 (r0, c0) 시작 칸 → (r1, c1) 끝 칸 — 표 안으로 맞춤
  //   extra: Ctrl 로 더한 칸 ("행,열" 모음) — 표 밖으로 나간 칸은 뺌
  setTableSel(note, r0, c0, r1, c1, extra = null) {
    const rows = note.table.rows;
    const cr = (r) => Math.max(0, Math.min(rows.length - 1, r));
    const cc = (c) => Math.max(0, Math.min(rows[0].length - 1, c));
    this.tableSel = { id: note.id, r0: cr(r0), c0: cc(c0), r1: cr(r1), c1: cc(c1) };
    const kept = extra ? [...extra].filter(k => {
      const [r, c] = k.split(',').map(Number);
      return r < rows.length && c < rows[0].length;
    }) : [];
    if (kept.length) this.tableSel.extra = new Set(kept);
    this.paintTableSel(note);
  },

  // 그 칸이 골라져 있는지 — 네모 안이거나 Ctrl 로 더한 칸 (합친 칸은 왼쪽 위 칸으로)
  tableSelHas(sel, r, c) {
    const R = this.tableSelRect(sel);
    if (r >= R.r0 && r <= R.r1 && c >= R.c0 && c <= R.c1) return true;
    if (!sel.extra) return false;
    const note = this.notes.find(n => n.id === sel.id);
    const m = note && this.mergeAt(note, r, c);
    return sel.extra.has(m ? `${m.r},${m.c}` : `${r},${c}`);
  },

  // 고른 칸 모두 [{ r, c }] — 위에서 아래, 왼쪽에서 오른쪽 (합친 칸에 덮인 칸은 빼고 왼쪽 위 칸만)
  tableSelList(note) {
    const sel = this.tableSelFor(note);
    if (!sel) return [];
    const rows = note.table.rows;
    const out = [];
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[0].length; c++) {
      const m = this.mergeAt(note, r, c);
      if (m && (m.r !== r || m.c !== c)) continue;
      if (this.tableSelHas(sel, r, c)) out.push({ r, c });
    }
    return out;
  },

  // 고른 칸을 모두 감싸는 네모 (Ctrl 로 더한 칸까지 — 합친 칸 전체로)
  tableSelBounds(note) {
    const sel = this.tableSelFor(note);
    if (!sel) return null;
    const R = { ...this.tableSelRect(sel) };
    if (!sel.extra) return R;
    this.tableSelList(note).forEach(({ r, c }) => {
      R.r0 = Math.min(R.r0, r); R.r1 = Math.max(R.r1, r);
      R.c0 = Math.min(R.c0, c); R.c1 = Math.max(R.c1, c);
    });
    return this.expandToMerges(note, R);
  },

  // 고른 칸 표시 (그려진 표에)
  paintTableSel(note, table = null) {
    if (!table) {
      const el = document.getElementById(note.id);
      table = el && el.querySelector('.note-table');
    }
    if (!table) return;
    const sel = this.tableSelFor(note);
    table.classList.toggle('cell-range', !!sel);
    table.querySelectorAll('td').forEach(td => {
      const { r, c } = this.tableCellOf(td);
      td.classList.toggle('cell-selected', !!sel && this.tableSelHas(sel, r, c));
    });
  },

  // 고르기를 풂 — focusCell: 끝 칸에 커서
  clearTableSel(focusCell = false) {
    const sel = this.tableSel;
    if (!sel) return;
    this.tableSel = null;
    const note = this.notes.find(n => n.id === sel.id);
    if (!note) return;
    this.paintTableSel(note);
    if (focusCell && this.editingId === note.id) this.focusTableCell(note, sel.r1, sel.c1);
  },

  // 고른 칸의 글자칸들 — 서식 막대 · Ctrl+B 가 씀 (칸 글 전체)
  tableSelCells(note) {
    const sel = this.tableSelFor(note);
    const el = document.getElementById(note.id);
    if (!sel || !el) return [];
    const out = [];
    el.querySelectorAll('.table-cell').forEach(ta => {
      const r = Number(ta.dataset.r), c = Number(ta.dataset.c);
      if (this.tableSelHas(sel, r, c)) out.push({ ta, s: 0, e: ta.value.length, r, c });
    });
    return out;
  },

  // 맨 오른쪽 열 · 맨 아래 행에 닿는 칸 표시 — 그 쪽 안쪽 선을 그리지 않음 (table-note.css 그림자 선, 합친 칸도)
  markTableEdges(table, note) {
    const rows = note.table.rows.length, cols = note.table.rows[0].length;
    table.querySelectorAll('td').forEach(td => {
      const { r, c } = this.tableCellOf(td);
      td.classList.toggle('edge-r', c + (td.colSpan || 1) >= cols);
      td.classList.toggle('edge-b', r + (td.rowSpan || 1) >= rows);
    });
  },

  // 표 칸 자리 (그려진 td → 행 · 열 — 합친 칸은 왼쪽 위 칸)
  tableCellOf(td) {
    return { r: Number(td.dataset.r), c: Number(td.dataset.c) };
  },

  focusTableWrap(note) {
    const el = document.getElementById(note.id);
    const wrap = el && el.querySelector('.note-table-wrap');
    if (wrap) wrap.focus({ preventScroll: true });
  },

  // 칸을 누름 — 다른 칸으로 끌면 여러 칸 고르기, Shift 면 커서 칸부터 여기까지
  startTableCellSelect(e, note, table) {
    if (e.button !== 0 || this.editingId !== note.id) return;
    const td = e.target.closest('td');
    if (!td || !table.contains(td)) return;
    if (!e.target.closest('.table-cell')) e.stopPropagation();   // 칸 여백을 눌러도 쪽지가 끌려가지 않게 (수정 중)
    const at = this.tableCellOf(td);
    const sel = this.tableSelFor(note);
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      this.ctrlTableCellSelect(e, note, table, at);
      return;
    }
    if (e.shiftKey) {
      const active = document.activeElement;
      const from = sel ? { r: sel.r0, c: sel.c0 }
        : active && active.classList && active.classList.contains('table-cell') && active.closest('.sticky-note') === document.getElementById(note.id)
          ? { r: Number(active.dataset.r), c: Number(active.dataset.c) } : null;
      if (from) {
        e.preventDefault();
        this.setTableSel(note, from.r, from.c, at.r, at.c);
        this.focusTableWrap(note);
        return;
      }
    }
    if (sel) this.clearTableSel();
    const move = (ev) => {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const td2 = hit && hit.closest ? hit.closest('td') : null;
      if (!td2 || !table.contains(td2)) return;
      const p = this.tableCellOf(td2);
      const now = this.tableSelFor(note);
      if (!now && p.r === at.r && p.c === at.c) return;          // 아직 한 칸 안 — 글자 고르기 그대로
      if (!now) {                                                 // 다른 칸으로 넘어감 → 칸 고르기
        const active = document.activeElement;
        if (active && active.setSelectionRange) active.setSelectionRange(active.selectionEnd, active.selectionEnd);
        this.focusTableWrap(note);
      }
      if (!now || now.r1 !== p.r || now.c1 !== p.c) this.setTableSel(note, at.r, at.c, p.r, p.c);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  },

  // Ctrl+누르기 — 고른 칸(아직 없으면 커서가 있던 칸)에 그 칸을 더하거나, 이미 골라져 있으면 뺌. 누른 채 끌면 네모를 더함
  ctrlTableCellSelect(e, note, table, at) {
    e.preventDefault();
    e.stopPropagation();                                          // 쪽지의 Ctrl+누르기(여러 쪽지 고르기 · 끌기)로 가지 않게
    const keys = new Set(this.tableSelList(note).map(p => `${p.r},${p.c}`));
    const active = document.activeElement;
    if (!keys.size && active && active.classList && active.classList.contains('table-cell')
      && active.closest('.sticky-note') === document.getElementById(note.id)) {
      keys.add(`${active.dataset.r},${active.dataset.c}`);        // 커서가 있던 칸부터
    }
    const key = `${at.r},${at.c}`;
    if (keys.has(key)) {                                          // 이미 고른 칸 → 뺌
      keys.delete(key);
      if (!keys.size) {
        this.clearTableSel();
        this.focusTableCell(note, at.r, at.c);
        return;
      }
      const [r, c] = [...keys].pop().split(',').map(Number);
      this.setTableSel(note, r, c, r, c, keys);
      this.focusTableWrap(note);
      this.redrawTableBar(note);
      return;
    }
    this.setTableSel(note, at.r, at.c, at.r, at.c, keys);
    this.focusTableWrap(note);
    this.redrawTableBar(note);
    const move = (ev) => {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const td2 = hit && hit.closest ? hit.closest('td') : null;
      if (!td2 || !table.contains(td2)) return;
      const p = this.tableCellOf(td2);
      const now = this.tableSelFor(note);
      if (now && (now.r1 !== p.r || now.c1 !== p.c)) this.setTableSel(note, at.r, at.c, p.r, p.c, keys);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  },

  handleTableSelKey(e, note) {
    const sel = this.tableSelFor(note);
    if (!sel) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();
    if (ctrl && ['z', 'y', 's', 'f'].includes(key)) return;      // 되돌리기 · 저장 · 찾기는 캔버스로
    e.stopPropagation();                                          // Delete 로 쪽지 지우기 · 화살표로 옮기기 등이 가지 않게
    const rows = note.table.rows;
    const arrows = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] };
    if (e.isComposing || e.keyCode === 229) {                     // 한글을 치기 시작 — 끝 칸으로 돌려보냄
      const { r1, c1 } = sel;
      this.clearTableSel();
      this.focusTableCell(note, r1, c1);
    } else if (key === 'escape') {
      e.preventDefault();
      this.clearTableSel(true);
    } else if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      this.clearTableCells(note);
    } else if (ctrl && (key === 'c' || key === 'x')) {
      e.preventDefault();
      this.copyTableSel(note);
      if (key === 'x') this.clearTableCells(note);
    } else if (ctrl && key === 'a') {
      e.preventDefault();
      this.setTableSel(note, 0, 0, rows.length - 1, rows[0].length - 1);
    } else if (ctrl && ['b', 'i', 'u'].includes(key)) {
      e.preventDefault();
      this.toggleInk(note, this.tableSelCells(note), key);
      this.redrawTableBar(note);
    } else if (arrows[key]) {
      e.preventDefault();
      const [dr, dc] = arrows[key];
      if (e.shiftKey) this.setTableSel(note, sel.r0, sel.c0, sel.r1 + dr, sel.c1 + dc, sel.extra);
      else {
        const r = Math.max(0, Math.min(rows.length - 1, sel.r1 + dr));
        const c = Math.max(0, Math.min(rows[0].length - 1, sel.c1 + dc));
        this.clearTableSel();
        this.focusTableCell(note, r, c);
      }
    } else if (key === 'tab' || key === 'enter' || key === 'f2') {
      e.preventDefault();
      this.clearTableSel(true);
    } else if (!ctrl && !e.altKey && e.key.length === 1) {       // 글자를 치면 끝 칸을 그 글자로 새로 (엑셀처럼)
      e.preventDefault();
      const { r1, c1 } = sel;
      this.clearTableSel();
      this.focusTableCell(note, r1, c1);
      const ta = document.activeElement;
      if (ta && ta.classList.contains('table-cell')) {
        ta.select();
        if (!document.execCommand('insertText', false, e.key)) {
          ta.setRangeText(e.key, 0, ta.value.length, 'end');
          ta.dispatchEvent(new Event('input'));
        }
      }
    }
  },

  // 고른 칸 비우기 (글 · 서식) — 되돌리기 한 단계
  clearTableCells(note) {
    const list = this.tableSelList(note);
    if (!list.length) return;
    const t = note.table;
    if (!list.some(({ r, c }) => t.rows[r][c] || (t.spans && t.spans[r][c]))) return;
    this.record();
    list.forEach(({ r, c }) => {
      t.rows[r][c] = '';
      if (t.spans) t.spans[r][c] = null;
    });
    if (t.spans && !t.spans.some(row => row.some(Boolean))) delete t.spans;
    this.redrawTableKeepSel(note);
  },

  // 고른 칸을 글자로 — 칸은 탭, 행은 줄 (탭 · 줄 · 따옴표가 든 칸은 따옴표로 감쌈 — 엑셀과 같게)
  tableSelText(note) {
    const sel = this.tableSelFor(note);
    if (!sel) return '';
    const R = this.tableSelBounds(note);
    const q = (v) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [];
    for (let r = R.r0; r <= R.r1; r++) {
      const cells = [];
      for (let c = R.c0; c <= R.c1; c++) cells.push(this.tableSelHas(sel, r, c) ? q(note.table.rows[r][c]) : '');   // 안 고른 칸은 빈칸
      lines.push(cells.join('\t'));
    }
    return lines.join('\n');
  },

  copyTableSel(note) {
    const text = this.tableSelText(note);
    const api = window.canvasAPI;
    if (api && api.copyText) api.copyText(text);
    else if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  },

  // 붙여넣기 — 한 칸짜리 글이면 고른 칸 모두에, 여러 칸이면 고른 곳 왼쪽 위부터 (모자라면 행 · 열을 늘림)
  //   grid: [[칸 글, …], …] (clipboardGrid — 엑셀 · 웹 · 워드 표). 붙인 칸을 골라 둠 (무엇이 들어갔는지 보이게)
  pasteTableGrid(note, grid) {
    const sel = this.tableSelFor(note);
    if (!sel || !Array.isArray(grid) || !grid.some(g => g.length)) return;
    const R = this.tableSelBounds(note);
    const t = note.table;
    this.record();
    if (grid.length === 1 && grid[0].length === 1) {
      this.tableSelList(note).forEach(({ r, c }) => this.setTableCellText(note, r, c, grid[0][0]));
    } else {
      const needRows = Math.min(MAX_ROWS, R.r0 + grid.length);
      const needCols = Math.min(MAX_COLS, R.c0 + Math.max(...grid.map(g => g.length)));
      this.growTable(note, needRows, needCols);
      grid.forEach((line, i) => line.forEach((v, j) => {
        const r = R.r0 + i, c = R.c0 + j;
        if (r < t.rows.length && c < t.rows[0].length) this.setTableCellText(note, r, c, v);
      }));
      this.tableSel = { id: note.id, r0: R.r0, c0: R.c0, r1: Math.min(t.rows.length - 1, R.r0 + grid.length - 1),
        c1: Math.min(t.rows[0].length - 1, R.c0 + Math.max(...grid.map(g => g.length)) - 1) };
    }
    if (t.spans && !t.spans.some(row => row.some(Boolean))) delete t.spans;
    this.redrawTableKeepSel(note);
  },

  setTableCellText(note, r, c, text) {
    const m = this.mergeAt(note, r, c);
    if (m && (m.r !== r || m.c !== c)) return;                  // 합친 칸에 덮인 칸은 건너뜀
    note.table.rows[r][c] = String(text);
    if (note.table.spans) note.table.spans[r][c] = null;           // 붙여 넣은 칸은 서식 없이
  },

  // 행 · 열을 이 수까지 늘림 (끝에 빈 칸) — 늘린 열만큼 쪽지도 넓게, 크기 · 서식 목록도 같이
  growTable(note, rowCount, colCount) {
    const t = note.table;
    const colW = this.tableColWidth(note);
    const px = this.tableColPx(note);
    const addCols = Math.max(0, colCount - t.rows[0].length);
    while (t.rows.length < rowCount) {
      t.rows.push(Array(t.rows[0].length).fill(''));
      if (t.heights) t.heights.push(0);
      if (t.spans) t.spans.push(Array(t.rows[0].length).fill(null));
      if (t.fills) t.fills.push(Array(t.rows[0].length).fill(null));
    }
    for (let k = 0; k < addCols; k++) {
      t.rows.forEach(r => r.push(''));
      if (t.spans) t.spans.forEach(r => r.push(null));
      if (t.fills) t.fills.forEach(r => r.push(null));
    }
    if (addCols) {
      if (t.widths) this.setTableColPx(note, [...px, ...Array(addCols).fill(colW)]);
      this.setTableWidth(note, this.tableBaseSize(note).width + addCols * colW);
    }
  },

  // 고른 열의 너비를 똑같이 (그 열들 너비의 평균 — 표 너비 그대로)
  equalizeTableCols(note, c0 = 0, c1 = note.table.rows[0].length - 1) {
    if (c1 <= c0) return;
    const px = this.tableColPx(note);
    const avg = px.slice(c0, c1 + 1).reduce((a, b) => a + b, 0) / (c1 - c0 + 1);
    this.record();
    this.setTableColPx(note, px.map((w, i) => (i >= c0 && i <= c1 ? avg : w)));
    this.redrawTableKeepSel(note);
  },

  // 고른 행의 높이를 똑같이 — 평균, 글이 더 긴 행이 있으면 그 높이 (늘려 둔 표면 쪽지도 그만큼)
  equalizeTableRows(note, r0 = 0, r1 = note.table.rows.length - 1) {
    if (r1 <= r0) return;
    const el = document.getElementById(note.id);
    const table = el && el.querySelector('.note-table');
    if (!table) return;
    const z = this.zoom;
    const trs = [...table.rows];
    const hs = trs.map(tr => tr.getBoundingClientRect().height / z);
    const need = trs.map(tr => Math.max(0, ...[...tr.cells].filter(td => td.rowSpan === 1).map(td => {
      const cs = getComputedStyle(td);
      const inner = td.firstElementChild ? td.firstElementChild.getBoundingClientRect().height : 0;
      return (inner + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)) / z;
    })));
    const pick = hs.slice(r0, r1 + 1);
    const target = Math.max(pick.reduce((a, b) => a + b, 0) / pick.length, ...need.slice(r0, r1 + 1));
    const stretched = this.tableStretched(note);
    const startH = note.height;
    const t = note.table;
    this.record();
    if (stretched || !t.heights) t.heights = stretched ? hs.map(h => +h.toFixed(1)) : hs.map(() => 0);
    let delta = 0;
    for (let r = r0; r <= r1; r++) {
      delta += target - hs[r];
      t.heights[r] = +target.toFixed(1);
    }
    if (stretched) this.setTableHeight(note, startH + delta);
    this.redrawTableKeepSel(note);
  },

  // 표를 다시 그리고 크기를 맞춤 — 칸 고르기는 그대로 (키보드도 표가 계속 받음)
  redrawTableKeepSel(note) {
    this.renderNoteBody(note);
    this.touch(note);
    this.fitNote(note);
    if (this.tableSelFor(note) && this.editingId === note.id) this.focusTableWrap(note);
    this.redrawTableBar(note);
  },

  // 고른 칸의 서식 막대 (text-color.js) — 넷째 줄에 표 단추
  showTableRangeBar(note, at = null) {
    this.showTextColorBar(note, null, 0, 0, at, { cells: () => this.tableSelCells(note), table: this.tableBarInfo(note) });
  },

  tableBarInfo(note) {
    const sel = this.tableSelFor(note);
    const R = sel ? this.tableSelBounds(note) : null;
    const apart = !!(sel && sel.extra);                          // Ctrl 로 떨어진 칸을 고름 — 합치기는 못 함
    return {
      refresh: () => this.tableBarInfo(note),
      fills: { colors: CELL_FILLS, current: this.tableSelFill(note), set: (hex) => this.setTableFill(note, hex) },
      actions: [
        { label: 'table.merge', disabled: !R || apart || !this.canMergeTable(note, R), run: () => this.mergeTableCells(note) },
        { label: 'table.unmerge', disabled: !R || !this.rangeHasMerge(note, R), run: () => this.unmergeTableCells(note) },
        { label: 'table.equalCols', disabled: !R || R.c0 === R.c1, run: () => this.equalizeTableCols(note, R.c0, R.c1) },
        { label: 'table.equalRows', disabled: !R || R.r0 === R.r1, run: () => this.equalizeTableRows(note, R.r0, R.r1) },
        { label: 'table.clearCells', disabled: !R, run: () => this.clearTableCells(note) },
      ],
    };
  },

  redrawTableBar(note) {
    const bar = this.textColorBar;
    if (bar && bar.cells && bar.note === note && this.tableSelFor(note)) {
      this.showTextColorBar(note, null, 0, 0, null, { cells: bar.cells, table: this.tableBarInfo(note) });
    }
  },

  // ---- 칸 색 (note.table.fills[행][열] = '#RRGGBB' | null) ----
  //   여러 칸을 고르고 우클릭 → 서식 막대의 '칸 색' 줄, 한 칸은 우클릭 › 표 › 칸 색 바꾸기 (그 칸을 골라 같은 막대)
  //   칸 비우기(Delete)는 글만 — 색은 남김 (엑셀처럼). 바탕은 --cell-fill (table-note.css)
  applyTableFills(table, note) {
    const fills = note.table.fills;
    table.querySelectorAll('td').forEach(td => {
      const { r, c } = this.tableCellOf(td);
      const f = fills && fills[r] && fills[r][c];
      if (f) td.style.setProperty('--cell-fill', f);
      else td.style.removeProperty('--cell-fill');
      td.classList.toggle('filled', !!f);
    });
  },

  // 고른 칸의 색 — hex 가 없으면 뺌 (되돌리기 한 단계)
  setTableFill(note, hex) {
    const list = this.tableSelList(note);
    if (!list.length) return;
    const t = note.table;
    this.record();
    if (!t.fills) t.fills = t.rows.map(row => row.map(() => null));
    list.forEach(({ r, c }) => { t.fills[r][c] = hex || null; });
    if (!t.fills.some(row => row.some(Boolean))) delete t.fills;
    this.redrawTableKeepSel(note);
  },

  // 고른 칸이 모두 같은 색이면 그 색 (막대에 표시)
  tableSelFill(note) {
    const list = this.tableSelList(note);
    if (!list.length) return null;
    const f = note.table.fills;
    const first = f ? f[list[0].r][list[0].c] : null;
    return list.every(({ r, c }) => (f ? f[r][c] : null) === first) ? first : null;
  },

  // 우클릭 › 표 › 칸 색 바꾸기 — 누른 칸 하나를 골라 서식 막대를 그 칸 옆에
  openCellColor(note, r, c) {
    if (this.editingId !== note.id) this.startEditing(note);
    this.setTableSel(note, r, c, r, c);
    this.focusTableWrap(note);
    const el = document.getElementById(note.id);
    const ta = el && el.querySelector(`.table-cell[data-r="${r}"][data-c="${c}"]`);
    const box = ta ? ta.closest('td').getBoundingClientRect() : null;
    this.showTableRangeBar(note, box ? { x: box.right + 4, y: box.top } : null);
  },

  // ---- 칸 합치기 (note.table.merges = [{ r, c, rs, cs }] — 왼쪽 위 칸 + 행 · 열 수) ----
  //   여러 칸을 고르고 우클릭 › 표 줄의 '칸 합치기' — 글은 지우지 않고 왼쪽 위 칸에 줄을 바꿔 모음 (서식 · 칸 색은 왼쪽 위 것)
  //   '칸 나누기': 고른 칸의 합친 칸을 풂, 또는 합친 칸 우클릭 › 표 › 칸 나누기
  //   덮인 칸은 그리지 않음 (데이터에는 빈 칸으로 남음). 고르기는 합친 칸에 걸치면 합친 칸 전체로
  mergeAt(note, r, c) {
    const ms = note.table.merges;
    return ms ? ms.find(m => r >= m.r && r < m.r + m.rs && c >= m.c && c < m.c + m.cs) || null : null;
  },

  // 네모가 걸친 합친 칸까지 모두 들어가게 늘림
  expandToMerges(note, R) {
    const ms = note.table.merges || [];
    let grown = true;
    while (grown) {
      grown = false;
      ms.forEach(m => {
        if (m.r > R.r1 || m.r + m.rs - 1 < R.r0 || m.c > R.c1 || m.c + m.cs - 1 < R.c0) return;
        const next = {
          r0: Math.min(R.r0, m.r), r1: Math.max(R.r1, m.r + m.rs - 1),
          c0: Math.min(R.c0, m.c), c1: Math.max(R.c1, m.c + m.cs - 1),
        };
        if (next.r0 !== R.r0 || next.r1 !== R.r1 || next.c0 !== R.c0 || next.c1 !== R.c1) {
          R = next;
          grown = true;
        }
      });
    }
    return R;
  },

  rangeHasMerge(note, R) {
    return (note.table.merges || []).some(m => !(m.r > R.r1 || m.r + m.rs - 1 < R.r0 || m.c > R.c1 || m.c + m.cs - 1 < R.c0));
  },

  // 합칠 수 있는지 — 두 칸 이상이고, 이미 그대로 합친 칸 하나가 아닐 때
  canMergeTable(note, R) {
    if (R.r0 === R.r1 && R.c0 === R.c1) return false;
    const m = this.mergeAt(note, R.r0, R.c0);
    return !(m && m.r === R.r0 && m.c === R.c0 && m.rs === R.r1 - R.r0 + 1 && m.cs === R.c1 - R.c0 + 1);
  },

  mergeTableCells(note) {
    const sel = this.tableSelFor(note);
    if (!sel || sel.extra) return;                                  // 떨어진 칸은 합치지 않음
    const R = this.tableSelRect(sel);
    if (!this.canMergeTable(note, R)) return;
    const t = note.table;
    this.record();
    const texts = [];
    for (let r = R.r0; r <= R.r1; r++) for (let c = R.c0; c <= R.c1; c++) if (t.rows[r][c].trim()) texts.push(t.rows[r][c]);
    const anchorText = t.rows[R.r0][R.c0];
    const joined = texts.join('\n');
    for (let r = R.r0; r <= R.r1; r++) for (let c = R.c0; c <= R.c1; c++) {
      if (r === R.r0 && c === R.c0) continue;
      t.rows[r][c] = '';
      if (t.spans) t.spans[r][c] = null;
      if (t.fills) t.fills[r][c] = null;
    }
    t.rows[R.r0][R.c0] = joined;
    if (t.spans && !joined.startsWith(anchorText)) t.spans[R.r0][R.c0] = null;   // 글 자리가 달라졌으면 서식은 버림
    if (t.spans && !t.spans.some(row => row.some(Boolean))) delete t.spans;
    if (t.fills && !t.fills.some(row => row.some(Boolean))) delete t.fills;
    const inside = (m) => m.r >= R.r0 && m.r + m.rs - 1 <= R.r1 && m.c >= R.c0 && m.c + m.cs - 1 <= R.c1;
    t.merges = (t.merges || []).filter(m => !inside(m)).concat([{ r: R.r0, c: R.c0, rs: R.r1 - R.r0 + 1, cs: R.c1 - R.c0 + 1 }]);
    this.redrawTableKeepSel(note);
  },

  // 네모에 걸친 합친 칸을 모두 풂 (R 이 없으면 고른 칸)
  unmergeTableCells(note, R = null) {
    if (!R) {
      const sel = this.tableSelFor(note);
      if (!sel) return;
      R = this.tableSelRect(sel);
    }
    const t = note.table;
    if (!this.rangeHasMerge(note, R)) return;
    this.record();
    t.merges = t.merges.filter(m => m.r > R.r1 || m.r + m.rs - 1 < R.r0 || m.c > R.c1 || m.c + m.cs - 1 < R.c0);
    if (!t.merges.length) delete t.merges;
    this.redrawTableKeepSel(note);
  },

  // 행 · 열을 넣거나 뺄 때 합친 칸도 — 넣으면 뒤로 밀거나 (합친 칸 안이면) 늘리고, 빼면 당기거나 줄임
  shiftTableMerges(note, axis, at, delta) {
    const t = note.table;
    if (!t.merges) return;
    const [pos, len] = axis === 'row' ? ['r', 'rs'] : ['c', 'cs'];
    t.merges.forEach(m => {
      if (delta > 0) {
        if (at <= m[pos]) m[pos] += 1;
        else if (at < m[pos] + m[len]) m[len] += 1;
      } else if (at < m[pos]) m[pos] -= 1;
      else if (at < m[pos] + m[len]) m[len] -= 1;
    });
    t.merges = t.merges.filter(m => m.rs >= 1 && m.cs >= 1 && m.rs * m.cs >= 2);
    if (!t.merges.length) delete t.merges;
  },

  // 합친 칸의 왼쪽 위 행 · 열을 지우기 전 — 그 칸 글 · 서식 · 색을 다음 행 · 열로 옮김 (합친 칸 글이 사라지지 않게)
  moveMergeAnchors(note, axis, idx) {
    const t = note.table;
    (t.merges || []).forEach(m => {
      if (axis === 'row' ? !(m.r === idx && m.rs > 1) : !(m.c === idx && m.cs > 1)) return;
      const [r2, c2] = axis === 'row' ? [m.r + 1, m.c] : [m.r, m.c + 1];
      t.rows[r2][c2] = t.rows[m.r][m.c];
      if (t.spans) t.spans[r2][c2] = t.spans[m.r][m.c];
      if (t.fills) t.fills[r2][c2] = t.fills[m.r][m.c];
    });
  },

  // 연대표에 걸린 쪽지의 모습 (timeline.js) — 고칠 수 없는 표
  tableMirror(note) {
    const table = document.createElement('table');
    table.className = 'note-table';
    table.style.setProperty('--cols', note.table.rows[0].length);
    note.table.rows.forEach((row, r) => {
      const tr = table.insertRow();
      row.forEach((text, c) => {
        const m = this.mergeAt(note, r, c);
        if (m && (m.r !== r || m.c !== c)) return;
        const td = tr.insertCell();
        td.dataset.r = r;
        td.dataset.c = c;
        if (m) {
          td.rowSpan = m.rs;
          td.colSpan = m.cs;
        }
        const cell = document.createElement('div');
        cell.className = 'table-cell';
        cell.textContent = text;
        td.appendChild(cell);
      });
    });
    this.markTableEdges(table, note);
    this.applyTableSizes(table, note);
    this.applyTableFills(table, note);
    const wrap = document.createElement('div');
    wrap.className = 'note-table-wrap';
    wrap.appendChild(table);
    return wrap;
  },
};
