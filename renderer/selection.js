// 여러 개 선택 — 쪽지 · 사진 · 파일 아이콘 · 파일 묶음을 한꺼번에 고르고 · 옮기고 · 묶고 · 지우기
//   고르기: Ctrl · Shift 를 누른 채 누르면 하나씩 더하거나 빼기
//           Ctrl · Shift 를 누른 채 빈 곳을 끌면 네모에 걸친 것 모두 (그냥 끌면 예전처럼 화면 이동) · Ctrl+A 모두
//   고른 것 가운데 하나를 끌면 모두 함께 옮겨짐 — 판에 붙은 쪽지 · 고정한 것 · 묶음 안 파일(묶음이 옮김)은 제자리
//   파일을 여럿 끌어 파일 묶음 위에 놓으면 한꺼번에 들어감 (groups.js settleFileInGroup)
//   고른 것 위에서 우클릭: 새 묶음으로 묶기(Ctrl+G) · 묶음에 넣기 › · 스타일 변경 › (쪽지) · 틀 바꾸기 › (사진) · 고정 · 잠금 걸기 / 풀기
//     · 연결선으로 잇기(Ctrl+L) · 지우기 · 선택 해제
//   고정 · 잠근 것도 Ctrl · Shift + 누르기로는 더해 고를 수 있음 (한꺼번에 풀려고) — 네모로 고르기 · Ctrl+A 에는 안 딸려 옴.
//     여럿 가운데 고정 · 잠근 것은 떠오르지 않고 파란 테두리만 (.picked — styles.css)
//   Delete: 고른 쪽지 · 사진 지우기, 고른 묶음은 풀기, 바탕화면 파일은 휴지통으로 · 끌어온 파일은 아이콘만 빼기
//     (되돌리기 한 번에 모두 — 휴지통으로 보낸 파일은 휴지통에서 되살림. 파일이 둘 이상이면 먼저 물어봄). Esc: 선택 풀기
//   this.selection (Set) 이 고른 것 전부. 예전 코드의 this.selectedId 는 '마지막으로 고른 것' (app.js)
// (InfiniteCanvas 에 붙는 메서드 모음 — renderer/app.js 에서 합쳐짐)
import { t } from './i18n.js';
import { IS_MAC } from './constants.js';

const MARQUEE_MIN = 3;                              // 이보다 작게 끌면 네모로 고르지 않음 (그냥 누르기)

export const selectionMethods = {
  // 여러 개를 고른 상태에서 그중 하나인지
  multiSelected(id) {
    return this.selection.size > 1 && this.selection.has(id);
  },

  // 누를 때 (mousedown) — 반환: 이어서 끌기를 시작해도 되는지
  //   Ctrl · Shift + 왼쪽 누르기: 더하거나 빼기 (뺐으면 끌지 않음)
  //   이미 고른 것 중 하나: 그대로 둠 (모두 함께 끌 수 있게) — 끌지 않고 떼면 그것 하나만 고름 (drag.js)
  //   그 밖: 그것 하나만. eligible = false: 더하기 없이 그것 하나만
  pressSelect(e, id, eligible = true) {
    this.narrowTo = null;
    // Ctrl + Alt 는 맞춰 붙이며 끌기 (align.js) — 여러 개 고르기가 아님
    const adding = e.button === 0 && ((e.ctrlKey && !e.altKey) || e.shiftKey || (IS_MAC && e.metaKey));
    if (adding && eligible) {
      if (this.selection.has(id)) {
        this.selection.delete(id);
        this.updateSelection();
        return false;
      }
      this.selection.add(id);
      this.updateSelection();
      return true;
    }
    if (this.multiSelected(id)) {
      if (e.button === 0) this.narrowTo = id;
      return true;
    }
    this.selectItem(id);
    return true;
  },

  // 그냥 누르기 — 왼쪽 단추, Ctrl · Shift(여러 개 고르기) 없이, 끌거나 화면을 옮긴 뒤가 아님 (끈 뒤의 클릭은 app.js 가 이미 막음)
  isPlainClick(e) {
    if (e.button !== 0 || this.justPannedBoard) return false;
    return !((e.ctrlKey && !e.altKey) || e.shiftKey || (IS_MAC && e.metaKey));
  },

  // 접힌 것을 누르기로 막 펼침 — 이어서 오는 두 번 누르기가 다시 접지 않게 (groups.js)
  markUnfolded(id) {
    this.unfoldedAt = { id, at: Date.now() };
  },
  justUnfolded(id) {
    return !!(this.unfoldedAt && this.unfoldedAt.id === id && Date.now() - this.unfoldedAt.at < 600);
  },

  // 우클릭: 이미 고른 것 중 하나면 그대로 (여러 개 메뉴), 아니면 그것만
  ensureSelected(id) {
    if (!this.selection.has(id)) this.selectItem(id);
  },

  // 오브젝트와 무엇을 하든 (글 고치기 · 체크 · 묶음 펼치기 · 영상 · 링크 단추 · 판 단추 …) 그것을 고름 — 고르면 맨 앞으로 (styles/boards.css)
  //   문서 전체의 누르기를 먼저 받아서 (app.js, 잡기 단계) 오브젝트마다 따로 막아 둔 단추 · 칸도 빠짐없이
  //   Ctrl · Shift (여러 개 고르기) · 이미 고른 것 (여러 개 함께 끌기) · 연결선 잇는 중은 원래대로 (pressSelect · links.js)
  selectOnInteract(e) {
    if ((e.ctrlKey && !e.altKey) || e.shiftKey || (IS_MAC && e.metaKey) || this.linking) return;
    const el = e.target && e.target.closest
      && e.target.closest('#ui-layer .sticky-note, #ui-layer .canvas-photo, #ui-layer .file-icon, #ui-layer .board');
    if (!el || !el.id || this.selection.has(el.id)) return;
    if (!this.itemById(el.id) && !this.boards.some(b => b.id === el.id)) return;    // 캘린더 · 연대표 판도
    this.selectItem(el.id);
  },

  // 반환: 풀 것이 있었는지 (Esc 가 씀)
  clearSelection() {
    if (!this.selection.size) return false;
    this.selection.clear();
    this.updateSelection();
    return true;
  },

  // id → { kind, item } (판 가운데는 파일 묶음만 고를 수 있음)
  itemById(id) {
    const note = this.notes.find(n => n.id === id);
    if (note) return { kind: 'note', item: note };
    const photo = this.photos.find(p => p.id === id);
    if (photo) return { kind: 'photo', item: photo };
    const file = this.files.find(f => f.id === id);
    if (file) return { kind: 'file', item: file };
    const group = this.boards.find(b => b.id === id && b.kind === 'group');
    if (group) return { kind: 'board', item: group };
    return null;
  },

  selectedEntries() {
    return [...this.selection].map(id => this.itemById(id)).filter(Boolean);
  },

  // 함께 옮길 수 있는 것 — 판에 붙은 쪽지 · 고정한 것 · 잠근 파일 · 묶음 안 파일(묶음이 옮김) · 잠근 묶음은 제자리
  movableEntry(kind, item) {
    if (kind === 'note') return !item.pinned && !item.boardId;
    if (kind === 'photo') return !item.pinned;
    if (kind === 'file') return !item.pinned && !this.fileGroup(item);
    if (kind === 'board') return item.kind === 'group' && !item.pinned;
    return false;
  },

  // 끌기 시작 (drag.js startItemDrag): 여럿을 골랐고 잡은 것이 옮길 수 있으면, 나머지도 같은 만큼 따라오게
  //   고른 캘린더 · 연대표도 (붙은 쪽지는 판을 따라감 — drag.js updateItemPosition)
  followersFor(kind, item) {
    if (!this.multiSelected(item.id) || !this.canCarry(kind, item)) return [];
    return [...this.selection]
      .map(id => this.layerEntryById(id))                       // 캘린더 · 연대표도 찾음 (layer-order.js)
      .filter(en => en && en.item !== item && this.canCarry(en.kind, en.item))
      .map(en => ({ ...en, x0: en.item.x, y0: en.item.y }));
  },

  // 여럿을 함께 끌 때 옮길 수 있는 것 — movableEntry + 잠그지 않은 캘린더 · 연대표
  //   (정렬 › 은 여전히 movableEntry 만 — 큰 판까지 줄 맞추면 배치가 흐트러져서)
  canCarry(kind, item) {
    return this.movableEntry(kind, item) || (kind === 'board' && item.kind !== 'group' && !item.pinned);
  },

  // Ctrl+A — 보이는 것 모두 (다른 달에 붙어 숨은 쪽지 · 접은 묶음 속 파일 · 고정한 것 빼고)
  selectAll() {
    this.selection.clear();
    this.notes.forEach(n => { if (!n.pinned && !this.noteBoardState(n).hidden) this.selection.add(n.id); });
    this.photos.forEach(p => { if (!p.pinned) this.selection.add(p.id); });
    this.files.forEach(f => {
      const slot = this.fileSlot(f);
      if (!(slot && slot.hidden)) this.selection.add(f.id);
    });
    this.fileGroups().forEach(g => { if (!g.pinned) this.selection.add(g.id); });
    this.dropFilesOfSelectedGroups(this.selection);
    this.updateSelection();
  },

  // ---- 네모로 고르기 (Ctrl · Shift + 빈 곳 끌기, view.js) ----
  startMarquee(e) {
    e.preventDefault();
    // Shift + 끌기: 네모에 든 것만 새로 고름 (먼저 고른 것은 풂). Ctrl + 끌기: 먼저 고른 것에 더해 감 (윈도우 탐색기처럼)
    const base = e.ctrlKey || (IS_MAC && e.metaKey) ? new Set(this.selection) : new Set();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const box = document.createElement('div');
    box.id = 'marquee';
    document.body.appendChild(box);
    let last = null;
    let frame = null;
    const apply = () => {
      frame = null;
      if (!last || Math.hypot(last.x - x0, last.y - y0) < MARQUEE_MIN) return;
      const left = Math.min(x0, last.x);
      const top = Math.min(y0, last.y);
      const width = Math.abs(last.x - x0);
      const height = Math.abs(last.y - y0);
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, display: 'block' });
      const rect = { x: (left - this.panX) / this.zoom, y: (top - this.panY) / this.zoom, width: width / this.zoom, height: height / this.zoom };
      this.selection.clear();
      base.forEach(id => this.selection.add(id));
      this.itemsInRect(rect).forEach(id => this.selection.add(id));
      this.updateSelection();
    };
    const move = (ev) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (frame) cancelAnimationFrame(frame);
      apply();
      box.remove();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  },

  // 네모(월드 좌표)에 든 것 — 쪽지 · 사진 · 파일은 조금이라도 걸치면 (윈도우 바탕화면처럼),
  //   판(파일 묶음 · 캘린더 · 연대표)은 크니까 네모 안에 다 들어와야 (옆 것을 고르다 판까지 딸려 오지 않게)
  itemsInRect(r) {
    const touches = (b) => b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y;
    const inside = (b) => b.x >= r.x && b.y >= r.y && b.x + b.width <= r.x + r.width && b.y + b.height <= r.y + r.height;
    const ids = [];
    this.notes.forEach(n => { if (!n.pinned && !this.noteBoardState(n).hidden && touches(this.itemRect('note', n))) ids.push(n.id); });
    this.photos.forEach(p => { if (!p.pinned && touches(this.itemRect('photo', p))) ids.push(p.id); });
    this.files.forEach(f => {
      const slot = this.fileSlot(f);
      if (!(slot && slot.hidden) && touches(this.itemRect('file', f))) ids.push(f.id);
    });
    this.boards.forEach(b => { if (!b.pinned && inside(this.itemRect('board', b))) ids.push(b.id); });
    const set = new Set(ids);
    this.dropFilesOfSelectedGroups(set);
    return [...set];
  },

  // 묶음을 골랐으면 그 안의 파일은 따로 고르지 않음 (묶음과 함께 움직이니 — 파일마다 파란 칸이 생기지 않게)
  dropFilesOfSelectedGroups(set) {
    this.files.forEach(f => {
      const g = this.fileGroup(f);
      if (g && set.has(g.id)) set.delete(f.id);
    });
  },

  // ---- 여러 개 메뉴 (고른 것 위에서 우클릭 — 파일이면 윈도우 메뉴 위에 붙음, menus.js) ----
  openSelectionMenu(x, y) {
    this.openContextMenu(this.selectionMenuItems(), x, y);
  },

  // 고른 것 가운데 고정 · 잠글 수 있는 것 — 쪽지 · 사진 · 파일 · 파일 묶음 · 캘린더 · 연대표
  lockableSelection() {
    return [...this.selection].map(id => this.layerEntryById(id)).filter(Boolean);
  },

  // 고른 것을 한꺼번에 고정 · 잠금 / 풀기 — 되돌리기 한 번에 모두
  setSelectionPinned(on) {
    const targets = this.lockableSelection().filter(en => !!en.item.pinned !== on);
    if (!targets.length) return;
    // 보이는 순서대로 (잠글 때는 아래 것부터, 풀 때는 위 것부터) — 하나씩 맨 위 · 맨 뒤로 가도 서로의 순서가 그대로 (layer-order.js restackLock)
    const layer = (en) => {
      const el = document.getElementById(en.item.id);
      return el ? parseInt(getComputedStyle(el).zIndex, 10) || 0 : 0;
    };
    const layers = new Map(targets.map(en => [en, layer(en)]));
    targets.sort((a, b) => (on ? 1 : -1) * (layers.get(a) - layers.get(b)));
    this.record();
    this.batching = true;                                    // 안에서 부르는 record() 는 건너뜀 (history.js)
    try {
      targets.forEach(en => {
        if (en.kind === 'note') this.togglePin(en.item);
        else if (en.kind === 'photo') this.togglePhotoPin(en.item);
        else if (en.kind === 'file') this.toggleFileLock(en.item);
        else this.toggleBoardLock(en.item);
      });
    } finally {
      this.batching = false;
    }
    this.updateSelection();                                  // 고정한 것은 떠오르지 않고 파란 테두리로
  },

  // Ctrl + Shift + L — 고른 것 가운데 하나라도 안 잠겼으면 모두 잠그고, 다 잠겼으면 모두 풂 (되돌리기 한 번)
  //   고정한 쪽지 · 사진은 고른 표시가 없어서 알림으로 알려 줌
  toggleSelectionLock() {
    const lockable = this.lockableSelection();
    if (!lockable.length) return false;
    const on = lockable.some(en => !en.item.pinned);
    const n = lockable.filter(en => !!en.item.pinned !== on).length;
    this.setSelectionPinned(on);
    this.showToast(t(on ? 'toast.locked' : 'toast.unlocked', { n }));
    return true;
  },

  selectionMenuItems() {
    const entries = this.selectedEntries();
    const files = entries.filter(en => en.kind === 'file' && !en.item.pinned).map(en => en.item);   // 잠근 파일은 묶음 · 쪽지로 바꾸기에서 빠짐
    const notes = entries.filter(en => en.kind === 'note').map(en => en.item);
    const photos = entries.filter(en => en.kind === 'photo').map(en => en.item);
    const lockable = this.lockableSelection();
    const unlocked = lockable.filter(en => !en.item.pinned).length;
    const removable = entries.filter(en => (en.kind === 'note' || en.kind === 'photo') && !en.item.pinned);
    const groups = this.fileGroups();                       // 잠근 묶음에도 넣을 수 있음 (groups.js)
    const items = [];
    if (files.length) {
      items.push({ icon: 'add-group.svg', label: t('menu.groupSelected', { n: files.length }), action: () => this.groupSelectedFiles() });
      if (groups.length) {
        items.push({
          icon: 'add-group.svg', label: t('menu.putInGroup'), arrow: true,
          submenu: groups.map(g => ({ label: this.groupLabel(g), action: () => this.moveFilesToGroup(files, g) })),
        });
      }
      items.push(...this.fileMediaMenuItems(files));      // 고른 사진 · 영상 파일을 쪽지로 (file-media.js)
    }
    // 한꺼번에 스타일 — 쪽지: 스타일 창 (색 · 글자 색 · 글꼴 · 크기 · 정렬) / 사진 · 영상: 틀 고르는 창. 누르는 즉시 고른 것 모두에
    if (notes.length) items.push({ icon: 'palette.svg', label: t('menu.styleSelected', { n: notes.length }), styleFor: notes, arrow: true });
    if (photos.length) {
      items.push({ icon: 'palette.svg', label: t('menu.frameSelected', { n: photos.length }), arrow: true, panel: (menu, row) => this.openFramePanel(menu, row, photos) });
    }
    // 한꺼번에 고정 · 잠금 / 풀기 — 섞여 있으면 두 줄 다
    //   단축키 Ctrl + Shift + L 은 하나라도 안 잠겼으면 잠그기 쪽 (toggleSelectionLock)
    if (unlocked) items.push({ icon: 'pin.svg', label: t('menu.pinSelected', { n: unlocked }), key: this.shortcutHint('lock'), action: () => this.setSelectionPinned(true) });
    if (lockable.length - unlocked) {
      items.push({ icon: 'pin.svg', label: t('menu.unpinSelected', { n: lockable.length - unlocked }), key: unlocked ? '' : this.shortcutHint('lock'), action: () => this.setSelectionPinned(false) });
    }
    const linkable = [...this.selection].filter(id => this.linkEntry(id)).length;   // 캘린더 · 연대표도 (links.js)
    const among = this.linksAmongSelection().length;        // 고른 것끼리 이미 이은 선
    if (linkable > 1) {                                     // 처음 고른 것에 나머지를 잇기
      items.push({ icon: 'menu-connect.svg', label: t('menu.connectSelected', { n: linkable }), key: among ? '' : this.shortcutHint('connect'), action: () => this.connectSelection() });
    }
    if (among) {                                            // 고른 것끼리 이은 선 끊기 — 이어져 있으면 Ctrl+L 이 이쪽
      items.push({ icon: 'menu-disconnect.svg', label: t('menu.disconnectSelected', { n: among }), key: this.shortcutHint('connect'), action: () => this.disconnectSelection() });
    }
    items.push(...this.alignMenuItems());                   // 정렬 › (align.js)
    items.push(...this.layerMenuItems());                   // 순서 › (layer-order.js)
    if (removable.length) {
      if (items.length) items.push({ separator: true });
      items.push({ icon: 'trash.svg', label: t('menu.deleteSelected', { n: removable.length }), danger: true, action: () => this.deleteSelection() });
    }
    if (items.length) items.push({ separator: true });
    items.push({ icon: 'close.svg', label: t('menu.clearSelection', { n: entries.length }), action: () => this.clearSelection() });
    return items;
  },

  // 고른 파일들로 새 묶음 (Ctrl+G · 여러 개 메뉴) — 잠근 파일은 제자리
  groupSelectedFiles() {
    const files = this.selectedEntries().filter(en => en.kind === 'file' && !en.item.pinned).map(en => en.item);
    if (!files.length) return false;
    this.newGroupWithFiles(files);
    return true;
  },

  // 고른 쪽지 · 사진 지우기 — 되돌리기 한 번에 모두 돌아옴
  //   Delete 키 (keyboard.js): 고른 판도 (includeBoards — 파일 묶음은 풀고, 캘린더 · 연대표는 지움. 붙은 쪽지는 그 자리에 남음)
  //     파일도 (includeFiles — 윈도우 바탕화면처럼)
  //     바탕화면 파일은 휴지통으로 (Ctrl+Z 면 휴지통에서 되살림 — history.js), 끌어온 파일은 아이콘만 빼기
  //     잠근 묶음 속 파일은 그대로. 파일이 둘 이상이면 먼저 물어봄 (Ctrl+A 뒤 잘못 눌러 바탕화면이 통째로 비지 않게)
  deleteSelection({ includeBoards = false, includeFiles = false } = {}) {
    const entries = this.selectedEntries();
    const notes = entries.filter(en => en.kind === 'note' && !en.item.pinned);
    const photos = entries.filter(en => en.kind === 'photo' && !en.item.pinned);
    const boards = includeBoards                                // 판은 고른 id 로 바로 (itemById 는 파일 묶음만 — 캘린더 · 연대표는 잇기 · 정렬 대상이 아님)
      ? [...this.selection].map(id => this.boards.find(b => b.id === id)).filter(b => b && !b.pinned)
      : [];
    const groups = boards.filter(b => b.kind === 'group');
    const others = boards.filter(b => b.kind !== 'group');
    const files = includeFiles ? entries.filter(en => en.kind === 'file' && !this.fileLocked(en.item)) : [];
    const trash = files.filter(en => en.item.source === 'desktop');
    const icons = files.filter(en => en.item.source !== 'desktop');
    if (!notes.length && !photos.length && !boards.length && !files.length) return false;
    const run = () => {
      this.record();                                           // 한 단계 — 휴지통으로 보낸 파일도 Ctrl+Z 로 되살림
      const undoEntry = this.undoStack[this.undoStack.length - 1];
      this.batching = true;                                    // 안에서 부르는 record() 는 건너뜀 (history.js)
      try {
        notes.forEach(en => this.deleteNote(en.item.id));
        photos.forEach(en => this.deletePhoto(en.item.id));
        groups.forEach(g => this.ungroup(g));
        others.forEach(b => this.deleteBoard(b));
        icons.forEach(en => this.deleteFile(en.item.id));
      } finally {
        this.batching = false;
      }
      if (trash.length) this.trashDesktopFiles(trash.map(en => en.item), { undoEntry });
      this.clearSelection();
    };
    if (files.length < 2) {
      run();
      return true;
    }
    const at = this.lastMouse || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.openContextMenu([
      { icon: 'trash.svg', label: t('confirm.deleteFiles', { n: files.length }), danger: true, action: run },
      { icon: 'close.svg', label: t('quit.cancel'), action: () => {} },
    ], at.x, at.y);
    return true;
  },
};
