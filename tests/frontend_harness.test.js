/* Frontend harness: stubbed HA websocket backend, real card JS in
 * jsdom.  Run from the repository root (needs jsdom, see
 * tests/README.md):
 *   node tests/frontend_harness.test.js
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const cardJs = fs.readFileSync(path.join(__dirname, '..',
  'custom_components', 'ourgroceries_kiosk', 'frontend',
  'ourgroceries-kiosk-card.js'), 'utf8');

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) failures += 1;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeCard({ delay = 0, failAdd = false, snapshot = null,
  initialItems = null, multi = false, config = null,
  failOnce = {}, addDelays = [], failAddCalls = new Set(),
  delayFor = null } = {}) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>', {
    url: 'http://localhost/', pretendToBeVisual: true,
    runScripts: 'dangerously',
  });
  const { window } = dom;
  window.matchMedia = () => ({
    matches: false, addEventListener() {}, removeEventListener() {},
  });
  if (snapshot) {
    window.localStorage.setItem(
      'og-kiosk-snapshot-v1:user1:shopping list', JSON.stringify(snapshot));
  }
  const script = window.document.createElement('script');
  script.textContent = cardJs;
  window.document.body.appendChild(script);

  const calls = [];
  const callMsgs = [];
  let addCallCount = 0;
  let items = initialItems || [
    { id: 'i1', name: 'Bröd', crossed_off: false, crossed_off_at: 0,
      category_id: 'c1', note: '', photo_url: '' },
  ];
  const itemsByList = {
    L1: items,
    L2: [{ id: 'j1', name: 'Spik', crossed_off: false, crossed_off_at: 0,
      category_id: 'c1', note: '', photo_url: '' }],
  };
  // Master categories as the server knows them; set_item_category
  // updates this, so a later get_categories (poll) reflects it.
  const masterCategories = { 'mjölk': 'Mejeri', 'bröd': 'Mejeri',
    'ägg': 'Mejeri', 'sallad': 'Mejeri' };
  const hass = {
    user: { id: 'user1', is_admin: true },
    connection: {
      sendMessagePromise: async msg => {
        calls.push(msg.type);
        callMsgs.push({ ...msg });
        const shouldFail = failOnce[msg.type] > 0;
        if (shouldFail) failOnce[msg.type] -= 1;
        const extraDelay = delayFor ? delayFor(msg) : 0;
        if (delay || extraDelay) await sleep(delay + extraDelay);
        if (shouldFail) throw new Error('cloud down: ' + msg.type);
        switch (msg.type) {
          case 'ourgroceries_kiosk/get_lists':
            return { lists: multi
              ? [{ id: 'L1', name: 'Shopping List', item_count: itemsByList.L1.filter(i => !i.crossed_off).length },
                 { id: 'L2', name: 'Biltema', item_count: itemsByList.L2.filter(i => !i.crossed_off).length }]
              : [{ id: 'L1', name: 'Shopping List', item_count: items.filter(i => !i.crossed_off).length }] };
          case 'ourgroceries_kiosk/get_categories':
            return {
              categories: ['Mejeri', 'Skafferi'],
              master_categories: { ...masterCategories },
              category_id_map: { c1: 'Mejeri', c2: 'Skafferi' },
              category_name_to_id: { mejeri: 'c1', skafferi: 'c2' },
              master_items: [
                { name: 'Mjölk', added_count: 10, photo_url: '', note: '' },
                { name: 'Bröd', added_count: 5, photo_url: '', note: '' },
                { name: 'Ägg', added_count: 3, photo_url: '', note: '' },
                { name: 'Sallad', added_count: 2, photo_url: '', note: '' },
                { name: 'Kaffe', added_count: 1, photo_url: '', note: '' },
              ],
            };
          case 'ourgroceries_kiosk/get_list_items':
            return { items: (itemsByList[msg.list_id] || items)
              .map(i => ({ ...i })) };
          case 'ourgroceries_kiosk/get_item_list_map': {
            const map = {};
            const lists = multi
              ? [['L1', 'Shopping List'], ['L2', 'Biltema']]
              : [['L1', 'Shopping List']];
            for (const [listId, listName] of lists) {
              for (const i of itemsByList[listId]) if (!i.crossed_off) {
                const key = i.name.toLowerCase().replace(/\s+\(\d+\)$/, '');
                (map[key] ||= []).push(listName);
              }
            }
            return map;
          }
          case 'ourgroceries_kiosk/add_item': {
            const addIndex = addCallCount++;
            if (addDelays[addIndex]) await sleep(addDelays[addIndex]);
            if (failAdd || failAddCalls.has(addIndex)) {
              throw new Error('cloud down');
            }
            const listItems = itemsByList[msg.list_id] || items;
            // The cloud merges a duplicate add into quantity in the
            // name: "Sallad" + "Sallad" -> "Sallad (2)".
            const parse = n => {
              const m = n.trim().match(/^(.*?)\s+\((\d+)\)$/);
              return m ? { base: m[1], qty: +m[2] } : { base: n.trim(), qty: 1 };
            };
            const added = parse(msg.name);
            const existing = listItems.find(i => !i.crossed_off
              && parse(i.name).base.toLowerCase() === added.base.toLowerCase());
            if (existing) {
              const cur = parse(existing.name);
              const qty = cur.qty + added.qty;
              existing.name = qty > 1 ? `${cur.base} (${qty})` : cur.base;
            } else {
              listItems.push({ id: 'i' + (listItems.length + 1) + '-' + Date.now() + '-' + addIndex,
                name: msg.name, crossed_off: false, crossed_off_at: 0,
                category_id: { Mejeri: 'c1', Skafferi: 'c2' }[
                  masterCategories[added.base.toLowerCase()]] || '',
                note: '', photo_url: '' });
            }
            return { success: true };
          }
          case 'ourgroceries_kiosk/set_item_category': {
            const key = msg.item_name.toLowerCase()
              .replace(/\s+\(\d+\)$/, '');
            if (msg.category_name) masterCategories[key] = msg.category_name;
            else delete masterCategories[key];
            const listItems = itemsByList[msg.list_id] || items;
            for (const i of listItems) {
              if (i.name.toLowerCase().replace(/\s+\(\d+\)$/, '') === key) {
                i.category_id = { Mejeri: 'c1', Skafferi: 'c2' }[
                  msg.category_name] || '';
              }
            }
            return { success: true };
          }
          case 'ourgroceries_kiosk/remove_item': {
            const listItems = itemsByList[msg.list_id] || items;
            const idx = listItems.findIndex(i => i.id === msg.item_id);
            if (idx >= 0) listItems.splice(idx, 1);
            if (msg.list_id === 'L1') items = itemsByList.L1;
            return { success: true };
          }
          case 'ourgroceries_kiosk/toggle_crossed_off': {
            const listItems = itemsByList[msg.list_id] || items;
            const it = listItems.find(i => i.id === msg.item_id);
            if (it) it.crossed_off = msg.cross_off;
            return { success: true };
          }
          case 'ourgroceries_kiosk/delete_crossed_off': {
            const listItems = itemsByList[msg.list_id] || items;
            for (let i = listItems.length - 1; i >= 0; i--) {
              if (listItems[i].crossed_off) listItems.splice(i, 1);
            }
            return { success: true };
          }
          default:
            return { success: true };
        }
      },
    },
  };

  const card = window.document.createElement('ourgroceries-kiosk-card');
  card.setConfig(config || { theme: 'citrus', list_mode: 'single',
    locked_list: 'Shopping List', density: 'comfortable' });
  window.document.body.appendChild(card);
  card.hass = hass;
  return { window, card, calls, callMsgs, failOnce,
    getItems: () => itemsByList.L1, itemsByList };
}

const root = card => card.shadowRoot;
const text = card => root(card).textContent;
// No "Added ..." toast (or its Edit button) anywhere, in any view.
const noAddedToast = card => {
  const toast = root(card).querySelector('#og-add-toast');
  const status = root(card).querySelector('#og-status');
  return !/Added "/.test(text(card))
    && !root(card).querySelector('#og-toast-edit')
    && (!toast || toast.classList.contains('hidden'))
    && (!status || !/Added "/.test(status.textContent));
};

(async () => {
  /* 1. Snapshot renders instantly, before any websocket reply */
  const snapshot = {
    saved_at: Date.now(),
    lists: [{ id: 'L1', name: 'Shopping List', item_count: 1 }],
    items: [{ id: 'i1', name: 'Bröd', crossed_off: false, crossed_off_at: 0,
      category_id: 'c1', note: '', photo_url: '' }],
    items_list_id: 'L1', current_list_id: 'L1',
    current_list_name: 'Shopping List',
    master_categories: {}, all_categories: ['Mejeri'],
    category_name_to_id: { mejeri: 'c1' }, category_id_map: { c1: 'Mejeri' },
    master_items: [], item_list_map: { 'bröd': ['Shopping List'] },
  };
  {
    const { card } = makeCard({ delay: 400, snapshot });
    await sleep(30);
    check('snapshot: list item visible before ws replies',
      text(card).includes('Bröd') && text(card).includes('Shopping List'));
    await sleep(600);
    check('snapshot: still correct after refresh', text(card).includes('Bröd'));
  }

  /* 2. No snapshot: header+spinner immediately, items after load */
  {
    const { card } = makeCard({ delay: 200 });
    await sleep(30);
    check('cold load: spinner, no items yet', !text(card).includes('Bröd'));
    await sleep(700);
    check('cold load: items rendered', text(card).includes('Bröd'));
  }

  /* 3. Optimistic add + select-all (the Johan flow) */
  {
    const { window, card } = makeCard({ delay: 250 });
    await sleep(900); // initial load + map
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'mjöl';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const btn = [...root(card).querySelectorAll('.og-add-view-item')]
      .find(b => b.dataset.name === 'Mjölk');
    check('add view: Mjölk has no On-list annotation before add',
      btn && !btn.textContent.includes('On Shopping List'));
    btn.click();
    // Synchronously after tap, before the 250 ms cloud reply:
    check('optimistic: On Shopping List annotation immediate',
      btn.textContent.includes('On Shopping List list'));
    check('select-all: typed text fully selected',
      input.value === 'mjöl' && input.selectionStart === 0
      && input.selectionEnd === input.value.length);
    check('select-all: focus stays in input',
      root(card).activeElement === input);
    check('master-list tap: no Added toast on tap', noAddedToast(card));
    // Poll during add view must not lose selection
    card._poll();
    await sleep(50);
    check('poll in add view: selection preserved',
      input.selectionStart === 0
      && input.selectionEnd === input.value.length);
    await sleep(900); // add + refresh + poll settle
    check('after cloud reply: annotation still there',
      [...root(card).querySelectorAll('.og-add-view-item')]
        .find(b => b.dataset.name === 'Mjölk')
        .textContent.includes('On Shopping List list'));
    check('after cloud reply: selection still intact',
      input.value === 'mjöl' && input.selectionStart === 0
      && input.selectionEnd === 4);
    check('master-list tap: no Added toast after cloud reply',
      noAddedToast(card));
    // Next typed character replaces (browser does this given selection);
    // simulate the resulting value+input event:
    input.value = 'ä';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    check('typing after select replaces text', input.value === 'ä');
  }

  /* 4. Enter path keeps text selected */
  {
    const { window, card } = makeCard({ delay: 100 });
    await sleep(500);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Ägg';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    check('enter: text kept and fully selected',
      input.value === 'Ägg' && input.selectionStart === 0
      && input.selectionEnd === 3);
    check('enter: no Added toast on Enter', noAddedToast(card));
    await sleep(400);
    check('enter: no Added toast after cloud reply', noAddedToast(card));
    const btn = [...root(card).querySelectorAll('.og-add-view-item')]
      .find(b => b.dataset.name === 'Ägg');
    check('enter: On Shopping List annotation shown',
      btn.textContent.includes('On Shopping List list'));
  }

  /* 5. Failed add rolls back annotation */
  {
    const { window, card } = makeCard({ delay: 50, failAdd: true });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const btn = [...root(card).querySelectorAll('.og-add-view-item')]
      .find(b => b.dataset.name === 'Mjölk');
    btn.click();
    check('failed add: optimistic annotation first',
      btn.textContent.includes('On Shopping List list'));
    await sleep(300);
    check('failed add: annotation rolled back',
      !btn.textContent.includes('On Shopping List'));
    const toast = root(card).querySelector('#og-add-toast');
    check('failed add: error toast still shown',
      toast && toast.classList.contains('visible')
      && toast.textContent.includes('Failed to add "Mjölk"'));
  }

  /* 6. Cross-off updates map immediately */
  {
    const { card } = makeCard({ delay: 200 });
    await sleep(700);
    const itemEl = root(card).querySelector('.og-item-content');
    itemEl.click();
    check('cross-off: item crossed immediately (optimistic)',
      text(card).includes('Delete all crossed-off'));
    check('cross-off: map entry removed immediately',
      !card._itemListMap['bröd']);
    await sleep(400);
  }

  /* 7. Add from list view (autocomplete caller): no Added status;
        edit still reachable via the item row's menu button */
  {
    const { card } = makeCard({ delay: 50 });
    await sleep(400);
    await card._addItem('Ägg');
    check('list-view add: item on list, no Added toast/status',
      text(card).includes('Ägg') && noAddedToast(card));
    const menuBtn = [...root(card).querySelectorAll('.og-item-menu-btn')]
      .find(b => b.closest('.og-item')
        && b.closest('.og-item').textContent.includes('Ägg'));
    menuBtn.click();
    await sleep(30);
    check('edit reachable via item menu button',
      text(card).includes('Item Details')
      && root(card).querySelector('#og-edit-name').value === 'Ägg');
    root(card).querySelector('#og-edit-back').click();
    await sleep(30);
    check('edit back returns to list', text(card).includes('Shopping List')
      && !!root(card).querySelector('#og-add-trigger'));
  }

  /* 8. Quantity in add view: second tap shows "Sallad (2)" at once */
  const addRow = (card, name) => [...root(card).querySelectorAll('.og-add-view-item')]
    .find(b => b.dataset.name === name);
  const addRowName = (card, name) => {
    const row = addRow(card, name);
    const el = row && row.querySelector('.og-add-view-item-name');
    return el ? el.textContent : null;
  };
  {
    const { card } = makeCard({ delay: 150 });
    await sleep(700);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    check('qty: not on list yet, plain name',
      addRowName(card, 'Sallad') === 'Sallad'
      && !addRow(card, 'Sallad').textContent.includes('On Shopping List'));
    addRow(card, 'Sallad').click();
    check('qty: first tap plain name (no "(1)"), annotation immediate',
      addRowName(card, 'Sallad') === 'Sallad'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    await sleep(600); // add + items refresh settle
    check('qty: after cloud reply still plain name',
      addRowName(card, 'Sallad') === 'Sallad');
    addRow(card, 'Sallad').click();
    check('qty: second tap shows "Sallad (2)" immediately',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    // A poll whose items fetch started before the tap must not
    // overwrite the optimistic quantity with stale data.
    card._poll();
    await sleep(80);
    check('qty: poll during add does not revert quantity',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(800);
    check('qty: after cloud reply + poll still "Sallad (2)" + annotation',
      addRowName(card, 'Sallad') === 'Sallad (2)'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    addRow(card, 'Sallad').click();
    check('qty: third tap shows "Sallad (3)" immediately',
      addRowName(card, 'Sallad') === 'Sallad (3)');
    await sleep(600);
    // Back to the list: same representation there.
    root(card).querySelector('#og-add-back').click();
    await sleep(50);
    check('qty: list view shows "Sallad (3)"',
      text(card).includes('Sallad (3)'));
  }

  /* 9. Enter twice with the same name increments quantity in add view */
  {
    const { window, card } = makeCard({ delay: 100 });
    await sleep(500);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Sallad';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    await sleep(500);
    check('qty enter: first Enter plain name, text selected',
      addRowName(card, 'Sallad') === 'Sallad'
      && input.selectionStart === 0 && input.selectionEnd === 6);
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    check('qty enter: second Enter shows "Sallad (2)" immediately',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(500);
    check('qty enter: still "(2)" after cloud reply',
      addRowName(card, 'Sallad') === 'Sallad (2)');
  }

  /* 10. Failed duplicate add rolls quantity back */
  {
    const { card } = makeCard({ delay: 50, failAdd: true, initialItems: [
      { id: 'i1', name: 'Sallad', crossed_off: false, crossed_off_at: 0,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(80);
    addRow(card, 'Sallad').click();
    check('qty rollback: optimistic "(2)" first',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(300);
    check('qty rollback: back to plain name, annotation kept',
      addRowName(card, 'Sallad') === 'Sallad'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
  }

  /* 11. Existing quantity from server; cross-off/remove clear it */
  {
    const { card } = makeCard({ delay: 50, initialItems: [
      { id: 'i1', name: 'Sallad (2)', crossed_off: false, crossed_off_at: 0,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    check('qty existing: add row shows "Sallad (2)" + annotation',
      addRowName(card, 'Sallad') === 'Sallad (2)'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    root(card).querySelector('#og-add-back').click();
    await sleep(50);
    // Cross it off in the list view.
    [...root(card).querySelectorAll('.og-item-content')]
      .find(el => el.textContent.includes('Sallad')).click();
    await sleep(200);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    check('qty cross-off: add row plain, annotation gone',
      addRowName(card, 'Sallad') === 'Sallad'
      && !addRow(card, 'Sallad').textContent.includes('On Shopping List'));
    root(card).querySelector('#og-add-back').click();
    await sleep(50);
    // Uncross via crossed-off name tap.
    root(card).querySelector('.og-crossed-name').click();
    await sleep(200);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    check('qty uncross: add row back to "Sallad (2)" + annotation',
      addRowName(card, 'Sallad') === 'Sallad (2)'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    // Remove it (edit view delete is confirm-gated; call the action).
    await card._removeItem('i1');
    check('qty remove: map entry gone', !card._itemListMap['sallad']);
    root(card).querySelector('#og-add-trigger')?.click();
    await sleep(50);
    if (root(card).querySelector('#og-add-items')) {
      check('qty remove: add row plain, annotation gone',
        addRowName(card, 'Sallad') === 'Sallad'
        && !addRow(card, 'Sallad').textContent.includes('On Shopping List'));
    }
  }


  /* 12. Enter-add of a brand-new item: local row is the confirmation */
  {
    const { window, card } = makeCard({ delay: 80 });
    await sleep(500);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Kardemumma';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    check('new item: no row before Enter', !addRow(card, 'Kardemumma'));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    check('new item: local row + annotation immediate, no toast',
      !!addRow(card, 'Kardemumma')
      && addRow(card, 'Kardemumma').textContent.includes('On Shopping List list')
      && noAddedToast(card));
    check('new item: typed text still fully selected',
      input.selectionStart === 0
      && input.selectionEnd === input.value.length);
    await sleep(500);
    // Brand-new items have no category, so the picker opens once
    // the add has landed; back skips categorization.
    check('new item: category picker opens after add lands',
      card._view === 'categories' && text(card).includes('Kardemumma')
      && !!root(card).querySelector('#og-cat-back'));
    root(card).querySelector('#og-cat-back').click();
    await sleep(120);
    const input2 = root(card).querySelector('#og-add-input');
    check('new item: back returns to add view, text kept + selected',
      card._view === 'add' && input2.value === 'Kardemumma'
      && input2.selectionStart === 0
      && input2.selectionEnd === input2.value.length);
    check('new item: row + annotation survive cloud reply',
      !!addRow(card, 'Kardemumma')
      && addRow(card, 'Kardemumma').textContent.includes('On Shopping List list'));
    input2.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    check('new item: second Enter shows quantity (2) on local row',
      addRowName(card, 'Kardemumma') === 'Kardemumma (2)');
    await sleep(500);
    check('new item: duplicate Enter does not reopen picker',
      card._view === 'add');
  }

  /* 13. Failed Enter-add of a brand-new item rolls the local row back */
  {
    const { window, card } = makeCard({ delay: 50, failAdd: true });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Kardemumma';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    check('new item fail: optimistic local row first',
      !!addRow(card, 'Kardemumma'));
    await sleep(400);
    check('new item fail: local row + annotation rolled back, error shown',
      !addRow(card, 'Kardemumma')
      && !card._itemListMap['kardemumma']
      && root(card).querySelector('#og-add-toast')
        .textContent.includes('Failed to add "Kardemumma"'));
  }

  /* 14. Temporary row is inert until the real id arrives */
  {
    const { card, callMsgs } = makeCard({ delay: 50, addDelays: [400] });
    await sleep(400);
    const addPromise = card._addItem('Ägg');
    await sleep(30);
    const pendingRow = [...root(card).querySelectorAll('.og-item')]
      .find(el => el.textContent.includes('Ägg'));
    check('pending row: marked pending, menu disabled',
      !!pendingRow && pendingRow.classList.contains('og-item-pending')
      && pendingRow.querySelector('.og-item-menu-btn').disabled);
    card._saveSnapshot();
    const snap = JSON.parse(card.ownerDocument.defaultView.localStorage
      .getItem('og-kiosk-snapshot-v1:user1:shopping list'));
    check('pending row: not saved into snapshot',
      !snap.items.some(i => i.pending || i.id.startsWith('temp-')));
    pendingRow.querySelector('.og-item-content').click();
    pendingRow.querySelector('.og-item-menu-btn').click();
    await sleep(30);
    check('pending row: tap sends no toggle, opens no edit view',
      !callMsgs.some(m => m.type === 'ourgroceries_kiosk/toggle_crossed_off')
      && !text(card).includes('Item Details'));
    await addPromise;
    await sleep(200);
    const realRow = [...root(card).querySelectorAll('.og-item')]
      .find(el => el.textContent.includes('Ägg'));
    check('pending row: real row interactive after reconciliation',
      !!realRow && !realRow.classList.contains('og-item-pending')
      && !realRow.querySelector('.og-item-menu-btn').disabled
      && !realRow.dataset.id.startsWith('temp-'));
  }

  /* 15. Overlapping adds: quantity, and one failure rolls back only itself */
  {
    const { card } = makeCard({ delay: 30, addDelays: [250, 250] });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Sallad').click();
    addRow(card, 'Sallad').click();
    check('overlap: two quick taps show (2) immediately',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(900);
    check('overlap: still (2) + annotation after both settle',
      addRowName(card, 'Sallad') === 'Sallad (2)'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
  }
  for (const failIndex of [0, 1]) {
    const { card } = makeCard({ delay: 30, addDelays: [200, 200],
      failAddCalls: new Set([failIndex]) });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Sallad').click();
    addRow(card, 'Sallad').click();
    check(`overlap fail ${failIndex}: optimistic (2) first`,
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(900);
    check(`overlap fail ${failIndex}: one success remains, plain name + annotation`,
      addRowName(card, 'Sallad') === 'Sallad'
      && addRow(card, 'Sallad').textContent.includes('On Shopping List list')
      && card._items.filter(i => i.name.startsWith('Sallad')).length === 1);
  }

  /* 16. Item-list map: authoritative data wins, pending changes reconcile */
  {
    const { card } = makeCard({ delay: 30 });
    await sleep(400);
    // Native app added Mjölk and removed Bröd while local items are
    // stale: a fresh map reply must win over local items.
    let seq = ++card._mapFetchSeq;
    card._applyItemListMap({ 'mjölk': ['Shopping List'] }, seq);
    check('map: fresh authoritative reply beats stale local items',
      (card._itemListMap['mjölk'] || []).includes('Shopping List')
      && !card._itemListMap['bröd']);
    // An optimistic add still in flight reconciles into the reply.
    const entry = card._beginMembership('Shopping List', 'Ägg', true);
    card._setOnList('Ägg', 'Shopping List', true);
    seq = ++card._mapFetchSeq;
    card._applyItemListMap({ 'mjölk': ['Shopping List'] }, seq);
    check('map: pending optimistic add survives stale reply',
      (card._itemListMap['ägg'] || []).includes('Shopping List'));
    card._endMembership(entry);
    // Once settled, a fetch started afterwards is authoritative.
    seq = ++card._mapFetchSeq;
    card._applyItemListMap({ 'mjölk': ['Shopping List'] }, seq);
    check('map: settled change no longer overrides fresh reply',
      !card._itemListMap['ägg']);
    // An older fetch landing after a newer one is ignored.
    const newer = ++card._mapFetchSeq;
    card._applyItemListMap({ 'sallad': ['Shopping List'] }, newer);
    card._applyItemListMap({ 'mjölk': ['Shopping List'] }, newer - 1);
    check('map: older fetch does not overwrite newer',
      !!card._itemListMap['sallad'] && !card._itemListMap['mjölk']);
  }

  /* 17. Toggle failure after navigation rolls back the original list */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 60, multi: true, failOnce,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' } });
    await sleep(500);
    await card._openList('L1', 'Shopping List');
    await sleep(200);
    failOnce['ourgroceries_kiosk/toggle_crossed_off'] = 1;
    root(card).querySelector('.og-item-content').click(); // cross Bröd
    await card._openList('L2', 'Biltema');
    await sleep(400);
    check('toggle race: Biltema items untouched by rollback',
      text(card).includes('Biltema') && text(card).includes('Spik')
      && !text(card).includes('Bröd'));
    check('toggle race: annotation restored on Shopping List, not Biltema',
      (card._itemListMap['bröd'] || []).join() === 'Shopping List');
  }

  /* 18. Delete-crossed failure: only removed entries roll back */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 60, failOnce, initialItems: [
      { id: 'i1', name: 'Bröd', crossed_off: false, crossed_off_at: 0,
        category_id: 'c1', note: '', photo_url: '' },
      { id: 'i2', name: 'Ägg', crossed_off: true, crossed_off_at: 1,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(500);
    failOnce['ourgroceries_kiosk/delete_crossed_off'] = 1;
    const deletePromise = card._deleteCrossedOff();
    // A successful add lands while the deletion is pending.
    await card._addItem('Mjölk');
    await deletePromise;
    await sleep(200);
    check('delete race: crossed item restored, added item kept',
      card._items.some(i => i.name === 'Ägg' && i.crossed_off)
      && card._items.some(i => i.name === 'Mjölk' && !i.crossed_off)
      && text(card).includes('Mjölk'));
  }
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 60, multi: true, failOnce,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' },
      initialItems: [
        { id: 'i2', name: 'Ägg', crossed_off: true, crossed_off_at: 1,
          category_id: 'c1', note: '', photo_url: '' },
      ] });
    await sleep(500);
    await card._openList('L1', 'Shopping List');
    await sleep(200);
    failOnce['ourgroceries_kiosk/delete_crossed_off'] = 1;
    const deletePromise = card._deleteCrossedOff();
    await card._openList('L2', 'Biltema');
    await deletePromise;
    await sleep(200);
    check('delete race: rollback does not insert into Biltema',
      text(card).includes('Spik') && !text(card).includes('Ägg'));
  }

  /* 19. Remove failure after navigation restores only its own list */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 60, multi: true, failOnce,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' } });
    await sleep(500);
    await card._openList('L1', 'Shopping List');
    await sleep(200);
    failOnce['ourgroceries_kiosk/remove_item'] = 1;
    const removePromise = card._removeItem('i1');
    await card._openList('L2', 'Biltema');
    await removePromise;
    await sleep(200);
    check('remove race: Biltema untouched, annotation back on Shopping List',
      text(card).includes('Spik') && !text(card).includes('Bröd')
      && (card._itemListMap['bröd'] || []).join() === 'Shopping List');
  }

  /* 20. Uncross-all partial failure rolls back only the failed item */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 50, failOnce, initialItems: [
      { id: 'i1', name: 'Bröd', crossed_off: true, crossed_off_at: 1,
        category_id: 'c1', note: '', photo_url: '' },
      { id: 'i2', name: 'Ägg', crossed_off: true, crossed_off_at: 2,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(500);
    failOnce['ourgroceries_kiosk/toggle_crossed_off'] = 1;
    await card._uncrossOffAll();
    await sleep(200);
    const byName = Object.fromEntries(card._items.map(i => [i.name, i]));
    check('uncross partial: failed item crossed again, other stays active',
      byName['Bröd'].crossed_off === true
      && byName['Ägg'].crossed_off === false
      && !card._itemListMap['bröd']
      && (card._itemListMap['ägg'] || []).includes('Shopping List'));
  }

  /* 21. Initial-load snapshot reply must not overwrite a list opened
         meanwhile, nor pull the user back to the snapshot target */
  {
    const { card } = makeCard({ multi: true, snapshot,
      delayFor: msg => (msg.type === 'ourgroceries_kiosk/get_list_items'
        && msg.list_id === 'L1' ? 500 : 20) });
    await sleep(60);
    await card._openList('L2', 'Biltema');
    await sleep(900); // initial load (incl. late L1 items) settles
    check('initial race: Biltema stays open with its own items',
      card._currentListId === 'L2' && text(card).includes('Biltema')
      && text(card).includes('Spik') && !text(card).includes('Bröd'));
  }

  /* 22. Add-view poll reply must not land in another list */
  {
    const { card } = makeCard({ multi: true,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' },
      delayFor: msg => (msg.type === 'ourgroceries_kiosk/get_list_items'
        && msg.list_id === 'L1' ? 400 : 20) });
    await sleep(600);
    await card._openList('L1', 'Shopping List');
    await sleep(600);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(60);
    const pollPromise = card._poll();
    await sleep(120); // poll is fetching L1 items now
    await card._openList('L2', 'Biltema');
    await pollPromise;
    await sleep(200);
    check('poll race: Biltema items untouched by add-view poll reply',
      card._currentListId === 'L2' && text(card).includes('Spik')
      && !text(card).includes('Bröd'));
  }


  /* 23. Item read during a pending mutation must not undo it */
  {
    const { card } = makeCard({ delay: 200 });
    await sleep(900);
    root(card).querySelector('.og-item-content').click(); // cross Bröd
    check('read-during-mutation: optimistic cross-off first',
      text(card).includes('Delete all crossed-off'));
    const refreshPromise = card._refreshListItems();
    await refreshPromise;
    await sleep(300);
    check('read-during-mutation: cross-off survives the read',
      card._items.find(i => i.name === 'Bröd').crossed_off === true
      && text(card).includes('Delete all crossed-off'));
  }

  /* 24. Map fetch started during a mutation reconciles at completion */
  {
    const { card } = makeCard({ delay: 30 });
    await sleep(400);
    const entry = card._beginMembership('Shopping List', 'Ägg', true);
    card._setOnList('Ägg', 'Shopping List', true);
    const seqDuring = ++card._mapFetchSeq; // fetch starts mid-mutation
    card._endMembership(entry); // mutation succeeds
    card._applyItemListMap({ 'bröd': ['Shopping List'] }, seqDuring);
    check('map completion: stale reply does not drop the annotation',
      (card._itemListMap['ägg'] || []).includes('Shopping List'));
    const seqAfter = ++card._mapFetchSeq; // fetch started after settle
    card._applyItemListMap(
      { 'bröd': ['Shopping List'], 'ägg': ['Shopping List'] }, seqAfter);
    check('map completion: fresh reply applies normally',
      (card._itemListMap['ägg'] || []).includes('Shopping List'));
  }

  /* 25. Overlapping adds that both fail leave no annotation/row */
  {
    const { card } = makeCard({ delay: 30, addDelays: [150, 150],
      failAddCalls: new Set([0, 1]) });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Sallad').click();
    addRow(card, 'Sallad').click();
    check('overlap both fail: optimistic (2) first',
      addRowName(card, 'Sallad') === 'Sallad (2)');
    await sleep(900);
    check('overlap both fail: annotation and quantity fully rolled back',
      addRowName(card, 'Sallad') === 'Sallad'
      && !addRow(card, 'Sallad').textContent.includes('On Shopping List')
      && !card._itemListMap['sallad']
      && !card._items.some(i => i.name.startsWith('Sallad')));
  }
  {
    const { window, card } = makeCard({ delay: 30, addDelays: [150, 150],
      failAddCalls: new Set([0, 1]) });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Kardemumma';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    await sleep(900);
    check('overlap both fail: local row for new item removed',
      !addRow(card, 'Kardemumma') && !card._itemListMap['kardemumma']);
  }


  /* 26. Stale initial-fetch failure must not erase a reconciled add;
         add view opened during load gets quantities on arrival */
  {
    let itemsCalls = 0;
    const failOnce = {};
    const { card } = makeCard({ multi: true, failOnce,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' },
      delayFor: msg => {
        if (msg.type !== 'ourgroceries_kiosk/get_list_items') return 20;
        itemsCalls += 1;
        return itemsCalls === 1 ? 500 : 20;
      } });
    await sleep(500);
    failOnce['ourgroceries_kiosk/get_list_items'] = 1;
    const openPromise = card._openList('L1', 'Shopping List');
    await sleep(60);
    await card._addItem('Ägg'); // reconciles before the open fetch rejects
    await openPromise;
    await sleep(200);
    check('stale fetch failure: added item and list survive',
      card._items.some(i => i.name === 'Ägg')
      && card._items.some(i => i.name === 'Bröd')
      && text(card).includes('Ägg'));
  }
  {
    const { card } = makeCard({ multi: true,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' },
      initialItems: [
        { id: 'i1', name: 'Mjölk (3)', crossed_off: false, crossed_off_at: 0,
          category_id: 'c1', note: '', photo_url: '' },
      ],
      delayFor: msg => (msg.type === 'ourgroceries_kiosk/get_list_items'
        ? 400 : 20) });
    await sleep(500);
    const openPromise = card._openList('L1', 'Shopping List');
    await sleep(60);
    card._showAddView();
    await sleep(80);
    check('add during load: row plain before quantities arrive',
      addRowName(card, 'Mjölk') === 'Mjölk');
    await openPromise;
    await sleep(100);
    check('add during load: row shows (3) when items arrive',
      addRowName(card, 'Mjölk') === 'Mjölk (3)');
  }

  /* 27. Add-view quantity lookups are not master x list scans */
  {
    const { card } = makeCard({ delay: 30 });
    await sleep(400);
    card._masterItems = Array.from({ length: 500 }, (_, i) => ({
      name: 'Vara' + i, added_count: 0, photo_url: '', note: '',
    }));
    card._items = Array.from({ length: 50 }, (_, i) => ({
      id: 'x' + i, name: 'Vara' + i + ' (2)', crossed_off: false,
      crossed_off_at: 0, category_id: '', note: '', photo_url: '',
    }));
    card._itemsListId = 'L1';
    card._itemsGeneration += 1;
    let parseCalls = 0;
    const originalParse = card._parseQuantity.bind(card);
    card._parseQuantity = name => { parseCalls += 1; return originalParse(name); };
    const html = card._buildAddViewHtml();
    card._parseQuantity = originalParse;
    check('quantity totals: build is linear, not master x list',
      html.includes('Vara0 (2)') && parseCalls < 700);
  }

  /* 28. Cross then immediately uncross, both fail: server state wins */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 150, failOnce });
    await sleep(1200);
    failOnce['ourgroceries_kiosk/toggle_crossed_off'] = 2;
    root(card).querySelector('.og-item-content').click(); // cross
    await sleep(30);
    root(card).querySelector('.og-crossed-name').click(); // uncross
    await sleep(1200);
    check('serialize toggle: both fail ends active with annotation',
      card._items.find(i => i.name === 'Bröd').crossed_off === false
      && (card._itemListMap['bröd'] || []).includes('Shopping List')
      && !text(card).includes('Delete all crossed-off'));
  }

  /* 29. Bulk uncross rollback must not overwrite a newer toggle */
  {
    const failOnce = {};
    const { card } = makeCard({ delay: 150, failOnce, initialItems: [
      { id: 'i1', name: 'Bröd', crossed_off: true, crossed_off_at: 1,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(1200);
    failOnce['ourgroceries_kiosk/toggle_crossed_off'] = 1; // bulk fails
    const bulkPromise = card._uncrossOffAll();
    await sleep(30);
    // Newer successful toggle: cross it again (queues behind bulk).
    root(card).querySelector('.og-item-content').click();
    await bulkPromise;
    await sleep(800);
    check('serialize bulk: newer toggle wins over bulk rollback',
      card._items.find(i => i.name === 'Bröd').crossed_off === true
      && !card._itemListMap['bröd']);
  }


  /* 29b. Bulk delete serializes with in-flight toggles */
  {
    const { card, getItems } = makeCard({ delay: 150, initialItems: [
      { id: 'i1', name: 'Bröd', crossed_off: true, crossed_off_at: 1,
        category_id: 'c1', note: '', photo_url: '' },
      { id: 'i2', name: 'Ägg', crossed_off: true, crossed_off_at: 2,
        category_id: 'c1', note: '', photo_url: '' },
    ] });
    await sleep(1200);
    root(card).querySelector('.og-crossed-name').click(); // uncross Bröd
    await sleep(30);
    const deletePromise = card._deleteCrossedOff();
    await deletePromise;
    await sleep(300);
    check('serialize delete: restored item survives, crossed item deleted',
      card._items.some(i => i.name === 'Bröd' && !i.crossed_off)
      && !card._items.some(i => i.name === 'Ägg')
      && getItems().some(i => i.name === 'Bröd' && !i.crossed_off)
      && !getItems().some(i => i.name === 'Ägg'));
  }
  {
    const { card, getItems } = makeCard({ delay: 150 });
    await sleep(1200);
    root(card).querySelector('.og-item-content').click(); // cross Bröd
    await sleep(30);
    const deletePromise = card._deleteCrossedOff();
    await deletePromise;
    await sleep(300);
    check('serialize delete: cross-off in flight is deleted, not hidden',
      !card._items.some(i => i.name === 'Bröd')
      && !getItems().some(i => i.name === 'Bröd'));
  }


  /* 29c. Duplicate add + remove of same row, both fail */
  {
    const failOnce = {};
    const { card, getItems } = makeCard({ delay: 150, failOnce });
    await sleep(1200);
    failOnce['ourgroceries_kiosk/add_item'] = 1;
    failOnce['ourgroceries_kiosk/remove_item'] = 1;
    const addPromise = card._addItem('Bröd'); // optimistic Bröd (2)
    await sleep(30);
    const removePromise = card._removeItem('i1');
    await Promise.allSettled([addPromise, removePromise]);
    await sleep(600);
    check('serialize add/remove: both fail restores original quantity',
      card._items.some(i => i.name === 'Bröd' && !i.crossed_off)
      && !card._items.some(i => i.name === 'Bröd (2)')
      && getItems().some(i => i.name === 'Bröd'));
  }


  /* 30. Queued toggle/remove keep their originating list */
  {
    const { card, callMsgs, itemsByList } = makeCard({ delay: 150,
      multi: true,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' } });
    await sleep(1200);
    await card._openList('L1', 'Shopping List');
    await sleep(400);
    root(card).querySelector('.og-item-content').click(); // cross Bröd
    await sleep(30);
    root(card).querySelector('.og-crossed-name').click(); // queue uncross
    await card._openList('L2', 'Biltema');
    await sleep(1000);
    const toggles = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/toggle_crossed_off');
    check('queued toggle: executes against originating list after navigation',
      toggles.length === 2
      && toggles.every(m => m.list_id === 'L1')
      && itemsByList.L1.find(i => i.name === 'Bröd').crossed_off === false
      && (card._itemListMap['bröd'] || []).includes('Shopping List')
      && text(card).includes('Spik') && !text(card).includes('Bröd'));
  }
  {
    const { card, callMsgs, itemsByList } = makeCard({ delay: 150,
      multi: true,
      config: { theme: 'citrus', list_mode: 'all', density: 'comfortable' } });
    await sleep(1200);
    await card._openList('L1', 'Shopping List');
    await sleep(400);
    root(card).querySelector('.og-item-content').click(); // cross Bröd
    await sleep(30);
    const removePromise = card._removeItem('i1'); // queues behind toggle
    await card._openList('L2', 'Biltema');
    await removePromise;
    await sleep(300);
    const removes = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/remove_item');
    check('queued remove: sends originating list id, Biltema untouched',
      removes.length === 1 && removes[0].list_id === 'L1'
      && !itemsByList.L1.some(i => i.name === 'Bröd')
      && !card._itemListMap['bröd']
      && text(card).includes('Spik') && !text(card).includes('Bröd'));
  }


  /* 31. Uncategorized add opens the category picker */
  const catBtn = (card, name) => [...root(card).querySelectorAll('.og-category-item')]
    .find(b => b.dataset.category === name);
  {
    // Master-row tap on uncategorized Kaffe, choose Skafferi.
    const { window, card, callMsgs } = makeCard({ delay: 60 });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'kaf';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    addRow(card, 'Kaffe').click();
    check('cat prompt: annotation immediate, picker not yet open',
      addRow(card, 'Kaffe').textContent.includes('On Shopping List list')
      && card._view === 'add');
    await sleep(700);
    check('cat prompt: picker opens for Kaffe after add lands',
      card._view === 'categories' && text(card).includes('Kaffe')
      && !!catBtn(card, 'Skafferi') && !catBtn(card, 'Uncategorized')
      && root(card).querySelector('.og-category-header-title').textContent === 'Kaffe'
      && root(card).querySelector('.og-category-header-subtitle').textContent === 'Choose a category'
      && root(card).querySelector('#og-cat-back').textContent.includes('Back')
      && root(card).querySelector('#og-cat-keep').textContent === 'Keep uncategorized');
    catBtn(card, 'Skafferi').click();
    await sleep(150);
    const input2 = root(card).querySelector('#og-add-input');
    const setCalls = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/set_item_category');
    check('cat prompt: choice saved, back in add view, text selected',
      card._view === 'add' && input2.value === 'kaf'
      && input2.selectionStart === 0 && input2.selectionEnd === 3
      && setCalls.length === 1 && setCalls[0].item_name === 'Kaffe'
      && setCalls[0].category_name === 'Skafferi'
      && card._masterCategories['kaffe'] === 'Skafferi'
      && addRow(card, 'Kaffe').textContent.includes('On Shopping List list'));
    await card._poll();
    await sleep(100);
    check('cat prompt: category survives poll',
      card._masterCategories['kaffe'] === 'Skafferi'
      && card._items.find(i => i.name === 'Kaffe').category_id === 'c2');
    // Now categorized: duplicate tap must not reopen the picker.
    addRow(card, 'Kaffe').click();
    await sleep(700);
    check('cat prompt: categorized duplicate tap opens no picker',
      card._view === 'add'
      && addRowName(card, 'Kaffe') === 'Kaffe (2)');
  }
  {
    // Categorized item: no picker, flow unchanged.
    const { card } = makeCard({ delay: 60 });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Mjölk').click();
    await sleep(700);
    check('cat prompt: categorized tap opens no picker',
      card._view === 'add'
      && addRow(card, 'Mjölk').textContent.includes('On Shopping List list'));
  }
  {
    // Enter with a brand-new item, choose a category.
    const { window, card, callMsgs } = makeCard({ delay: 60 });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Tahini';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    await sleep(700);
    check('cat prompt enter: picker opens for new item',
      card._view === 'categories' && text(card).includes('Tahini'));
    catBtn(card, 'Skafferi').click();
    await sleep(150);
    const input2 = root(card).querySelector('#og-add-input');
    const setCalls = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/set_item_category');
    check('cat prompt enter: saved after add, selection kept',
      card._view === 'add' && input2.value === 'Tahini'
      && input2.selectionStart === 0 && input2.selectionEnd === 6
      && setCalls.length === 1 && setCalls[0].item_name === 'Tahini'
      && setCalls[0].category_name === 'Skafferi'
      && card._masterCategories['tahini'] === 'Skafferi');
    // The add call must precede the category call, so the master
    // entry exists when the category is set.
    const types = callMsgs.map(m => m.type);
    check('cat prompt enter: category set only after add landed',
      types.indexOf('ourgroceries_kiosk/add_item')
        < types.indexOf('ourgroceries_kiosk/set_item_category'));
  }
  {
    // Choosing Uncategorized skips without sending anything.
    const { window, card, callMsgs } = makeCard({ delay: 60 });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Quinoa';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    await sleep(700);
    check('cat prompt skip: picker opens', card._view === 'categories');
    root(card).querySelector('#og-cat-keep').click();
    await sleep(150);
    check('cat prompt skip: back in add view, nothing sent, still uncategorized',
      card._view === 'add'
      && !callMsgs.some(m => m.type === 'ourgroceries_kiosk/set_item_category')
      && !card._masterCategories['quinoa']
      && addRow(card, 'Quinoa').textContent.includes('On Shopping List list'));
  }
  {
    // Failed add: no picker.
    const { card } = makeCard({ delay: 60, failAdd: true });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Kaffe').click();
    await sleep(700);
    check('cat prompt fail: no picker, error shown, annotation rolled back',
      card._view === 'add'
      && root(card).querySelector('#og-add-toast')
        .textContent.includes('Failed to add "Kaffe"')
      && !addRow(card, 'Kaffe').textContent.includes('On Shopping List'));
  }
  {
    // Add from the list view (autocomplete caller): picker returns
    // to the list, item grouped under the chosen category.
    const { card } = makeCard({ delay: 60 });
    await sleep(800);
    const addPromise = card._addItem('Kaffe');
    await sleep(700);
    check('cat prompt list: picker opens from list view',
      card._view === 'categories' && text(card).includes('Kaffe'));
    catBtn(card, 'Skafferi').click();
    await sleep(200);
    await addPromise;
    check('cat prompt list: back on list, Kaffe under Skafferi',
      card._view === 'list' && text(card).includes('Skafferi')
      && text(card).includes('Kaffe')
      && card._masterCategories['kaffe'] === 'Skafferi');
  }


  {
    // Edit-view picker has the same structure; Back changes
    // nothing, Keep uncategorized clears the existing category.
    const { card, callMsgs } = makeCard({ delay: 60 });
    await sleep(800);
    const menuBtn = [...root(card).querySelectorAll('.og-item-menu-btn')]
      .find(b => b.closest('.og-item')
        && b.closest('.og-item').textContent.includes('Bröd'));
    menuBtn.click();
    await sleep(30);
    root(card).querySelector('#og-edit-cat-btn').click();
    await sleep(30);
    check('cat picker edit: item-name title, subtitle, footer, no Uncategorized row',
      card._view === 'categories'
      && root(card).querySelector('.og-category-header-title').textContent === 'Bröd'
      && root(card).querySelector('.og-category-header-subtitle').textContent === 'Choose a category'
      && root(card).querySelector('#og-cat-back').textContent.includes('Back')
      && root(card).querySelector('#og-cat-keep').textContent === 'Keep uncategorized'
      && !catBtn(card, 'Uncategorized')
      && catBtn(card, 'Mejeri').classList.contains('selected'));
    root(card).querySelector('#og-cat-back').click();
    await sleep(30);
    check('cat picker edit: Back returns unchanged',
      text(card).includes('Item Details')
      && root(card).querySelector('#og-edit-cat-name').textContent === 'Mejeri'
      && !callMsgs.some(m => m.type === 'ourgroceries_kiosk/set_item_category'));
    root(card).querySelector('#og-edit-cat-btn').click();
    await sleep(30);
    root(card).querySelector('#og-cat-keep').click();
    await sleep(150);
    const setCalls = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/set_item_category');
    check('cat picker edit: Keep uncategorized clears category',
      text(card).includes('Item Details')
      && root(card).querySelector('#og-edit-cat-name').textContent === 'Uncategorized'
      && setCalls.length === 1 && setCalls[0].item_name === 'Bröd'
      && setCalls[0].category_name === ''
      && !card._masterCategories['bröd']);
  }


  /* 32. Copilot round: quantity name sent in full, rollback re-renders */
  {
    const { window, card, callMsgs } = makeCard({ delay: 60 });
    await sleep(800);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    const input = root(card).querySelector('#og-add-input');
    input.focus();
    input.value = 'Kaffe (2)';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true }));
    await sleep(700);
    check('cat qty: picker title shows base name',
      card._view === 'categories'
      && root(card).querySelector('.og-category-header-title').textContent === 'Kaffe');
    catBtn(card, 'Skafferi').click();
    await sleep(150);
    const setCalls = callMsgs.filter(
      m => m.type === 'ourgroceries_kiosk/set_item_category');
    check('cat qty: full quantity name sent so list item matches',
      setCalls.length === 1 && setCalls[0].item_name === 'Kaffe (2)'
      && card._masterCategories['kaffe'] === 'Skafferi');
  }
  {
    const failOnce = { 'ourgroceries_kiosk/set_item_category': 1 };
    const { card } = makeCard({ delay: 60, failOnce });
    await sleep(800);
    const addPromise = card._addItem('Kaffe');
    await sleep(700);
    catBtn(card, 'Skafferi').click();
    await sleep(300);
    await addPromise;
    check('cat rollback: list re-rendered without rejected category',
      card._view === 'list' && !card._masterCategories['kaffe']
      && !text(card).includes('Skafferi')
      && text(card).includes('Uncategorized')
      && text(card).includes('Failed to set category for "Kaffe"'));
  }

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
  process.exit(failures ? 1 : 0);
})().catch(err => { console.error(err); process.exit(2); });
