// Executed only by the Windows smoke test inside the bundled WebView2 renderer.
(async () => {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const find = selector => document.querySelector(selector);
  async function wait(selector, check = () => true) {
    const deadline = Date.now() + (selector === '.mini-play-btn.running' ? 15000 : 6000);
    while (Date.now() < deadline) {
      const el = find(selector);
      if (el && check(el)) return el;
      await delay(30);
    }
    throw new Error('Timed out waiting for ' + selector);
  }
  const click = async selector => (await wait(selector)).click();
  async function setField(selector, value) {
    const el = await wait(selector);
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
    descriptor.set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    return el;
  }
  async function submit(selector, value) {
    const input = await setField(selector, value);
    await delay(30);
    input.form.requestSubmit();
  }
  const point = (el, fraction = .5) => {
    const rect = el.getBoundingClientRect();
    return {x:rect.left+rect.width/2,y:rect.top+rect.height*fraction};
  };
  const mouse = (type, at, button = 'left') => {
    window.ipc.postMessage('smoke:mouse:'+JSON.stringify({
      type,...at,button,buttons:type==='mouseReleased'?0:(button==='right'?2:1),clickCount:type==='mouseMoved'?0:1,
    }));
  };
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  // HTMLElement.click() skips the mousedown which dismisses an open popover.
  async function mouseClick(selector, xFraction = .5) {
    const button = await wait(selector);
    const rect = button.getBoundingClientRect();
    const at = {x:rect.left+rect.width*xFraction, y:rect.top+rect.height/2};
    assert(button.contains(document.elementFromPoint(at.x, at.y)), 'Obscured button: ' + button.className);
    let clicked = false;
    button.addEventListener('click', () => { clicked = true; }, {once:true});
    mouse('mousePressed', at);
    mouse('mouseReleased', at);
    await wait(selector, () => clicked);
  }
  async function checkTagToggle(selector) {
    await mouseClick(selector);
    await wait('.picker-input');
    await mouseClick(selector);
    assert(!find('.picker-input'), 'Second click reopened ' + selector);
  }
  async function contextMenu(selector) {
    const target = await wait(selector);
    const at = point(target);
    assert(target.contains(document.elementFromPoint(at.x, at.y)), 'Obscured context target '+selector);
    mouse('mousePressed',at,'right');
    mouse('mouseReleased',at,'right');
    return wait('.action-menu');
  }
  const fail = error => window.ipc.postMessage('smoke-error: ' + error);
  window.addEventListener('error', event => fail(event.message));
  window.addEventListener('unhandledrejection', event => fail(event.reason));
  try {
    if (location.search.includes('mini-drawer')) {
      const grip = await wait('.mini-popup-card.is-open .mini-grip');
      await Promise.all(find('.mini-popup-card').getAnimations().map(animation => animation.finished));
      const rows = document.querySelectorAll('.mini-queue-row');
      assert(rows.length === 2, 'Expected two queued tasks');
      const idle = [...rows].find(row => !row.matches(':hover, :focus-within'));
      const actions = idle.querySelector('.mini-queue-actions');
      const title = idle.querySelector('.mini-queue-title');
      const height = idle.offsetHeight;
      const left = title.offsetLeft;
      const width = title.offsetWidth;
      if (!matchMedia('(hover: none) and (pointer: coarse)').matches) {
        assert(getComputedStyle(actions).pointerEvents === 'none' && getComputedStyle(actions).opacity === '0',
          'Idle controls must be hidden and let clicks reach the task');
        title.focus();
        await wait('.mini-queue-row:focus-within .mini-queue-actions', el => getComputedStyle(el).opacity === '1');
        assert(getComputedStyle(actions).pointerEvents === 'auto' && title.offsetWidth < width,
          'Revealed controls must be clickable and have their own space');
        assert(idle.offsetHeight === height && title.offsetLeft === left,
          'Revealing actions must not shift the task or change row height');
        title.blur();
      }
      const last = rows[1].querySelector('.mini-queue-title').textContent;
      const pointer = (target, name, y) => target.dispatchEvent(new PointerEvent(name, {
        bubbles: true, pointerId: 1, clientY: y, clientX: 12, button: 0,
      }));
      const dragTitle = rows[0].querySelector('.mini-queue-title');
      const firstTop = rows[0].getBoundingClientRect().top;
      const start = dragTitle.getBoundingClientRect().top;
      const end = rows[1].getBoundingClientRect().bottom;
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      pointer(dragTitle, 'pointerdown', start);
      await delay(30);
      pointer(window, 'pointermove', start + 10);
      await wait('.mini-queue-row[data-dragging=true]');
      const moved = rows[0].getBoundingClientRect().top - firstTop;
      assert(moved > 6 && moved < 14, 'Lifted task must follow the pointer before crossing a row');
      pointer(window, 'pointermove', end);
      await wait('.mini-queue-slot[data-target=true]', el => el.offsetTop > rows[1].parentElement.offsetTop);
      const sliding = el => el.getAnimations().some(a => a.id === 'queue-slide');
      assert(sliding(rows[1]) !== reduceMotion, 'Neighbor motion must follow the system preference');
      assert(grip.getBoundingClientRect().left < rows[0].querySelector('.mini-queue-title').getBoundingClientRect().left, 'Grip must be on the left');
      assert(getComputedStyle(grip).pointerEvents === 'auto', 'Drag handle disappeared mid-drag');
      pointer(window, 'pointerup', end);
      await wait('.mini-queue-title', el => el.textContent === last && !find('[data-dragging=true]'));
      dragTitle.dispatchEvent(new MouseEvent('click', {bubbles:true,detail:1}));
      await wait('.mini-queue-row', () => !sliding(rows[0]) && !sliding(rows[1]));
      assert(!find('.mini-queue-slot[data-target=true]') && !rows[0].style.translate, 'Drop left a stale gap or offset');
      assert(Math.abs(rows[1].getBoundingClientRect().top - firstTop) < 1, 'Neighbor did not settle into place');
      find('.mini-queue-title').focus();
      await click('.mini-focus-btn');
      return;
    }

    const switcher = await wait('button.project-select');
    const press = (el,key) => el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    await mouseClick('.project-select');
    const inbox = await wait('.project-options [aria-current=true]', el=>el===document.activeElement);
    assert(inbox.value==='' && find('.project-links'), 'Missing Inbox or library shortcuts');
    await mouseClick('.project-select');
    assert(!find('.project-menu'), 'Second click reopened project switcher');
    press(switcher,'ArrowDown');
    const selectedProject = await wait('.project-options [aria-current=true]', el=>el===document.activeElement);
    press(selectedProject,'End');
    assert(document.activeElement===find('.project-links [aria-label="Notes"]'), 'Cannot reach Notes by keyboard');
    press(document.activeElement,'Escape');
    await wait('.project-select[aria-expanded=false]',el=>el===document.activeElement);
    await mouseClick('.project-select');
    await wait('.project-menu');
    await mouseClick('.command-input',.95);
    assert(!find('.project-menu'), 'Outside click left project switcher open');
    const field = await setField('.command-input','Text actions');
    await contextMenu('.command-input');
    await click('.action-menu button:last-child');
    await wait('.command-input',el=>el.selectionStart===0 && el.selectionEnd===field.value.length);
    await setField('.command-input','');
    const tag = await wait('.project-tag-btn .tag-text');
    assert(tag.clientWidth > 0 && tag.scrollHeight <= tag.clientHeight && getComputedStyle(tag).whiteSpace === 'nowrap', 'Long tag wrapped');
    const filters = await wait('.project-filter-strip');
    const checkFilters = () => {
      const chips = [...filters.querySelectorAll('.chip')];
      assert(chips.length === 4 && chips.every(chip => chip.offsetTop === chips[0].offsetTop), 'List filters wrapped');
      assert(filters.scrollWidth <= filters.clientWidth + 1, 'List filters overflowed the checklist');
    };
    checkFilters();
    await click('.list-more');
    await click('.list-options button:first-child');
    await wait('.project-filter-strip .active .tag-text', el => el.textContent === 'Unsorted');
    checkFilters();
    assert(!find('.task-row-item'), 'Unsorted included tagged tasks');
    await click('.list-more');
    await click('.list-options button:last-child');
    await wait('.project-filter-strip .active .tag-text', el => el.textContent === 'admin');
    await click('.list-more');
    await wait('.list-options button:last-child', el => el === document.activeElement);
    await click('.list-menu .list-create');
    const createList = await wait('[aria-label="New list"]');
    createList.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    await wait('.list-more', el => document.activeElement === el);
    await click('.project-filter-strip .chip:first-child');
    const step = await wait('.inline-substeps-tree');
    assert(getComputedStyle(step).borderLeftWidth === '0px', 'Unexpected left rule on task steps');
    await click('.inline-substep-text');
    const rename = await setField('.step-rename', 'Check the board');
    rename.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await wait('.inline-substep-text', el => el.textContent==='Check the board');
    assert(!find('.inline-substep-item.done'), 'Renaming completed a step');
    await click('.inline-substep-item .substep-check');
    await wait('.inline-substep-item.done');
    await click('.inline-substep-item .substep-check');
    await wait('.inline-substep-item:not(.done)');
    await checkTagToggle('.project-tag-btn');
    await click('.project-tag-btn');
    await wait('.picker-input');
    await mouseClick('.command-input');
    assert(!find('.picker-input'), 'Outside click left tag picker open');
    await click('.project-tag-btn');
    await wait('.picker-input');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await click('[title="Unpin priority"]');
    await wait('.task-row-item:first-child [title="Star as priority"]');
    await click('.task-row-item:first-child [title="Star as priority"]');
    await wait('[title="Unpin priority"]');
    const taskMenu=await contextMenu('.task-name');
    assert(taskMenu.textContent.includes('Edit task'), 'Missing task actions');
    press(document.activeElement,'ArrowDown');
    await wait('.action-menu button:nth-child(2)',el=>el===document.activeElement);
    await click('.action-menu button:first-child');
    await checkTagToggle('.editor-props-row .editor-prop-chip');
    await click('.substep-text');
    const editing = await setField('.step-rename','Scrap this');
    editing.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    await wait('.substep-text',el=>el.textContent==='Check the board');
    const notes=await setField('.editor-notes-pad', '**Release notes**\n\n![private](https://example.invalid/pixel)\n\n<script>throw 1</script>');
    notes.focus(); notes.blur();
    await click('.note-toolbar button');
    await wait('.note-preview strong',el=>el.textContent==='Release notes');
    assert(!find('.note-preview img,.note-preview script'), 'Unsafe Markdown preview');
    const props = find('.editor-props-row');
    assert(props.offsetLeft===find('.editor-steps-section').offsetLeft && getComputedStyle(props).paddingLeft==='0px','Properties and steps are misaligned');
    await click('[aria-label="Repeat schedule"]');
    await click('.repeat-presets button:nth-child(3)');
    await wait('.repeat-days button[aria-pressed=true]');
    await click('.editor-footer-actions .btn-primary');
    await wait('.daily-pill');
    await click('.focus-strip-trigger');
    const option=await wait('.focus-switcher-popover .picker-option');
    assert(!find('.focus-switcher-popover .ac-hint'), 'Unexpected focus picker heading');
    const focusTitles=document.querySelectorAll('.focus-switcher-title');
    assert(focusTitles[0].offsetLeft===focusTitles[1].offsetLeft && getComputedStyle(option.querySelector('.p-dot')).borderLeftWidth!=='0px','General focus marker or alignment missing');
    option.focus();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'End'}));
    assert(document.activeElement===find('.focus-switcher-popover .picker-option:last-child'),'Focus menu did not move to last task');
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    await wait('.focus-strip-trigger[aria-expanded=false]');

    await click('[title="Maximize window"]');
    const longTag=await wait('.board-tag[title="Long project with spaces"] span:nth-child(2)');
    assert(longTag.scrollHeight<=longTag.clientHeight && getComputedStyle(longTag).whiteSpace==='nowrap','Board tag wrapped');
    await contextMenu('.board-name');
    press(document.activeElement,'Escape');
    await wait('.board-tag',()=>!find('.action-menu'));
    assert(!find('.board-lift'),'Right click dragged a card');
    await checkTagToggle('.board-tag');
    await click('.board-tag');
    const picker = await wait('.picker-input');
    picker.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    await wait('.board-tag',el=>el.getAttribute('aria-expanded')==='false'&&!find('.picker-input'));
    assert(!find('.project-library'),'Escape closed the board with its picker');
    await click('.board-column:nth-child(2) .board-focus');
    await click('.board-focus[aria-pressed=true]');
    await wait('.board-column:nth-child(2) .board-focus[aria-pressed=false]');
    await click('.workspace-nav button:nth-child(2)');
    await setField('[aria-label="Search notes"]','missing note 42');
    await wait('.library-empty');
    await setField('[aria-label="Search notes"]','release notes');
    await click('.note-card');
    await wait('.editor-notes-pad');
    await click('.editor-footer-actions .btn-primary');
    await click('.workspace-nav button:first-child');
    await setField('[aria-label="Search projects"]','inbox');
    await wait('.folder-card');
    await setField('[aria-label="Search projects"]','');
    await submit('[aria-label="New project"]', 'Launch');
    await wait('.board h1',el=>el.textContent==='Launch');
    assert(!find('.board-new [role=status]'),'Empty list name cannot be a duplicate');
    await submit('[aria-label="New list"]', 'In review');
    await submit('.board-column:nth-child(2) [aria-label="New task"]', 'Publish notes');
    await wait('.board-column:nth-child(2) .board-name');
    await click('.board-tag');
    await click('.picker-clear-btn');
    await wait('.board-column:first-child .board-name');
    await click('.board-tag');
    const tagSearch=await setField('.picker-input','review');
    await wait('.picker-option .tag-text',el=>el.textContent==='In review');
    tagSearch.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await wait('.board-column:nth-child(2) .board-name');
    // Drive WebView2's input pipeline, including hit testing and native pointer capture.
    async function dragCard(from, to, cancel = false) {
      const title = await wait(from);
      const start = point(title);
      const end = point(await wait(to));
      assert(document.elementFromPoint(start.x,start.y)===title,'Title is not under the pointer');
      const ready=new Promise(resolve=>title.addEventListener('pointerdown',resolve,{once:true}));
      mouse('mousePressed', start);
      await ready;
      mouse('mouseMoved', {x:start.x+12,y:start.y});
      await wait('.board-lift');
      mouse('mouseMoved', end);
      await wait(to + '[data-over]');
      if (cancel) {
        title.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true,cancelable:true}));
      }
      const up=new Promise(resolve=>window.addEventListener('pointerup',resolve,{once:true}));
      mouse('mouseReleased', end);
      await up;
      await wait('.board-lists', () => !find('.board-lift,.board-column[data-over]'));
      assert(!find('.board-editor'),'A drag should not open the editor');
    }
    const firstList = '.board-column:first-child';
    const secondList = '.board-column:nth-child(2)';
    await dragCard(secondList+' .board-name',firstList,true);
    await wait(secondList+' .board-name');
    await dragCard(secondList+' .board-name',firstList);
    await wait(firstList+' .board-name');
    await dragCard(firstList+' .board-name',secondList);
    await wait(secondList+' .board-name');
    await click('[title="Restore window"]');
    await wait('.project-select');
    window.ipc.postMessage('smoke:wide');
    await wait('.board-name',el=>el.textContent==='Publish notes');
    await wait('[title="Maximize window"]');
    window.ipc.postMessage('smoke:narrow');
    await wait('.task-name-wrap',el=>el.textContent==='Publish notes');
    assert(document.querySelectorAll('.task-row-item').length===1,'Tasks leaked across projects');
    assert(find('.project-filter-strip .chip:last-child .tag-text').textContent==='In review','Missing list tag');
    await click('.project-filter-strip .chip:last-child');
    await wait('.pending-tag-pill .tag-text',el=>el.textContent==='In review');
    await submit('.command-input','Second note');
    await wait('.task-name-wrap',el=>el.textContent==='Second note');
    const launch = find('.project-select').value;
    await click('.project-select');
    await click('.project-links [aria-label="Notes"]');
    await setField('[aria-label="Search notes"]','Release notes');
    await click('.note-card');
    await wait('.editor-notes-pad',el=>el.value.includes('Release notes'));
    await click('.editor-footer-actions .btn-primary');
    await click('.current-board');
    await wait('.project-select',el=>el.value===launch);
    await click('.project-select');
    await click('.project-links [aria-label="Projects"]');
    const studioName = 'Studio tasks and research';
    await submit('[aria-label="New project"]',studioName);
    const studioLabel = await wait('.project-select .tag-text',el=>el.textContent===studioName);
    const studio = find('.project-select').value;
    assert(studioLabel.scrollHeight<=studioLabel.clientHeight && find('.nav-bar').scrollWidth<=find('.nav-bar').clientWidth+1,'Long project name broke navigation');
    await click('.list-create');
    await submit('[aria-label="New list"]','Design queue');
    await wait('.pending-tag-pill .tag-text',el=>el.textContent==='Design queue');
    await submit('.command-input','Draw icons');
    await wait('.task-name-wrap',el=>el.textContent==='Draw icons');
    window.ipc.postMessage('smoke:wide');
    await wait('.board-column[data-column="Design queue"] .board-name', el=>el.textContent==='Draw icons');
    window.ipc.postMessage('smoke:narrow');
    await wait('.project-select',el=>el.value===studio);
    await click('.task-row-item');
    await setField('.editor-footer [aria-label="Move to project"]',launch);
    await wait('.empty-state');
    await contextMenu('.project-select');
    await click('.action-menu button:nth-child(2)');
    await setField('[aria-label="Project name"]',' inbox ');
    await wait('.project-dialog [role=alert]');
    assert(find('.project-dialog button[type=submit]').disabled,'Duplicate project accepted');
    await submit('[aria-label="Project name"]','New studio');
    await wait('.project-select .tag-text',el=>el.textContent==='New studio');
    assert(find('.project-select').value===studio,'Renaming changed project ID');
    await click('.project-select');
    await click('.project-links [aria-label="Projects"]');
    await contextMenu('.folder-card');
    assert(!find('.action-menu .danger'),'Inbox can be deleted');
    press(document.activeElement,'Escape');
    await click('[aria-label="Manage New studio"]');
    await click('.action-menu .danger');
    await click('.project-dialog .btn-ghost');
    await click('[aria-label="Manage New studio"]');
    await click('.action-menu .danger');
    await click('.project-dialog button[type=submit]');
    await wait('.project-library',()=>!find('[aria-label="Manage New studio"]'));
    await click('.current-board');
    await wait('.project-select',el=>el.value==='');
    await mouseClick('.project-select');
    await click('.project-options button[value="'+launch+'"]');
    await wait('.project-select .tag-text',el=>el.textContent==='Launch');
    await wait('.project-filter-strip .tag-text[title="Unsorted"]');
    await click('.project-filter-strip .chip:nth-child(2)');
    await wait('.project-filter-strip .chip:nth-child(2)[aria-pressed=true]');
    await wait('.task-name-wrap',el=>el.textContent==='Draw icons');
    assert(document.querySelectorAll('.task-row-item').length===1,'Unsorted must exclude tagged tasks');
    await click('.project-select');
    await click('.project-options button[value=""]');
    await wait('.daily-pill');
    assert(![...document.querySelectorAll('.project-filter-strip .tag-text')].some(el=>el.textContent==='In review'),'Tag leaked between projects');
    await click('.nav-item:nth-child(2)');
    await wait('.focus-select-full');
    await wait('.tracked-task-time', el => el.textContent === '1m');
    await click('.breakdown-head button:last-child');
    await wait('.tracked-task-time', el => el.textContent === '2h');
    await click('.nav-item:nth-child(3)');
    await click('.guard-filters button:nth-child(2)');
    await wait('.guard-filters button:nth-child(2)[aria-pressed=true]');
    await setField('[aria-label="Find a rule"]','no-such-app-123');
    await wait('.empty-state');
    assert(!find('.guard-bulk-btn'), 'No visible rules should offer bulk changes');
    await click('.guard-rule-title button');
    await wait('.guard-add-input');
    await click('[title="Settings"]');
    await wait('.prefs-panel [aria-label="Toggle Pin Always on Top"][aria-pressed=true]');
    const apiToggle = '[aria-label="Local task API"]:enabled';
    const apiKey = '[aria-label="API key"]';
    await click(apiToggle + '[aria-pressed=false]');
    const endpoint = await wait('[aria-label="Task endpoint"]');
    assert(endpoint.value.startsWith('http://127.0.0.1:') && !find(apiKey), 'API must start locally with a hidden key');
    await click('.agent-api-actions button:first-child:enabled');
    const firstKey = (await wait(apiKey)).value;
    assert(firstKey.length > 32, 'Missing session key');
    await click('.agent-api-actions button:last-child:enabled');
    await wait('.prefs-section [role=status]', () => !find(apiKey));
    await click('.modal-close-btn');
    await click('[title="Settings"]');
    await wait(apiToggle + '[aria-pressed=true]');
    assert(!find(apiKey), 'Opening Preferences exposed the key');
    await click('.agent-api-actions button:first-child:enabled');
    assert((await wait(apiKey)).value !== firstKey, 'Key was not replaced');
    await click(apiToggle);
    await wait(apiToggle + '[aria-pressed=false]');
    assert(!find(apiKey) && !find('[aria-label="Task endpoint"]'), 'API controls leaked after disable');
    await click('.modal-tab-btn');
    await click('.auth-alternate button');
    await wait('input[autocomplete=new-password]');
    await click('.auth-eye-btn');
    await wait('input[autocomplete=new-password][type=text]');
    await click('.modal-close-btn');

    async function togglePin() {
      await click('[title="Pinned on top"]');
      await click('[title="Pin always on top"]');
      await wait('[title="Pinned on top"]');
    }
    await togglePin();
    await click('button[title^="Hide to"]');
    await wait('[title="Compact mini-checklist"]');
    await click('[title="Compact mini-checklist"]');
    await click('button.mini-collapse-btn');
    await wait('button.mini-collapse-btn.open');
    await togglePin();
    await wait('.mini-play-btn.running');
    await click('[title="Hide to tray"]');
  } catch (error) {
    fail(error);
  }
})();
