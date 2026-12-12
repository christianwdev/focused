// Executed only by the Windows smoke test inside the bundled WebView2 renderer.
(async () => {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const find = selector => document.querySelector(selector);
  async function wait(selector, check = () => true) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      const el = find(selector);
      if (el && check(el)) return el;
      await delay(30);
    }
    throw new Error('Timed out waiting for ' + selector);
  }
  const click = async selector => (await wait(selector)).click();
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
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
      pointer(grip, 'pointerdown', grip.getBoundingClientRect().top);
      await wait('.mini-queue-row[data-dragging=false]');
      pointer(window, 'pointermove', rows[1].getBoundingClientRect().bottom);
      await wait('.mini-queue-row[data-dragging=true]');
      assert(grip.getBoundingClientRect().left < rows[0].querySelector('.mini-queue-title').getBoundingClientRect().left, 'Grip must be on the left');
      assert(getComputedStyle(grip).pointerEvents === 'auto', 'Drag handle disappeared mid-drag');
      pointer(window, 'pointerup', rows[1].getBoundingClientRect().bottom);
      await wait('.mini-queue-title', el => el.textContent === last && !find('[data-dragging=true]'));
      find('.mini-queue-title').focus();
      await click('.mini-focus-btn');
      return;
    }

    const tag = await wait('.project-tag-btn .tag-text');
    assert(tag.clientWidth > 0 && tag.scrollHeight <= tag.clientHeight && getComputedStyle(tag).whiteSpace === 'nowrap', 'Long tag wrapped');
    const step = await wait('.inline-substeps-tree');
    assert(getComputedStyle(step).borderLeftWidth === '0px', 'Unexpected left rule on task steps');
    await click('.project-tag-btn');
    await wait('.picker-input');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await click('[title="Unpin priority"]');
    await wait('.task-row-item:first-child [title="Star as priority"]');
    await click('.task-row-item:first-child [title="Star as priority"]');
    await wait('[title="Unpin priority"]');
    await click('.task-name');
    await click('[aria-label="Repeat schedule"]');
    await click('.repeat-presets button:nth-child(3)');
    await wait('.repeat-days button[aria-pressed=true]');
    await click('.editor-footer-actions .btn-primary');
    await wait('.daily-pill');
    await click('.nav-item:nth-child(2)');
    await wait('.focus-select-full');
    await wait('.tracked-task-time', el => el.textContent === '1m');
    await click('.breakdown-head button:last-child');
    await wait('.tracked-task-time', el => el.textContent === '2h');
    await click('.nav-item:nth-child(3)');
    await click('.guard-filters button:nth-child(2)');
    await wait('.guard-filters button:nth-child(2)[aria-pressed=true]');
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
