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
              categories: ['Mejeri'], master_categories: { 'mjölk': 'Mejeri' },
              category_id_map: { c1: 'Mejeri' },
              category_name_to_id: { mejeri: 'c1' },
              master_items: [
                { name: 'Mjölk', added_count: 10, photo_url: '', note: '' },
                { name: 'Bröd', added_count: 5, photo_url: '', note: '' },
                { name: 'Ägg', added_count: 3, photo_url: '', note: '' },
                { name: 'Sallad', added_count: 2, photo_url: '', note: '' },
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
                category_id: 'c1', note: '', photo_url: '' });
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

  /* 3. Optimistic add: annotation on tap, Added toast after reply */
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
    check('focus stays in input', root(card).activeElement === input);
    check('master-list tap: no Added toast before cloud reply',
      noAddedToast(card));
    // Poll during add view must not touch the input
    card._poll();
    await sleep(50);
    check('poll in add view: typed text untouched',
      input.value === 'mjöl');
    await sleep(900); // add + refresh + poll settle
    check('after cloud reply: annotation still there',
      [...root(card).querySelectorAll('.og-add-view-item')]
        .find(b => b.dataset.name === 'Mjölk')
        .textContent.includes('On Shopping List list'));
    const toast = root(card).querySelector('#og-add-toast');
    check('master-list tap: Added toast with Edit after cloud reply',
      toast && toast.classList.contains('visible')
      && toast.textContent.includes('Added "Mjölk"')
      && !!root(card).querySelector('#og-toast-edit'));
  }

  /* 4. Enter path clears the field and shows the Added toast */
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
    check('enter: field cleared', input.value === '');
    check('enter: no Added toast before cloud reply', noAddedToast(card));
    await sleep(400);
    const toast = root(card).querySelector('#og-add-toast');
    check('enter: Added toast after cloud reply',
      toast && toast.textContent.includes('Added "Ägg"'));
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

  /* 7. Add from list view (autocomplete caller): Added status;
        edit reachable via the item row's menu button */
  {
    const { card } = makeCard({ delay: 50 });
    await sleep(400);
    await card._addItem('Ägg');
    check('list-view add: item on list, Added status shown',
      text(card).includes('Ägg')
      && text(card).includes('Added "Ägg"'));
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

  /* Helpers for the add-view rows used below */
  const addRow = (card, name) => [...root(card).querySelectorAll('.og-add-view-item')]
    .find(b => b.dataset.name === name);
  const addRowName = (card, name) => {
    const row = addRow(card, name);
    const el = row && row.querySelector('.og-add-view-item-name');
    return el ? el.textContent : null;
  };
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

  /* 15. Overlapping adds: one failure rolls back only itself */
  {
    const { card } = makeCard({ delay: 30, addDelays: [250, 250] });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Sallad').click();
    addRow(card, 'Sallad').click();
    check('overlap: two quick taps annotate immediately',
      addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    await sleep(900);
    check('overlap: annotation still there after both settle',
      addRow(card, 'Sallad').textContent.includes('On Shopping List list')
      && card._items.some(i => i.name === 'Sallad (2)'));
  }
  for (const failIndex of [0, 1]) {
    const { card } = makeCard({ delay: 30, addDelays: [200, 200],
      failAddCalls: new Set([failIndex]) });
    await sleep(400);
    root(card).querySelector('#og-add-trigger').click();
    await sleep(50);
    addRow(card, 'Sallad').click();
    addRow(card, 'Sallad').click();
    check(`overlap fail ${failIndex}: optimistic annotation first`,
      addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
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
    check('overlap both fail: optimistic annotation first',
      addRow(card, 'Sallad').textContent.includes('On Shopping List list'));
    await sleep(900);
    check('overlap both fail: annotation fully rolled back',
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
    check('overlap both fail: no row/annotation for new item',
      !addRow(card, 'Kardemumma') && !card._itemListMap['kardemumma']);
  }


  /* 26. Stale initial-fetch failure must not erase a reconciled add;
         add view opened during load gets annotations on arrival */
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
    check('add during load: row plain before items arrive',
      addRowName(card, 'Mjölk') === 'Mjölk');
    await openPromise;
    await sleep(100);
    check('add during load: annotation shown when items arrive',
      addRow(card, 'Mjölk').textContent.includes('On Shopping List list'));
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

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
  process.exit(failures ? 1 : 0);
})().catch(err => { console.error(err); process.exit(2); });
