/**
 * OurGroceries Kiosk Card v4.0.0
 * HACS Lovelace card for kitchen tablet kiosks.
 * Communicates via WebSocket API — no todo entities, no shell commands.
 * Vanilla HTMLElement / Shadow DOM — no build step.
 */

const OG_CARD_VERSION = '0.1.21';

/* ------------------------------------------------------------------ */
/*  Themes                                                             */
/* ------------------------------------------------------------------ */

const THEMES = {
  citrus:    { headerBg:'#81a51d', categoryBg:'#d3bb19', pageBg:'#fdf8e8', itemBg:'#fff8e8', textPrimary:'#333333', crossedOffBg:'#f5f0d8', crossedOffText:'#888888' },
  dark:      { headerBg:'#2a5828', categoryBg:'#2a5828', pageBg:'#0c1a0c', itemBg:'#152015', textPrimary:'#ffffff', crossedOffBg:'#0a140a', crossedOffText:'#666666' },
  light:     { headerBg:'#3d7a28', categoryBg:'#3d7a28', pageBg:'#eef5ee', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#ddeedd', crossedOffText:'#888888' },
  berries:   { headerBg:'#c068a0', categoryBg:'#7068b8', pageBg:'#f5f0f8', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#ebe5f0', crossedOffText:'#888888' },
  chestnut:  { headerBg:'#7a3028', categoryBg:'#c49060', pageBg:'#f8f3ee', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#f0e8e0', crossedOffText:'#888888' },
  festival:  { headerBg:'#e85870', categoryBg:'#90c020', pageBg:'#fdf5f5', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#f5eaea', crossedOffText:'#888888' },
  grapevine: { headerBg:'#787a18', categoryBg:'#aabb18', pageBg:'#f8f8ee', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#f0f0e0', crossedOffText:'#888888' },
  ice:       { headerBg:'#2898b8', categoryBg:'#50bed8', pageBg:'#eef8fc', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#e0f0f8', crossedOffText:'#888888' },
  miami:     { headerBg:'#3aa8a0', categoryBg:'#f06080', pageBg:'#eef8f8', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#e0f0f0', crossedOffText:'#888888' },
  old_glory: { headerBg:'#1a3a8c', categoryBg:'#b83820', pageBg:'#f0f2f8', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#e0e5f0', crossedOffText:'#888888' },
  peacock:   { headerBg:'#2d7878', categoryBg:'#3a9890', pageBg:'#eef4f4', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#e0ecec', crossedOffText:'#888888' },
  tangerine: { headerBg:'#e87022', categoryBg:'#d08030', pageBg:'#fdf5ee', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#f5e8d8', crossedOffText:'#888888' },
  vino:      { headerBg:'#6a2028', categoryBg:'#c06070', pageBg:'#f8f0f2', itemBg:'#ffffff', textPrimary:'#333333', crossedOffBg:'#f0e0e5', crossedOffText:'#888888' },
};

function _getSystemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function _resolveTheme(name) {
  if (name === 'system') return THEMES[_getSystemTheme()];
  return THEMES[name] || THEMES.citrus;
}

/* ------------------------------------------------------------------ */
/*  Editor (card configuration UI)                                     */
/* ------------------------------------------------------------------ */

class OurGroceriesKioskCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
    this._hass = null;
    this._lists = [];
    this._listsFetched = false;
    this._rendered = false;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._listsFetched && hass && hass.connection) {
      this._listsFetched = true;
      hass.connection.sendMessagePromise({ type: 'ourgroceries_kiosk/get_lists' })
        .then(result => { this._lists = result.lists || []; this._render(); })
        .catch(() => {});
    }
  }

  setConfig(config) {
    this._config = { ...config };
    if (!this._rendered) this._render();
  }

  _render() {
    this._rendered = true;
    if (this.shadowRoot) this.shadowRoot.innerHTML = '';
    else this.attachShadow({ mode: 'open' });

    const root = this.shadowRoot;
    const themeOptions = ['system', ...Object.keys(THEMES)].map(t =>
      `<option value="${t}" ${this._config.theme === t ? 'selected' : ''}>${t}</option>`
    ).join('');

    // Determine current shopping list selection from config
    const shoppingListValue = this._config.list_mode === 'single' && this._config.locked_list
      ? this._config.locked_list : '__all__';
    const showDefault = shoppingListValue === '__all__';

    const sortedLists = [...this._lists].sort((a, b) => a.name.localeCompare(b.name));

    const shoppingListOptions = [
      `<option value="__all__" ${shoppingListValue === '__all__' ? 'selected' : ''}>All lists</option>`,
      ...sortedLists.map(l =>
        `<option value="${l.name}" ${shoppingListValue === l.name ? 'selected' : ''}>${l.name}</option>`
      ),
    ].join('');

    const defaultListOptions = [
      `<option value="" ${!this._config.default_list ? 'selected' : ''}>None</option>`,
      ...sortedLists.map(l =>
        `<option value="${l.name}" ${this._config.default_list === l.name ? 'selected' : ''}>${l.name}</option>`
      ),
    ].join('');

    root.innerHTML = `
      <style>
        .editor { padding: 16px; font-family: var(--paper-font-body1_-_font-family, sans-serif); }
        .row { margin-bottom: 12px; }
        label { display: block; font-weight: 500; margin-bottom: 4px; font-size: 14px; }
        .hint { font-size: 12px; color: var(--secondary-text-color, #666); margin-top: 2px; }
        input, select { width: 100%; box-sizing: border-box; padding: 8px; border: 1px solid var(--divider-color, #ccc); border-radius: 4px; font-size: 14px; background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); }
      </style>
      <div class="editor">
        <div class="row">
          <label>Theme</label>
          <select id="theme">${themeOptions}</select>
        </div>
        <div class="row">
          <label>Shopping List</label>
          <select id="shopping_list">${shoppingListOptions}</select>
        </div>
        <div class="row" id="default-row" style="${showDefault ? '' : 'display:none'}">
          <label>Default List (optional)</label>
          <select id="default_list">${defaultListOptions}</select>
        </div>
        <div class="row">
          <label>Admin PIN</label>
          <input type="text" inputmode="numeric" id="admin_pin" value="${this._config.admin_pin || ''}" placeholder="e.g. 1234">
          <div class="hint">Lets non-admin users unlock list settings on the card via the gear icon.</div>
        </div>
      </div>
    `;

    const fire = () => {
      this.dispatchEvent(new CustomEvent('config-changed', {
        detail: { config: { ...this._config } }, bubbles: true, composed: true,
      }));
    };

    root.getElementById('theme').addEventListener('change', e => {
      this._config.theme = e.target.value;
      fire();
    });

    root.getElementById('shopping_list').addEventListener('change', e => {
      const value = e.target.value;
      if (value === '__all__') {
        this._config.list_mode = 'all';
        this._config.locked_list = '';
      } else {
        this._config.list_mode = 'single';
        this._config.locked_list = value;
        this._config.default_list = '';
      }
      fire();
      // Show/hide the default list row
      const defaultRow = root.getElementById('default-row');
      if (defaultRow) defaultRow.style.display = value === '__all__' ? '' : 'none';
    });

    root.getElementById('default_list').addEventListener('change', e => {
      this._config.default_list = e.target.value;
      fire();
    });

    root.getElementById('admin_pin').addEventListener('input', e => {
      const val = e.target.value.replace(/\D/g, '');
      e.target.value = val;
      this._config.admin_pin = val;
      fire();
    });
  }
}

/* ------------------------------------------------------------------ */
/*  Main Card                                                          */
/* ------------------------------------------------------------------ */

class OurGroceriesKioskCard extends HTMLElement {
  static getConfigElement() { return document.createElement('ourgroceries-kiosk-card-editor'); }
  static getStubConfig() { return { theme: 'citrus', list_mode: 'all' }; }

  constructor() {
    super();
    this._config = {};
    this._hass = null;

    // Data
    this._lists = [];
    this._items = [];
    this._masterCategories = {};
    this._allCategories = [];
    this._categoryNameToId = {};
    this._categoryIdMap = {};
    this._masterItems = [];
    this._masterNotes = {};
    this._itemListMap = {};

    // State
    this._currentListId = null;
    this._currentListName = '';
    this._view = 'loading'; // loading, wizard, lists, list, add, edit, categories, settings
    this._editingItem = null;
    this._editItemCategory = null;
    // Category picker opened by adding an uncategorized item: where
    // to return afterwards, plus a queue when several uncategorized
    // adds settle while the picker is already open.
    this._categoryPickerReturn = null;
    this._categoryPromptQueue = [];
    // Recent category choices, reapplied over categories replies
    // whose fetch started before the choice was made.
    this._recentCategoryChoices = {};
    this._settingsUnlocked = false;
    this._editNameDirty = false;
    this._autocompleteIdx = -1;
    this._statusTimeoutId = null;
    this._pollId = null;
    this._pollInFlight = false;
    this._itemsListId = null;
    this._itemsGeneration = 0;
    this._itemsLoading = false;
    // Items typed in the add view that the (cached) master list does
    // not know yet; they get a local add-view row so the add is
    // visibly confirmed even without an "Added" toast.
    this._localAddItems = [];
    // Outstanding optimistic membership changes, reconciled into
    // item-list-map replies (see _applyItemListMap), plus a short log
    // of recent changes so a map fetch that started before a tap
    // cannot overwrite it after the tap has settled.
    this._pendingMembership = [];
    this._membershipChanges = [];
    this._mapFetchSeq = 0;
    // In-flight adds, per list+item, so overlapping taps roll back
    // only their own contribution.
    this._pendingAdds = {};
    this._pendingAddCountByList = {};
    // In-flight mutations per list.  Item reads wait for these and
    // retry if one starts mid-read, so a pre-mutation reply can
    // never overwrite optimistic rows/quantities.
    this._pendingMutationsByList = {};
    this._mutationEpochByList = {};
    this._mutationWaitersByList = {};
    // Same-item mutations serialize on a per-item chain, so a
    // rollback can never restore an earlier operation's optimistic
    // state over a newer one.
    this._itemMutationChains = {};
    this._itemMutationPending = {};
    this._quantityTotalsCache = null;
    this._lastSnapshotJson = '';
    this._domBuilt = false;
    this._addViewHtmlCache = null;
    this._wizardStep = 1;
    this._HISTORY_KEY = 'og-kiosk-history-v4';
    this._MAX_HISTORY = 500;

    // System theme listener
    this._mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this._onSystemThemeChange = () => { if (this._config.theme === 'system') this._applyTheme(); };
    this._onViewportResize = () => this._applyAdminAddViewHeight();
    this._onVisibilityChange = () => {
      // Polling pauses while hidden (see _poll); refresh as soon as the
      // card is visible again instead of waiting for the next tick.
      if (!document.hidden && this._domBuilt) this._poll();
    };
  }

  connectedCallback() {
    this._mediaQuery.addEventListener('change', this._onSystemThemeChange);
    window.addEventListener('resize', this._onViewportResize);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this._onViewportResize);
    }
    if (this._domBuilt) this._startPolling();
  }

  disconnectedCallback() {
    this._mediaQuery.removeEventListener('change', this._onSystemThemeChange);
    window.removeEventListener('resize', this._onViewportResize);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this._onViewportResize);
    }
    this._stopPolling();
    if (this._statusTimeoutId) clearTimeout(this._statusTimeoutId);
  }

  setConfig(config) {
    this._config = {
      theme: config.theme || 'citrus',
      list_mode: config.list_mode || 'all',
      locked_list: config.locked_list || '',
      default_list: config.default_list || '',
      admin_pin: config.admin_pin || '',
      density: config.density || 'default',
    };
    // Overlay per-device localStorage overrides on top of YAML defaults
    try {
      const local = JSON.parse(localStorage.getItem('og-kiosk-device-config') || '{}');
      if (local.theme) this._config.theme = local.theme;
      if (local.list_mode) this._config.list_mode = local.list_mode;
      if (local.locked_list !== undefined) this._config.locked_list = local.locked_list;
      if (local.default_list !== undefined) this._config.default_list = local.default_list;
      if (local.density) this._config.density = local.density;
    } catch (_) { /* ignore corrupt localStorage */ }
    if (this._domBuilt) { this._applyTheme(); this._applyDensity(); }
  }

  getCardSize() { return 8; }

  set hass(hass) {
    const firstSet = !this._hass;
    this._hass = hass;
    this.classList.toggle('og-admin', !!(hass && hass.user && hass.user.is_admin));
    if (firstSet) {
      this._buildDom();
      this._initialLoad();
    }
  }

  get hass() { return this._hass; }

  /* ---- WebSocket helpers ---- */

  async _ws(type, data = {}) {
    if (!this._hass || !this._hass.connection) throw new Error('No HA connection');
    return await this._hass.connection.sendMessagePromise({ type, ...data });
  }

  _beginMutation(listId) {
    if (!listId) return;
    this._pendingMutationsByList[listId] =
      (this._pendingMutationsByList[listId] || 0) + 1;
    this._mutationEpochByList[listId] =
      (this._mutationEpochByList[listId] || 0) + 1;
  }

  _endMutation(listId) {
    if (!listId) return;
    this._pendingMutationsByList[listId] =
      Math.max(0, (this._pendingMutationsByList[listId] || 0) - 1);
    this._mutationEpochByList[listId] =
      (this._mutationEpochByList[listId] || 0) + 1;
    if (!this._pendingMutationsByList[listId]) {
      const waiters = this._mutationWaitersByList[listId] || [];
      delete this._mutationWaitersByList[listId];
      waiters.forEach(resolve => resolve());
    }
  }

  // Serialize mutations of the same item: cross then immediately
  // uncross, with both requests failing, must end at the server
  // state — not at the first operation's optimistic state, which
  // is what the second rollback would otherwise restore.
  _enqueueItemMutation(itemId, run) {
    const pending = this._itemMutationPending[itemId] || 0;
    this._itemMutationPending[itemId] = pending + 1;
    let result;
    if (pending === 0) {
      // Nothing in flight for this item: run synchronously so the
      // optimistic update lands on the tap, as before.
      try {
        result = Promise.resolve(run());
      } catch (err) {
        result = Promise.reject(err);
      }
    } else {
      const previous = this._itemMutationChains[itemId]
        || Promise.resolve();
      result = previous.catch(() => {}).then(run);
    }
    this._itemMutationChains[itemId] = result.catch(() => {});
    result.catch(() => {}).then(() => {
      this._itemMutationPending[itemId] -= 1;
    });
    return result;
  }

  _registerItemChain(itemId, promise) {
    this._itemMutationPending[itemId] =
      (this._itemMutationPending[itemId] || 0) + 1;
    this._itemMutationChains[itemId] = promise.catch(() => {});
    promise.catch(() => {}).then(() => {
      this._itemMutationPending[itemId] -= 1;
    });
  }

  async _waitForMutations(listId) {
    while (this._pendingMutationsByList[listId]) {
      await new Promise(resolve => {
        (this._mutationWaitersByList[listId]
          || (this._mutationWaitersByList[listId] = [])).push(resolve);
      });
    }
  }

  // Fetch a list's items without ever accepting a reply that may
  // predate a mutation: wait for in-flight mutations of that list
  // before reading, and retry if one starts (or finishes) while the
  // read is in flight.  Otherwise a stale reply overwrites
  // optimistic rows/quantities and visibly undoes a cross-off or
  // removal until the next poll.
  async _fetchListItems(listId) {
    for (let attempt = 0; attempt < 5; attempt++) {
      await this._waitForMutations(listId);
      const epoch = this._mutationEpochByList[listId] || 0;
      const result = await this._ws(
        'ourgroceries_kiosk/get_list_items', { list_id: listId });
      if ((this._mutationEpochByList[listId] || 0) === epoch
        && !this._pendingMutationsByList[listId]) {
        return result;
      }
    }
    return null;
  }

  /* ---- Initial load ---- */

  _applyCategories(catResult) {
    this._masterCategories = catResult.master_categories || {};
    // A categories fetch that started before a category choice
    // must not overwrite it when it lands afterwards.
    const now = Date.now();
    for (const [key, choice] of Object.entries(
      this._recentCategoryChoices)) {
      if (now - choice.at > 120000) {
        delete this._recentCategoryChoices[key];
      } else if (choice.category) {
        this._masterCategories[key] = choice.category;
      } else {
        delete this._masterCategories[key];
      }
    }
    this._allCategories = catResult.categories || [];
    this._categoryNameToId = catResult.category_name_to_id || {};
    this._categoryIdMap = catResult.category_id_map || {};
    this._masterItems = catResult.master_items || [];
    this._masterNotes = {};
    for (const mi of this._masterItems) { if (mi.note) this._masterNotes[this._itemKey(mi.name)] = mi.note; }
    // Local rows for typed items retire once the master list knows
    // the item; until then they survive categories refreshes (the
    // backend caches master data for minutes).
    const masterKeys = new Set(this._masterItems.map(
      mi => this._itemKey(typeof mi === 'string' ? mi : mi.name)));
    this._localAddItems = this._localAddItems.filter(
      name => !masterKeys.has(this._itemKey(name)));
    this._invalidateAddViewCache();
  }

  _targetListName() {
    if (this._config.list_mode === 'single' && this._config.locked_list) {
      return this._config.locked_list;
    }
    return this._config.default_list || '';
  }

  /* ---- Last-known snapshot (stale-while-revalidate) ----
   * The OurGroceries cloud takes ~120 ms per command even on a warm
   * connection, and the master list alone can take ~1 s, so rendering
   * only after fresh data arrives always feels slow next to the native
   * app.  Like the native app, render the last known data immediately
   * and refresh it in the background. */

  _snapshotKey() {
    const userId = (this._hass && this._hass.user && this._hass.user.id) || 'anon';
    const target = this._targetListName() || '__all__';
    return `og-kiosk-snapshot-v1:${userId}:${target.toLowerCase()}`;
  }

  _saveSnapshot() {
    try {
      const snapshot = {
        saved_at: Date.now(),
        lists: this._lists,
        // Temporary pending rows have no real id; never restore one.
        items: this._items.filter(i => !i.pending),
        items_list_id: this._itemsListId,
        current_list_id: this._currentListId,
        current_list_name: this._currentListName,
        master_categories: this._masterCategories,
        all_categories: this._allCategories,
        category_name_to_id: this._categoryNameToId,
        category_id_map: this._categoryIdMap,
        master_items: this._masterItems,
        local_add_items: this._localAddItems,
        item_list_map: this._itemListMap,
      };
      const json = JSON.stringify(snapshot);
      // Skip the write when nothing changed (polls hit this often).
      // saved_at changes every time, so compare without it.
      const { saved_at, ...rest } = snapshot;
      const comparable = JSON.stringify(rest);
      if (comparable === this._lastSnapshotJson) return;
      this._lastSnapshotJson = comparable;
      localStorage.setItem(this._snapshotKey(), json);
    } catch (_) { /* localStorage full or unavailable */ }
  }

  _restoreSnapshot() {
    try {
      const raw = localStorage.getItem(this._snapshotKey());
      if (!raw) return false;
      const snapshot = JSON.parse(raw);
      if (!snapshot || !Array.isArray(snapshot.lists)) return false;
      // A week-old snapshot is still a better first paint than a
      // spinner; anything older is likely a different household setup.
      if (Date.now() - (snapshot.saved_at || 0) > 7 * 24 * 3600 * 1000) return false;

      const target = this._targetListName();
      if (target) {
        if (!snapshot.current_list_id
          || (snapshot.current_list_name || '').toLowerCase() !== target.toLowerCase()) {
          return false;
        }
      }

      this._lists = snapshot.lists || [];
      this._items = snapshot.items || [];
      this._itemsListId = snapshot.items_list_id || null;
      this._currentListId = snapshot.current_list_id || null;
      this._currentListName = snapshot.current_list_name || '';
      this._masterCategories = snapshot.master_categories || {};
      this._allCategories = snapshot.all_categories || [];
      this._categoryNameToId = snapshot.category_name_to_id || {};
      this._categoryIdMap = snapshot.category_id_map || {};
      this._masterItems = snapshot.master_items || [];
      this._localAddItems = Array.isArray(snapshot.local_add_items)
        ? snapshot.local_add_items.filter(n => typeof n === 'string' && n.trim())
        : [];
      this._masterNotes = {};
      for (const mi of this._masterItems) { if (mi.note) this._masterNotes[this._itemKey(mi.name)] = mi.note; }
      this._itemListMap = this._normalizeItemListMap(snapshot.item_list_map);
      this._invalidateAddViewCache();
      return true;
    } catch (_) {
      return false;
    }
  }

  async _initialLoad() {
    const targetName = this._targetListName();
    const isWizard = !this._config.theme || this._config.theme === '';

    // First paint from the last known snapshot, if we have one.
    let renderedFromSnapshot = false;
    if (!isWizard && this._restoreSnapshot()) {
      if (targetName && this._currentListId) this._renderListView();
      else this._renderLists();
      renderedFromSnapshot = true;
    }

    // Fetch lists and categories together.  When a snapshot told us
    // which list to open, fetch its items in the same roundtrip wave
    // instead of waiting for the lists first.
    let loadFailed = false;
    const loadGeneration = this._itemsGeneration;
    // Capture which list the snapshot items request is for: the user
    // may open another list (whose own fetch may even land first)
    // before this reply arrives, and it must not overwrite that list.
    const snapshotListId = renderedFromSnapshot ? this._currentListId : null;
    try {
      const itemsPromise = snapshotListId
        ? this._fetchListItems(snapshotListId)
            .catch(() => null)
        : Promise.resolve(null);
      const [listsResult, catResult, itemsResult] = await Promise.all([
        this._ws('ourgroceries_kiosk/get_lists'),
        this._ws('ourgroceries_kiosk/get_categories'),
        itemsPromise,
      ]);
      this._lists = listsResult.lists || [];
      this._applyCategories(catResult);
      if (itemsResult && this._currentListId === snapshotListId
        && this._itemsGeneration === loadGeneration) {
        this._items = itemsResult.items || [];
        this._itemsListId = snapshotListId;
        this._itemsLoading = false;
      }
    } catch (err) {
      console.error('OG Kiosk: initial load failed', err);
      loadFailed = true;
      if (!renderedFromSnapshot) this._lists = [];
    }

    if (isWizard) {
      this._wizardStep = 1;
      this._renderWizard();
    } else if (!renderedFromSnapshot) {
      if (targetName) {
        await this._navigateToListByName(targetName);
      } else {
        this._renderLists();
      }
    } else if (!loadFailed) {
      // Refresh the snapshot view in place.  Views the user may already
      // have moved into (add/edit/settings) keep their DOM — and with
      // it focus and text selection in the add input — untouched.
      if (targetName && this._currentListId === snapshotListId) {
        // Only reconcile the snapshot's target list while the user is
        // still on it.  A different current list here means they
        // navigated away during revalidation, not that the target
        // was recreated — never pull them back or swap the list
        // underneath their add/edit view.
        const list = this._lists.find(
          l => l.name.toLowerCase() === targetName.toLowerCase());
        if (!list) {
          if (this._view === 'list') this._renderLists();
        } else if (list.id !== this._currentListId) {
          // List was recreated since the snapshot: open the real one.
          if (this._view === 'list') await this._openList(list.id, list.name);
          else { this._currentListId = list.id; this._currentListName = list.name; }
        } else if (this._view === 'list') {
          this._renderListItems();
        }
      } else if (this._view === 'lists') {
        this._renderLists();
      }
      if (this._view === 'add') {
        // Master data just arrived: rebuild the add list, then restore
        // the filter for whatever the user has typed meanwhile.  The
        // input element itself is not replaced, so its focus and text
        // selection survive.
        const root = this._getRoot();
        const input = root && root.querySelector('#og-add-input');
        this._populateAddViewItems();
        if (input && input.value) this._filterAddViewItems(input.value.trim());
        this._refreshAddViewItems();
      }
    }

    this._startPolling();
    this._saveSnapshot();

    // Load item-list-map in the background (fetches all lists' items)
    this._fetchItemListMap();
  }

  async _navigateToListByName(name) {
    const list = this._lists.find(l => l.name.toLowerCase() === name.toLowerCase());
    if (list) {
      await this._openList(list.id, list.name);
    } else {
      this._renderLists();
    }
  }

  /* ---- Polling ---- */

  _startPolling() {
    this._stopPolling();
    this._pollId = setInterval(() => this._poll(), 30000);
  }

  _stopPolling() {
    if (this._pollId) { clearInterval(this._pollId); this._pollId = null; }
  }

  async _poll() {
    // Never stack polls, and don't burn cloud requests while nobody is
    // looking; visibilitychange triggers an immediate poll on return.
    if (this._pollInFlight || document.hidden) return;
    this._pollInFlight = true;
    try {
      // Fetch lists + categories in parallel; item-list-map loads separately
      // to avoid blocking the main poll update.
      const [listsResult, catResult] = await Promise.all([
        this._ws('ourgroceries_kiosk/get_lists'),
        this._ws('ourgroceries_kiosk/get_categories'),
      ]);
      this._lists = listsResult.lists || [];
      this._applyCategories(catResult);

      if (this._view === 'lists') this._renderLists();
      else if (this._view === 'list' && this._currentListId) {
        await this._refreshListItems();
      } else if (this._view === 'add' && this._currentListId) {
        const listId = this._currentListId;
        const generation = this._itemsGeneration;
        try {
          const result = await this._fetchListItems(listId);
          // A tap during the fetch already updated quantity/annotation
          // optimistically; this reply predates it and must not win.
          // Neither may it land in another list opened meanwhile.
          if (result && this._currentListId === listId
            && this._itemsGeneration === generation) {
            this._items = result.items || [];
            this._itemsListId = listId;
            this._refreshAddViewItems();
          }
        } catch (_) {}
      }
      this._saveSnapshot();

      // Refresh item-list-map in the background (expensive call)
      this._fetchItemListMap();
    } catch (err) {
      console.warn('OG Kiosk: poll failed', err);
    } finally {
      this._pollInFlight = false;
    }
  }

  async _refreshListItems() {
    if (!this._currentListId) return;
    const listId = this._currentListId;
    const generation = this._itemsGeneration;
    try {
      const result = await this._fetchListItems(listId);
      if (!result) return;
      if (this._currentListId !== listId) return;
      if (this._itemsGeneration !== generation) return;
      this._items = result.items || [];
      this._itemsListId = listId;
      this._itemsLoading = false;
      this._renderListItems();
      this._saveSnapshot();
    } catch (err) {
      console.warn('OG Kiosk: refresh items failed', err);
    }
  }

  /* ---- DOM construction ---- */

  _buildDom() {
    if (this.shadowRoot) this.shadowRoot.innerHTML = '';
    else this.attachShadow({ mode: 'open' });

    this.shadowRoot.innerHTML = `
      <style>${this._buildStyles()}</style>
      <ha-card>
        <div id="og-root" class="og-root">
          <div class="og-loading">
            <div class="og-loading-spinner"></div>
          </div>
        </div>
      </ha-card>
    `;
    this._domBuilt = true;
    this._applyTheme();
    this._applyDensity();
  }

  _applyDensity() {
    this.classList.toggle('og-comfortable', this._config.density === 'comfortable');
    this.classList.toggle('og-compact', this._config.density === 'compact');
  }

  _applyTheme() {
    const t = _resolveTheme(this._config.theme);
    this.style.setProperty('--header-bg', t.headerBg);
    this.style.setProperty('--category-bg', t.categoryBg);
    this.style.setProperty('--page-bg', t.pageBg);
    this.style.setProperty('--item-bg', t.itemBg);
    this.style.setProperty('--text-primary', t.textPrimary);
    this.style.setProperty('--text-on-accent', '#ffffff');
    this.style.setProperty('--accent-color', t.headerBg);
    this.style.setProperty('--crossed-off-bg', t.crossedOffBg);
    this.style.setProperty('--crossed-off-text', t.crossedOffText);
    this.style.setProperty('--badge-bg', t.headerBg);
    // Divider: slightly darker/lighter than page bg
    const isDark = t.textPrimary === '#ffffff';
    this.style.setProperty('--divider-color', isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)');
    this.style.setProperty('--overlay-bg', isDark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.45)');
    this.style.setProperty('--snackbar-bg', isDark ? '#f5f5f5' : '#323232');
    this.style.setProperty('--snackbar-text', isDark ? '#333' : '#fff');
  }

  _getRoot() { return this.shadowRoot && this.shadowRoot.getElementById('og-root'); }

  _setView(v) {
    this._view = v;
    this.classList.toggle('og-adding', v === 'add');
  }

  _isAdmin() {
    return !!(this._hass && this._hass.user && this._hass.user.is_admin);
  }

  _applyAdminAddViewHeight() {
    if (this._view !== 'add' || !this._isAdmin()) return;
    const root = this._getRoot();
    const el = root && root.querySelector('.og-add-view-scroll');
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    const available = Math.max(240, vh - Math.max(0, rect.top) - 8);
    el.style.maxHeight = available + 'px';
  }

  /* ---- View: List of Lists ---- */

  _renderLists() {
    const root = this._getRoot();
    if (!root) return;
    this._setView('lists');

    let html = `
      <div class="og-header">
        <span class="og-header-title">Shopping Lists</span>
        <button class="og-header-icon-btn" id="og-settings-btn" aria-label="Settings">
          <svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84a.48.48 0 00-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87a.48.48 0 00.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
        </button>
      </div>
      <div class="og-lists-container">
    `;

    const sorted = [...this._lists].sort((a, b) => a.name.localeCompare(b.name));
    for (const list of sorted) {
      html += `
        <button class="og-list-row" data-list-id="${this._escAttr(list.id)}" data-list-name="${this._escAttr(list.name)}">
          <span class="og-list-row-name">${this._escHtml(list.name)}</span>
          ${list.item_count > 0 ? `<span class="og-list-row-badge">${list.item_count}</span>` : ''}
        </button>
      `;
    }

    if (sorted.length === 0) {
      html += '<div class="og-empty">No lists found</div>';
    }

    html += '</div>';
    root.innerHTML = html;

    root.querySelectorAll('.og-list-row').forEach(btn => {
      btn.addEventListener('click', () => {
        this._openList(btn.dataset.listId, btn.dataset.listName);
      });
    });

    const settingsBtn = root.querySelector('#og-settings-btn');
    if (settingsBtn) settingsBtn.addEventListener('click', () => this._renderSettings());
  }

  async _openList(listId, listName) {
    // Render immediately (with the items we already have for this list,
    // or a spinner) instead of leaving the previous view up while the
    // cloud roundtrip completes.
    if (this._itemsListId !== listId) {
      this._items = [];
      this._itemsLoading = true;
    }
    // Switching lists invalidates item replies still in flight for
    // the previous list (they also check the current list id).
    if (this._currentListId !== listId) this._itemsGeneration += 1;
    this._currentListId = listId;
    this._currentListName = listName;
    this._renderListView();

    const generation = this._itemsGeneration;
    try {
      const result = await this._fetchListItems(listId);
      if (!result) return;
      if (this._currentListId !== listId) return;
      if (this._itemsGeneration !== generation) return;
      this._items = result.items || [];
      this._itemsListId = listId;
    } catch (err) {
      console.error('OG Kiosk: failed to load list', err);
      if (this._currentListId !== listId) return;
      // A stale failure must not erase newer state (e.g. an item
      // added and reconciled while this fetch was pending).
      if (this._itemsGeneration !== generation) return;
      this._items = [];
      this._itemsListId = listId;
    }
    this._itemsLoading = false;
    if (this._view === 'list') this._renderListItems();
    // The user may already be in the add view, whose rows rendered
    // before quantities arrived; refresh them in place (the input
    // element, focus and selection are untouched).
    this._refreshAddViewItems();
    this._saveSnapshot();
  }

  /* ---- View: List Items ---- */

  _renderListView() {
    const root = this._getRoot();
    if (!root) return;
    this._setView('list');

    const showBack = this._config.list_mode !== 'single';

    let html = `
      <div class="og-header">
        ${showBack ? `
          <button class="og-header-back-btn" id="og-back-btn" aria-label="Back">
            <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
          </button>
        ` : ''}
        <span class="og-header-title">${this._escHtml(this._currentListName)}</span>
        <button class="og-header-icon-btn" id="og-settings-btn" aria-label="Settings">
          <svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84a.48.48 0 00-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87a.48.48 0 00.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
        </button>
      </div>
      <div class="og-list-view-body">
        <div class="og-add-item-row" id="og-add-trigger">
          <div class="og-input-wrapper">
            <input type="text" placeholder="Add an item..." readonly />
          </div>
        </div>
        <div id="og-status" class="og-status hidden"></div>
        <div id="og-items-container" class="og-items-container"></div>
        <div id="og-crossed-container" class="og-crossed-container"></div>
      </div>
      <div id="og-confirm-overlay" class="confirm-overlay hidden">
        <div class="confirm-dialog">
          <p id="og-confirm-text"></p>
          <div class="confirm-buttons">
            <button id="og-confirm-cancel" class="confirm-btn cancel-btn">Cancel</button>
            <button id="og-confirm-ok" class="confirm-btn remove-btn">Delete</button>
          </div>
        </div>
      </div>
    `;

    root.innerHTML = html;
    this._bindListViewEvents();
    this._renderListItems();
  }

  _bindListViewEvents() {
    const root = this._getRoot();
    if (!root) return;

    const backBtn = root.querySelector('#og-back-btn');
    if (backBtn) backBtn.addEventListener('click', () => {
      this._currentListId = null;
      this._renderLists();
    });

    const settingsBtn = root.querySelector('#og-settings-btn');
    if (settingsBtn) settingsBtn.addEventListener('click', () => this._renderSettings());

    const addTrigger = root.querySelector('#og-add-trigger');
    if (addTrigger) addTrigger.addEventListener('click', () => {
      // Show immediate visual feedback, then render on next frame
      addTrigger.classList.add('og-tapped');
      requestAnimationFrame(() => this._showAddView());
    });
  }

  _renderListItems() {
    this._prebuildAddViewHtml();
    const root = this._getRoot();
    if (!root) return;
    const container = root.querySelector('#og-items-container');
    const crossedContainer = root.querySelector('#og-crossed-container');
    if (!container || !crossedContainer) return;

    if (this._itemsLoading && this._items.length === 0) {
      container.innerHTML = '<div class="og-loading"><div class="og-loading-spinner"></div></div>';
      crossedContainer.innerHTML = '';
      return;
    }

    const active = this._items.filter(i => !i.crossed_off);
    const crossedOff = this._items.filter(i => i.crossed_off);

    // Active items grouped by category
    let html = '';
    const grouped = this._groupByCategory(active);
    const categoryNames = Object.keys(grouped).sort((a, b) =>
      a === 'Uncategorized' ? 1 : b === 'Uncategorized' ? -1 :
      a.toLowerCase().localeCompare(b.toLowerCase())
    );

    for (const cat of categoryNames) {
      const items = grouped[cat].sort((a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      );

      html += `<div class="og-category-bar">${this._escHtml(cat)}</div>`;

      for (const item of items) {
        const note = item.note || this._masterNotes[this._itemKey(item.name)] || '';
        // A just-added item carries a temporary id until the cloud
        // reply reconciles it; acting on that id would send an id
        // OurGroceries cannot identify, so the row is inert (and
        // dimmed) until the real id arrives.
        const pending = !!item.pending;
        html += `
          <div class="og-item${pending ? ' og-item-pending' : ''}" data-id="${this._escAttr(item.id)}"${pending ? ' aria-disabled="true"' : ''}>
            <div class="og-item-content" data-id="${this._escAttr(item.id)}">
              <span class="og-item-name">${this._escHtml(item.name)}</span>
              ${note ? `<span class="og-item-note">${this._escHtml(note)}</span>` : ''}
            </div>
            ${item.photo_id ? `<img class="og-item-thumb" src="/api/ourgroceries_kiosk/photo/${this._escAttr(item.photo_id)}" data-photo-id="${this._escAttr(item.photo_id)}" data-name="${this._escAttr(item.name)}" alt="" loading="lazy" />` : ''}
            <button class="og-item-menu-btn" data-id="${this._escAttr(item.id)}" aria-label="Edit"${pending ? ' disabled' : ''}>
              <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>
            </button>
          </div>
        `;
      }
    }

    if (active.length === 0 && crossedOff.length === 0) {
      html = '<div class="og-empty">Tap the bar above to add an item.</div>';
    }

    container.innerHTML = html;

    // Bind tap-to-cross-off on item content area
    container.querySelectorAll('.og-item-content').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (el.closest('.og-item-pending')) return;
        this._toggleCrossedOff(el.dataset.id, true);
      });
    });

    // Bind thumbnail tap to open image lightbox
    container.querySelectorAll('.og-item-thumb').forEach(img => {
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        this._showImageLightbox(`/api/ourgroceries_kiosk/photo/${img.dataset.photoId}`, img.dataset.name);
      });
    });

    // Bind three-dot menu
    container.querySelectorAll('.og-item-menu-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._showEditView(btn.dataset.id);
      });
    });

    // Crossed-off items
    let crossedHtml = '';
    if (crossedOff.length > 0) {
      const sorted = [...crossedOff].sort((a, b) => (a.crossed_off_at || 0) - (b.crossed_off_at || 0));
      for (const item of sorted) {
        crossedHtml += `
          <div class="og-crossed-item" data-id="${this._escAttr(item.id)}">
            <span class="og-crossed-name">${this._escHtml(item.name)}</span>
            <button class="og-item-menu-btn crossed" data-id="${this._escAttr(item.id)}" aria-label="Edit">
              <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>
            </button>
          </div>
        `;
      }
      crossedHtml += `
        <div class="og-crossed-actions">
          <button class="og-crossed-action-btn" id="og-delete-crossed">
            <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
            <span>Delete all crossed-off items</span>
          </button>
          <button class="og-crossed-action-btn" id="og-uncross-all">
            <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg>
            <span>Uncross-off all items</span>
          </button>
        </div>
      `;
    }
    crossedContainer.innerHTML = crossedHtml;

    // Bind crossed-off item name taps → uncross single item
    crossedContainer.querySelectorAll('.og-crossed-name').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const itemDiv = el.closest('.og-crossed-item');
        if (itemDiv) this._toggleCrossedOff(itemDiv.dataset.id, false);
      });
    });

    // Bind three-dot on crossed-off items
    crossedContainer.querySelectorAll('.og-item-menu-btn.crossed').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._showEditView(btn.dataset.id);
      });
    });

    // Bind crossed-off action buttons
    const deleteBtn = crossedContainer.querySelector('#og-delete-crossed');
    if (deleteBtn) deleteBtn.addEventListener('click', () => {
      const count = this._items.filter(i => i.crossed_off).length;
      this._showListConfirm(
        `Delete ${count} crossed-off item${count !== 1 ? 's' : ''}?`,
        'Delete',
        () => this._deleteCrossedOff(),
      );
    });

    const uncrossBtn = crossedContainer.querySelector('#og-uncross-all');
    if (uncrossBtn) uncrossBtn.addEventListener('click', () => this._uncrossOffAll());
  }

  _groupByCategory(items) {
    const groups = {};
    for (const item of items) {
      const cat = this._masterCategories[this._itemKey(item.name)] || (item.category_id && this._categoryIdMap[item.category_id]) || 'Uncategorized';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(item);
    }
    return groups;
  }

  /* ---- Cross-off actions ----
   * All mutations update local state (including the item->list map
   * behind the "On X list" annotations) optimistically and roll back
   * on failure.  Previously the map was only refreshed by the 30 s
   * poll, so e.g. a just-added item did not show as "On Shopping List
   * list" until the next poll cycle. */

  /* Quantity lives in the item name itself: the server merges a
   * duplicate add into "sallad (2)", and the list view renders that
   * name as-is.  Identity is therefore the base name — the map, the
   * master-list rows and duplicate detection all key on it, while the
   * add row shows the current list's quantity as "sallad (2)". */

  _itemKey(name) {
    return this._parseQuantity((name || '').trim()).baseName.toLowerCase();
  }

  _normalizeItemListMap(map) {
    const normalized = {};
    for (const [name, lists] of Object.entries(map || {})) {
      const key = this._itemKey(name);
      if (!key || !Array.isArray(lists)) continue;
      normalized[key] = normalized[key] || [];
      for (const listName of lists) {
        if (!normalized[key].includes(listName)) normalized[key].push(listName);
      }
    }
    return normalized;
  }

  _fetchItemListMap() {
    const fetchSeq = ++this._mapFetchSeq;
    this._ws('ourgroceries_kiosk/get_item_list_map')
      .then(map => {
        this._applyItemListMap(map, fetchSeq);
        this._saveSnapshot();
      })
      .catch(() => {});
  }

  // Track an optimistic membership change while its cloud command
  // is in flight, so map replies reconcile exactly the outstanding
  // changes instead of trusting (possibly stale) local items over
  // fresher data from e.g. the native app.
  _beginMembership(listName, name, present) {
    const entry = { listName, key: this._itemKey(name), present };
    this._pendingMembership.push(entry);
    return entry;
  }

  _endMembership(entry) {
    const index = this._pendingMembership.indexOf(entry);
    if (index >= 0) this._pendingMembership.splice(index, 1);
    // A map fetch that started during the mutation may still return
    // pre-mutation membership after it succeeds.  Record the final
    // local membership (success or rollback outcome, as currently
    // reflected in the map) at the completion-time fetch sequence,
    // so that fetch reconciles it instead of going stale.
    this._membershipChanges.push({
      seq: this._mapFetchSeq,
      listName: entry.listName,
      key: entry.key,
      present: (this._itemListMap[entry.key] || [])
        .includes(entry.listName),
    });
    if (this._membershipChanges.length > 200) {
      this._membershipChanges.splice(
        0, this._membershipChanges.length - 200);
    }
  }

  _applyMembership(map, { listName, key, present }) {
    if (!key || !listName) return;
    const lists = map[key] || [];
    if (present && !lists.includes(listName)) {
      map[key] = [...lists, listName];
    } else if (!present && lists.includes(listName)) {
      const remaining = lists.filter(l => l !== listName);
      if (remaining.length > 0) map[key] = remaining;
      else delete map[key];
    }
  }

  _applyItemListMap(map, fetchSeq) {
    // A slower, older fetch must not overwrite a newer one.
    if (fetchSeq !== undefined && fetchSeq !== this._mapFetchSeq) return;
    const normalized = this._normalizeItemListMap(map);
    // The fetch may predate an optimistic tap.  Reconcile only the
    // changes made since this fetch started, plus any still in
    // flight; everything else in the reply is authoritative, even
    // where local items are stale (e.g. settings/edit was open
    // while the native app changed the list).
    for (const change of this._membershipChanges) {
      if (fetchSeq === undefined || change.seq >= fetchSeq) {
        this._applyMembership(normalized, change);
      }
    }
    for (const entry of this._pendingMembership) {
      this._applyMembership(normalized, entry);
    }
    if (fetchSeq !== undefined) {
      // Changes this fetch started after are reflected in it (or
      // superseded by the pending entries above).
      this._membershipChanges = this._membershipChanges.filter(
        change => change.seq >= fetchSeq);
    }
    this._itemListMap = normalized;
    this._refreshAddViewItems();
  }

  // Base-name quantity totals for the current list, built once per
  // items state.  Add-view rendering asks for every master row
  // (2,000+ on a long-lived account); rescanning the shopping list
  // per row meant hundreds of thousands of quantity parses per
  // refresh on the UI thread.
  _quantityTotals() {
    const cache = this._quantityTotalsCache;
    if (cache && cache.items === this._items
      && cache.generation === this._itemsGeneration
      && cache.itemsListId === this._itemsListId
      && cache.currentListId === this._currentListId) {
      return cache.totals;
    }
    const totals = {};
    if (!this._itemsListId || this._itemsListId === this._currentListId) {
      for (const item of this._items) {
        if (item.crossed_off) continue;
        const parsed = this._parseQuantity(item.name.trim());
        const key = parsed.baseName.toLowerCase();
        totals[key] = (totals[key] || 0) + parsed.quantity;
      }
    }
    this._quantityTotalsCache = {
      items: this._items,
      generation: this._itemsGeneration,
      itemsListId: this._itemsListId,
      currentListId: this._currentListId,
      totals,
    };
    return totals;
  }

  _currentListQuantity(name) {
    return this._quantityTotals()[this._itemKey(name)] || 0;
  }

  _addViewDisplayName(name, key, totals) {
    const quantity = totals
      ? (totals[key || this._itemKey(name)] || 0)
      : this._currentListQuantity(name);
    return quantity > 1
      ? this._formatWithQuantity(this._parseQuantity(name.trim()).baseName, quantity)
      : name.trim();
  }

  _setOnList(name, listName, present) {
    const key = this._itemKey(name);
    if (!key || !listName) return;
    const lists = this._itemListMap[key] || [];
    if (present && !lists.includes(listName)) {
      this._itemListMap[key] = [...lists, listName];
    } else if (!present && lists.includes(listName)) {
      const remaining = lists.filter(l => l !== listName);
      if (remaining.length > 0) this._itemListMap[key] = remaining;
      else delete this._itemListMap[key];
    } else {
      return;
    }
    this._membershipChanges.push(
      { seq: this._mapFetchSeq, listName, key, present });
    if (this._membershipChanges.length > 200) {
      this._membershipChanges.splice(
        0, this._membershipChanges.length - 200);
    }
    this._refreshAddViewItems();
  }

  // Rollbacks bump the items generation only while their list is
  // still displayed; bumping it after navigation would invalidate
  // the newly opened list's in-flight fetch and leave it empty.
  _bumpItemsGenerationIfCurrent(listId) {
    if (this._currentListId === listId) this._itemsGeneration += 1;
  }

  _renderListItemsIfCurrent(listId) {
    if (this._currentListId === listId && this._view === 'list') {
      this._renderListItems();
    }
  }

  _toggleCrossedOff(itemId, crossOff) {
    // Capture the originating list and item before enqueueing: a
    // queued toggle that executes after navigation must still act
    // on its own list, not be dropped or use the new list's context.
    const context = {
      listId: this._currentListId,
      listName: this._currentListName,
      item: this._items.find(i => i.id === itemId) || null,
    };
    return this._enqueueItemMutation(
      itemId, () => this._toggleCrossedOffNow(itemId, crossOff, context));
  }

  async _toggleCrossedOffNow(itemId, crossOff, context) {
    const listId = context ? context.listId : this._currentListId;
    const listName = context ? context.listName : this._currentListName;
    if (!listId) return;
    const item = (this._currentListId === listId
      ? this._items.find(i => i.id === itemId) : null)
      || (context && context.item);
    if (!item || item.pending || item.deleted) return;
    const previous = item.crossed_off;
    const previousAt = item.crossed_off_at;
    this._bumpItemsGenerationIfCurrent(listId);
    item.crossed_off = crossOff;
    item.crossed_off_at = crossOff ? Date.now() : 0;
    const membership = this._beginMembership(listName, item.name, !crossOff);
    this._beginMutation(listId);
    this._setOnList(item.name, listName, !crossOff);
    this._renderListItemsIfCurrent(listId);
    try {
      await this._ws('ourgroceries_kiosk/toggle_crossed_off', {
        list_id: listId, item_id: itemId, cross_off: crossOff,
      });
      this._saveSnapshot();
    } catch (err) {
      console.error('OG Kiosk: toggle crossed off failed', err);
      this._bumpItemsGenerationIfCurrent(listId);
      // Only roll the row back if it is still the displayed object;
      // a refresh/navigation since then already shows server state.
      if (this._currentListId === listId && this._items.includes(item)) {
        item.crossed_off = previous;
        item.crossed_off_at = previousAt;
      }
      this._setOnList(item.name, listName, !previous);
      this._renderListItemsIfCurrent(listId);
    } finally {
      this._endMembership(membership);
      this._endMutation(listId);
    }
  }

  async _deleteCrossedOff() {
    if (!this._currentListId) return;
    const listId = this._currentListId;
    // Serialize with item mutations: an uncross still in flight
    // means the server still sees the item as crossed off, so
    // deleting now would permanently remove an item the user just
    // restored (and a cross-off in flight could survive on the
    // server while vanishing locally).  Register the bulk
    // operation in every current item's chain first, so later
    // same-item mutations queue behind the deletion instead of
    // overtaking it, then wait for everything that preceded it
    // and recompute the crossed-off set from settled state.
    const captured = [...this._items];
    const prior = captured
      .map(i => this._itemMutationChains[i.id])
      .filter(Boolean);
    let releaseBulk;
    const bulk = new Promise(resolve => { releaseBulk = resolve; });
    captured.forEach(item => this._registerItemChain(item.id, bulk));
    try {
      if (prior.length > 0) await Promise.allSettled(prior);
      // Mutations that started while waiting (e.g. on an item
      // added meanwhile) must settle too; loop until the list is
      // quiet, then proceed synchronously so nothing new can
      // slip in before the delete command.
      for (;;) {
        await this._waitForMutations(listId);
        // Only items added meanwhile can still be busy: captured
        // items' later mutations queue behind this deletion.
        const busy = (this._currentListId === listId
          ? this._items : []).filter(item =>
            !captured.includes(item)
            && (this._itemMutationPending[item.id] || 0) > 0);
        if (busy.length === 0
            && !this._pendingMutationsByList[listId]) break;
        await Promise.allSettled(busy
          .map(i => this._itemMutationChains[i.id]).filter(Boolean));
      }
      const source = this._currentListId === listId
        ? this._items : captured;
      // Remember exactly what was removed, and where, so a
      // failure rolls back only those entries — not changes made
      // meanwhile (e.g. a successfully added item), and never
      // into another list opened in the meantime.
      const removed = [];
      source.forEach((item, index) => {
        if (item.crossed_off && !item.deleted) {
          removed.push({ item, index });
        }
      });
      if (removed.length === 0) return;
      this._beginMutation(listId);
      try {
        if (this._currentListId === listId) {
          this._itemsGeneration += 1;
          this._items = this._items.filter(i => !i.crossed_off);
          this._refreshAddViewItems();
          this._renderListItems();
        }
        await this._ws('ourgroceries_kiosk/delete_crossed_off',
          { list_id: listId });
        removed.forEach(({ item }) => { item.deleted = true; });
        this._saveSnapshot();
      } catch (err) {
        console.error('OG Kiosk: delete crossed off failed', err);
        this._bumpItemsGenerationIfCurrent(listId);
        if (this._currentListId === listId) {
          const restored = [...this._items];
          for (const { item, index } of removed) {
            if (!restored.some(i => i.id === item.id)) {
              restored.splice(Math.min(index, restored.length), 0, item);
            }
          }
          this._items = restored;
          this._refreshAddViewItems();
          this._renderListItemsIfCurrent(listId);
        }
      } finally {
        this._endMutation(listId);
      }
    } finally {
      releaseBulk();
    }
  }

  async _uncrossOffAll() {
    if (!this._currentListId) return;
    const listId = this._currentListId;
    const listName = this._currentListName;
    // Serialize with same-item mutations already in flight, then
    // re-evaluate which captured items are actually crossed off.
    // The bulk action belongs to its originating list even if the
    // user navigates away while it waits.
    const captured = this._items.filter(
      i => i.crossed_off && !i.pending && !i.deleted);
    const prior = captured
      .map(i => this._itemMutationChains[i.id])
      .filter(Boolean);
    if (prior.length > 0) await Promise.allSettled(prior);
    const crossed = captured.filter(
      i => i.crossed_off && !i.pending && !i.deleted);
    if (crossed.length === 0) return;
    const memberships = crossed.map(
      item => this._beginMembership(listName, item.name, true));
    const run = async () => {
    this._beginMutation(listId);
    this._bumpItemsGenerationIfCurrent(listId);
    crossed.forEach(item => {
      item.crossed_off = false;
      item.crossed_off_at = 0;
      this._setOnList(item.name, listName, true);
    });
    this._renderListItemsIfCurrent(listId);
    try {
      const results = await Promise.allSettled(crossed.map(item =>
        this._ws('ourgroceries_kiosk/toggle_crossed_off', {
          list_id: listId, item_id: item.id, cross_off: false,
        })
      ));
      const failed = crossed.filter(
        (_, index) => results[index].status === 'rejected');
      if (failed.length > 0) {
        console.error('OG Kiosk: uncross all failed for',
          failed.map(item => item.name).join(', '));
        this._bumpItemsGenerationIfCurrent(listId);
        // Roll back only the items whose command actually failed,
        // against the originating list's annotation.
        failed.forEach(item => {
          if (this._currentListId === listId && this._items.includes(item)) {
            item.crossed_off = true;
          }
          this._setOnList(item.name, listName, false);
        });
        this._renderListItemsIfCurrent(listId);
      }
      this._saveSnapshot();
    } finally {
      memberships.forEach(entry => this._endMembership(entry));
      this._endMutation(listId);
    }
    };
    const bulk = run();
    // Later same-item mutations queue behind the bulk operation,
    // so its rollback cannot overwrite a newer successful toggle.
    crossed.forEach(item => this._registerItemChain(item.id, bulk));
    return bulk;
  }

  /* ---- Image lightbox ---- */

  _showImageLightbox(imageUrl, itemName) {
    const root = this._getRoot();
    if (!root) return;
    const existing = root.querySelector('.og-image-lightbox');
    if (existing) existing.remove();
    const lightbox = document.createElement('div');
    lightbox.className = 'og-image-lightbox';
    lightbox.innerHTML = `
      <div class="og-lightbox-header">
        <button class="og-lightbox-back-btn" id="og-lightbox-back" aria-label="Back">
          <svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
        </button>
        <span class="og-lightbox-title">${this._escHtml(itemName)}</span>
      </div>
      <div class="og-lightbox-body">
        <img class="og-lightbox-img" src="${this._escAttr(imageUrl)}" alt="${this._escAttr(itemName)}" />
      </div>
    `;
    lightbox.querySelector('#og-lightbox-back').addEventListener('click', () => lightbox.remove());
    lightbox.querySelector('.og-lightbox-body').addEventListener('click', () => lightbox.remove());
    root.appendChild(lightbox);
  }

  /* ---- Add / Remove item ---- */

  _selectAddInputText() {
    // After choosing an item, mark the typed text in full so the next
    // thing typed replaces it instead of appending to it.  Only when
    // the user actually typed something: tapping items with an empty
    // field must not pop the keyboard up.  Called synchronously from
    // the tap/Enter handler, before any await, and nothing in the
    // add/poll refresh paths replaces the input element, so focus and
    // selection survive the background updates.
    const root = this._getRoot();
    const input = root && root.querySelector('#og-add-input, #og-input');
    if (!input || !input.value) return;
    input.focus({ preventScroll: true });
    input.select();
    try { input.setSelectionRange(0, input.value.length); } catch (_) {}
  }

  // After the last in-flight add for a list settles, replace the
  // optimistic rows with server data (real ids/quantities).  While
  // another add is still pending its optimistic contribution is not
  // on the server yet, so refreshing then could overwrite it; that
  // add refreshes when it settles instead.
  async _refreshItemsAfterAdds(listId) {
    if (this._pendingAddCountByList[listId]) return;
    const generation = this._itemsGeneration;
    try {
      const result = await this._fetchListItems(listId);
      if (result && this._currentListId === listId
        && this._itemsGeneration === generation) {
        this._items = result.items || [];
        this._itemsListId = listId;
        this._renderListItemsIfCurrent(listId);
        this._refreshAddViewItems();
      }
    } catch (_) {}
  }

  // Category name for an item, matched on the base name so a
  // quantity variant ("sallad (2)") finds the master entry
  // ("sallad").  '' means Uncategorized.
  _categoryForItem(name) {
    const key = this._itemKey(name);
    if (this._masterCategories[key]) return this._masterCategories[key];
    const item = this._items.find(i => this._itemKey(i.name) === key);
    return (item && item.category_id
      && this._categoryIdMap[item.category_id]) || '';
  }

  // Adding an item without a category opens the category picker
  // for it, so the category can be set right away instead of via
  // Item Details later.  Called only after the add has succeeded
  // server-side: the master entry then exists, so the category
  // choice cannot be lost, and a failed add never opens the
  // picker.  If the user has already moved on (another list, edit,
  // settings) the picker does not yank them back.
  _maybePromptCategory(prompt) {
    if (this._categoryForItem(prompt.name)) return;
    if (this._view === 'categories') {
      const queued = this._categoryPromptQueue.some(
        p => p.listId === prompt.listId
          && this._itemKey(p.name) === this._itemKey(prompt.name));
      if (!queued) this._categoryPromptQueue.push(prompt);
      return;
    }
    if (this._currentListId !== prompt.listId) return;
    if (this._view !== 'add' && this._view !== 'list') return;
    const root = this._getRoot();
    const input = root && root.querySelector('#og-add-input');
    this._editingItem = { name: prompt.name };
    this._editItemCategory = 'Uncategorized';
    this._renderCategoryPicker({
      name: prompt.name,
      fullName: prompt.fullName || prompt.name,
      listId: prompt.listId,
      returnView: this._view,
      // Preserve whatever is typed right now (usually the text
      // that was just chosen, fully selected) so returning from
      // the picker lands exactly where the user left off.
      inputValue: input ? input.value : '',
    });
  }

  _openNextCategoryPrompt() {
    const next = this._categoryPromptQueue.shift();
    if (next) this._maybePromptCategory(next);
  }

  // Leave the add-prompt picker (back, Uncategorized, or a chosen
  // category) and return to the view the add came from.
  _closeCategoryPicker(context) {
    this._categoryPickerReturn = null;
    this._editingItem = null;
    if (context.returnView === 'add'
      && this._currentListId === context.listId) {
      this._showAddView({ inputValue: context.inputValue });
    } else {
      this._renderListView();
    }
    this._openNextCategoryPrompt();
  }

  async _addItem(name) {
    if (!this._currentListId) return;
    const listId = this._currentListId;
    const listName = this._currentListName;
    const parsed = this._parseQuantity(name.trim());
    const key = parsed.baseName.toLowerCase();
    const wasOnList = (this._itemListMap[key] || []).includes(listName);
    const existing = this._items.find(
      i => !i.crossed_off && this._itemKey(i.name) === key);

    // Track this add's own contribution: overlapping taps on the
    // same item share the optimistic row/annotation, so a failure
    // must roll back only what this tap added.
    const pendingKey = `${listId}:${key}`;
    const pending = this._pendingAdds[pendingKey]
      || (this._pendingAdds[pendingKey] = {
        // Baseline membership is captured only when the group is
        // created: a later overlapping tap reads the first tap's
        // optimistic annotation, and treating that as pre-existing
        // would keep the annotation even if every add fails.
        count: 0, succeeded: 0, wasOnList, localRow: false,
        // Prompt for a category only when this add actually puts a
        // new, uncategorized item on the list.  A duplicate tap
        // that merely raises the quantity of an item already on
        // the list does not prompt again — it already had its
        // chance when first added.  The prompt is claimed by the
        // first overlapping tap that succeeds, so a failed first
        // tap does not lose it when a second tap lands the item.
        prompt: (!existing && !wasOnList && !this._categoryForItem(name))
          ? { name: parsed.baseName, fullName: name.trim(), listId } : null,
        promptClaimed: false,
      });
    pending.count += 1;
    this._pendingAddCountByList[listId] =
      (this._pendingAddCountByList[listId] || 0) + 1;
    const membership = this._beginMembership(listName, name, true);
    this._beginMutation(listId);

    // Optimistic update, synchronously on tap: the "On X list"
    // annotation and the list itself reflect the add immediately,
    // not after the cloud roundtrip (or the next 30 s poll).  A
    // duplicate add merges server-side into quantity in the name
    // ("sallad" -> "sallad (2)"), so mirror that here: the add row
    // must show "sallad (2)" on the second tap, not plain "sallad"
    // until the list view is reopened.
    this._itemsGeneration += 1;
    let tempItem = null;
    if (existing) {
      const current = this._parseQuantity(existing.name.trim());
      existing.name = this._formatWithQuantity(
        current.baseName, current.quantity + parsed.quantity);
      this._renderListItemsIfCurrent(listId);
    } else {
      const categoryName = this._masterCategories[key] || '';
      tempItem = {
        id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        crossed_off: false,
        crossed_off_at: 0,
        category_id: this._categoryNameToId[categoryName.toLowerCase()] || '',
        note: this._masterNotes[key] || '',
        photo_id: '',
        // Inert in the list view until the real id arrives.
        pending: true,
      };
      this._items = [...this._items, tempItem];
      this._renderListItemsIfCurrent(listId);
    }
    this._setOnList(name, listName, true);
    // An item the master list does not know yet (typed + Enter, and
    // master data is cached for minutes) has no add-view row to
    // carry the annotation, so give it a local one: that row is the
    // visible confirmation, with no toast on top of the list.
    const isKnown = this._masterItems.some(
      mi => this._itemKey(typeof mi === 'string' ? mi : mi.name) === key)
      || this._localAddItems.some(n => this._itemKey(n) === key);
    if (!isKnown) {
      this._localAddItems = [...this._localAddItems, parsed.baseName];
      pending.localRow = true;
      if (this._view === 'add') {
        const root = this._getRoot();
        const input = root && root.querySelector('#og-add-input');
        this._populateAddViewItems();
        if (input && input.value.trim()) {
          this._filterAddViewItems(input.value.trim());
        }
      }
    }
    // _setOnList is a no-op when the item was already on the list
    // (the duplicate-tap case), so refresh the row explicitly.
    this._refreshAddViewItems();
    this._selectAddInputText();
    // No "Added" toast: the "On X list" annotation above already
    // confirms the add on tap, so a toast would only cover the list.

    let succeeded = false;
    try {
      await this._ws('ourgroceries_kiosk/add_item', { list_id: listId, name });
      succeeded = true;
      pending.succeeded += 1;
      this._addToHistory(name);
    } catch (err) {
      console.error('OG Kiosk: add item failed', err);
      this._bumpItemsGenerationIfCurrent(listId);
      // Roll back only this tap's quantity.  A duplicate add
      // mutated the existing row object, so adjust that object
      // even if it is not currently displayed — e.g. a removal
      // of the same row is in flight and will restore this very
      // object if it fails; skipping the rollback then would
      // resurrect the failed add's quantity.  If a refresh
      // already replaced the row with server data, adjusting the
      // detached object is harmless.  A temporary row, by
      // contrast, is only rolled back while displayed.
      const local = tempItem || existing;
      if (local && (existing || (this._currentListId === listId
          && this._items.includes(local)))) {
        const current = this._parseQuantity(local.name.trim());
        const quantity = current.quantity - parsed.quantity;
        if (quantity < 1) {
          if (this._currentListId === listId) {
            this._items = this._items.filter(i => i !== local);
          }
        } else {
          local.name = this._formatWithQuantity(current.baseName, quantity);
        }
        this._renderListItemsIfCurrent(listId);
      }
      // The annotation goes only when no other add for this item is
      // still pending or has succeeded, and it was not on the list
      // before these taps.
      if (pending.count <= 1 && pending.succeeded === 0
        && !pending.wasOnList) {
        this._setOnList(name, listName, false);
        if (pending.localRow) {
          this._localAddItems = this._localAddItems.filter(
            n => this._itemKey(n) !== key);
          if (this._view === 'add') {
            const root = this._getRoot();
            const input = root && root.querySelector('#og-add-input');
            this._populateAddViewItems();
            if (input && input.value.trim()) {
              this._filterAddViewItems(input.value.trim());
            }
          }
        }
      }
      this._refreshAddViewItems();
      if (this._currentListId === listId && this._view === 'add') {
        this._showAddViewError(`Failed to add "${name}"`);
      } else if (this._currentListId === listId) {
        this._showStatus(`Failed to add "${name}"`, 'error');
      }
    } finally {
      pending.count -= 1;
      this._pendingAddCountByList[listId] -= 1;
      if (pending.count <= 0) delete this._pendingAdds[pendingKey];
      this._endMembership(membership);
      this._endMutation(listId);
    }
    // Uncategorized item landed: offer the category picker now
    // that the master entry exists server-side.  The items refresh
    // below waits for mutations, so a category chosen in the
    // picker is applied before the refresh reads the list back.
    if (succeeded && pending.prompt && !pending.promptClaimed) {
      pending.promptClaimed = true;
      this._maybePromptCategory(pending.prompt);
    }
    // Replace temporary rows with real server data once the last
    // overlapping add settles (also after a failure, so a succeeded
    // overlapping add does not stay a pending temporary row).
    await this._refreshItemsAfterAdds(listId);
    if (succeeded) this._saveSnapshot();
  }

  _removeItem(itemId) {
    // Capture the originating list and item before enqueueing, so a
    // queued removal never sends this item's id with another list's
    // id after navigation.
    const index = this._items.findIndex(i => i.id === itemId);
    const context = {
      listId: this._currentListId,
      listName: this._currentListName,
      index,
      item: index >= 0 ? this._items[index] : null,
    };
    return this._enqueueItemMutation(
      itemId, () => this._removeItemNow(itemId, context));
  }

  async _removeItemNow(itemId, context) {
    const listId = context ? context.listId : this._currentListId;
    const listName = context ? context.listName : this._currentListName;
    if (!listId) return;
    const currentIndex = this._currentListId === listId
      ? this._items.findIndex(i => i.id === itemId) : -1;
    const item = (currentIndex >= 0 ? this._items[currentIndex] : null)
      || (context && context.item);
    const index = currentIndex >= 0
      ? currentIndex : (context ? context.index : -1);
    if (item && item.pending) return;
    const name = item ? item.name : 'item';

    // Optimistic removal with rollback on failure.  Local items are
    // only touched while the originating list is displayed.
    this._beginMutation(listId);
    let membership = null;
    if (item) {
      this._bumpItemsGenerationIfCurrent(listId);
      let stillActive = false;
      if (this._currentListId === listId) {
        this._items = this._items.filter(i => i.id !== itemId);
        stillActive = this._items.some(
          i => !i.crossed_off && this._itemKey(i.name) === this._itemKey(name));
      }
      if (!item.crossed_off && !stillActive) {
        membership = this._beginMembership(listName, name, false);
        this._setOnList(name, listName, false);
      }
      this._refreshAddViewItems();
      this._renderListItemsIfCurrent(listId);
    }
    try {
      await this._ws('ourgroceries_kiosk/remove_item', { list_id: listId, item_id: itemId });
      if (this._currentListId === listId) {
        this._showStatus(`Removed "${name}"`, 'success');
      }
      this._saveSnapshot();
    } catch (err) {
      console.error('OG Kiosk: remove failed', err);
      if (item) {
        this._bumpItemsGenerationIfCurrent(listId);
        // Restore the row only in its own list; the membership
        // annotation is restored against that list either way.
        if (this._currentListId === listId
          && !this._items.some(i => i.id === itemId)) {
          const restored = [...this._items];
          restored.splice(Math.min(index, restored.length), 0, item);
          this._items = restored;
        }
        if (!item.crossed_off) this._setOnList(name, listName, true);
        this._refreshAddViewItems();
        this._renderListItemsIfCurrent(listId);
      }
      if (this._currentListId === listId) {
        this._showStatus(`Failed to remove "${name}"`, 'error');
      }
    } finally {
      if (membership) this._endMembership(membership);
      this._endMutation(listId);
    }
  }

  /* ---- Add View ---- */

  _showAddView(restore = null) {
    const root = this._getRoot();
    if (!root) return;
    this._setView('add');

    // Render the header + input immediately so the view appears instantly
    root.innerHTML = `
      <div class="og-add-view-scroll">
        <div class="og-header og-add-header">
          <button class="og-header-back-btn" id="og-add-back" aria-label="Back">
            <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
          </button>
          <div class="og-add-input-wrapper">
            <input id="og-add-input" type="text" placeholder="Find or add item" autocomplete="off" autocorrect="on" autocapitalize="sentences" />
            <button id="og-add-clear" class="og-add-clear-btn hidden" aria-label="Clear">
              <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>
        </div>
        <div id="og-add-toast" class="og-add-toast hidden"></div>
        <div id="og-add-items" class="og-add-view-body"></div>
      </div>
    `;

    this._bindAddViewEvents();

    // Auto-focus the input.  Returning from the category picker
    // restores the typed text fully selected, so the next item
    // typed replaces it exactly as if the picker never opened.
    const input = root.querySelector('#og-add-input');
    if (input && restore && restore.inputValue) {
      input.value = restore.inputValue;
      const clearBtn = root.querySelector('#og-add-clear');
      if (clearBtn) clearBtn.classList.remove('hidden');
    }
    if (input) setTimeout(() => {
      input.focus();
      if (restore && restore.inputValue) {
        input.select();
        try { input.setSelectionRange(0, input.value.length); } catch (_) {}
      }
    }, 50);

    // Populate item list on next frame so the header paints immediately
    requestAnimationFrame(() => {
      this._populateAddViewItems();
      if (input && input.value.trim()) {
        this._filterAddViewItems(input.value.trim());
      }
      this._applyAdminAddViewHeight();
    });
  }

  _buildAddViewHtml() {
    const photoMap = {};
    const seen = new Set();
    const allItems = [];
    for (const mi of this._masterItems) {
      const name = typeof mi === 'string' ? mi : mi.name;
      const key = name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        allItems.push({ name: name.trim(), addedCount: (mi && mi.added_count) || 0 });
      }
      if (mi && mi.photo_id) photoMap[key] = mi.photo_id;
    }
    // Local rows for typed items the master list does not know yet,
    // so their "On X list" annotation has somewhere to show.
    for (const name of this._localAddItems) {
      const key = this._itemKey(name);
      if (key && !allItems.some(
        entry => this._itemKey(entry.name) === key)) {
        allItems.push({ name: name.trim(), addedCount: 0 });
      }
    }
    allItems.sort((a, b) => b.addedCount - a.addedCount);
    const totals = this._quantityTotals();
    let html = '';
    for (const entry of allItems) {
      const name = entry.name;
      const key = this._itemKey(name);
      const lists = this._itemListMap[key] || [];
      const photoId = photoMap[name.toLowerCase()] || '';
      const note = this._masterNotes[key] || '';
      let subtitle = '';
      if (lists.length === 1) {
        subtitle = `<span class="og-add-view-on-list">On ${this._escHtml(lists[0])} list</span>`;
      } else if (lists.length > 1) {
        subtitle = `<span class="og-add-view-on-list">On lists: ${lists.map(l => this._escHtml(l)).join(', ')}</span>`;
      }
      html += `
        <button class="og-add-view-item" data-name="${this._escAttr(name)}">
          <div class="og-add-view-item-text">
            <span class="og-add-view-item-name">${this._escHtml(this._addViewDisplayName(name, key, totals))}</span>
            ${note ? `<span class="og-add-view-note">${this._escHtml(note)}</span>` : ''}
            ${subtitle}
          </div>
          ${photoId ? `<img class="og-add-view-thumb" src="/api/ourgroceries_kiosk/photo/${this._escAttr(photoId)}" alt="" loading="lazy" />` : ''}
        </button>
      `;
    }
    return html;
  }

  _prebuildAddViewHtml() {
    requestAnimationFrame(() => {
      this._addViewHtmlCache = this._buildAddViewHtml();
    });
  }

  _invalidateAddViewCache() {
    this._addViewHtmlCache = null;
  }

  _populateAddViewItems() {
    const root = this._getRoot();
    if (!root || this._view !== 'add') return;
    const container = root.querySelector('#og-add-items');
    if (!container) return;

    container.innerHTML = this._addViewHtmlCache || this._buildAddViewHtml();

    // Bind item taps
    container.querySelectorAll('.og-add-view-item').forEach(btn => {
      btn.addEventListener('click', () => {
        this._addItem(btn.dataset.name);
      });
    });
  }

  _bindAddViewEvents() {
    const root = this._getRoot();
    if (!root) return;

    const backBtn = root.querySelector('#og-add-back');
    if (backBtn) backBtn.addEventListener('click', () => {
      // Go back immediately (local items are already up to date from
      // the optimistic adds) and refresh in the background.
      this._renderListView();
      this._refreshListItems();
    });

    const input = root.querySelector('#og-add-input');
    const clearBtn = root.querySelector('#og-add-clear');

    if (input) {
      input.addEventListener('input', () => {
        const hasText = input.value.length > 0;
        if (clearBtn) clearBtn.classList.toggle('hidden', !hasText);
        this._filterAddViewItems(input.value.trim());
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const name = input.value.trim();
          if (name) {
            // Keep the typed text, fully selected (see
            // _selectAddInputText), so typing the next item replaces
            // it.  The filtered list stays as it is until then.
            this._addItem(name);
          }
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (input) { input.value = ''; input.focus(); }
        clearBtn.classList.add('hidden');
        this._filterAddViewItems('');
      });
    }

  }

  _filterAddViewItems(query) {
    const root = this._getRoot();
    if (!root) return;
    const container = root.querySelector('#og-add-items');
    if (!container) return;

    const items = Array.from(container.querySelectorAll('.og-add-view-item'));
    const q = query.toLowerCase();

    if (!q) {
      items.forEach(item => { item.style.display = ''; item.style.order = ''; });
      return;
    }

    const scored = [];
    for (const item of items) {
      const name = item.dataset.name || '';
      const score = this._fuzzyScore(name, q);
      scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);

    scored.forEach((entry, i) => {
      entry.item.style.display = entry.score > 0 ? '' : 'none';
      entry.item.style.order = i;
    });
  }

  _refreshAddViewItems() {
    this._invalidateAddViewCache();
    const root = this._getRoot();
    if (!root || this._view !== 'add') return;
    const container = root.querySelector('#og-add-items');
    if (!container) return;

    const totals = this._quantityTotals();
    container.querySelectorAll('.og-add-view-item').forEach(btn => {
      const name = btn.dataset.name || '';
      const key = this._itemKey(name);
      const lists = this._itemListMap[key] || [];
      const nameEl = btn.querySelector('.og-add-view-item-name');
      if (nameEl) nameEl.textContent = this._addViewDisplayName(name, key, totals);
      const subtitle = btn.querySelector('.og-add-view-on-list');

      if (lists.length > 0 && !subtitle) {
        const textDiv = btn.querySelector('.og-add-view-item-text');
        if (textDiv) {
          const span = document.createElement('span');
          span.className = 'og-add-view-on-list';
          span.textContent = lists.length === 1
            ? `On ${lists[0]} list`
            : `On lists: ${lists.join(', ')}`;
          textDiv.appendChild(span);
        }
      } else if (lists.length > 0 && subtitle) {
        subtitle.textContent = lists.length === 1
          ? `On ${lists[0]} list`
          : `On lists: ${lists.join(', ')}`;
      } else if (lists.length === 0 && subtitle) {
        subtitle.remove();
      }
    });
  }

  _showAddViewError(message) {
    // Error toast only: a successful add is confirmed by the
    // "On X list" annotation itself, with no toast on top of the list.
    const root = this._getRoot();
    const el = root && root.querySelector('#og-add-toast');
    if (!el) return;
    if (this._statusTimeoutId) clearTimeout(this._statusTimeoutId);
    el.textContent = message;
    el.classList.remove('hidden');
    el.classList.add('visible');
    // Prevent any tap on the toast from stealing focus/closing keyboard
    el.onmousedown = (e) => e.preventDefault();
    this._statusTimeoutId = setTimeout(() => {
      el.classList.remove('visible');
      el.classList.add('hidden');
    }, 3000);
  }

  /* ---- Edit View ---- */

  _showEditView(itemId) {
    const item = this._items.find(i => i.id === itemId);
    // Temporary ids must never reach the cloud (see _renderListItems).
    if (!item || item.pending) return;
    this._editingItem = { ...item };
    this._editingItem.note = item.note || this._masterNotes[this._itemKey(item.name)] || '';
    this._editNameDirty = false;
    this._editNoteDirty = false;
    this._editItemCategory = this._masterCategories[this._itemKey(item.name)] || (item.category_id && this._categoryIdMap[item.category_id]) || 'Uncategorized';
    this._renderEditView();
  }

  _renderEditView() {
    const root = this._getRoot();
    if (!root) return;
    this._setView('edit');

    root.innerHTML = `
      <div class="og-edit-header">
        <button id="og-edit-back" class="og-edit-back-btn" aria-label="Back">
          <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
          <span>${this._escHtml(this._currentListName)}</span>
        </button>
        <span class="og-edit-header-center">Item Details</span>
        <button id="og-edit-delete" class="og-edit-delete-btn" aria-label="Delete">
          <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
        </button>
      </div>
      <div class="og-edit-body">
        <input id="og-edit-name" class="og-edit-name-input" type="text" value="${this._escAttr(this._editingItem.name)}"
               autocomplete="off" autocorrect="on" autocapitalize="sentences" />
        <div class="og-edit-qty-row">
          <button id="og-less-btn" class="og-qty-btn">Fewer</button>
          <div class="og-qty-divider"></div>
          <button id="og-more-btn" class="og-qty-btn">More</button>
        </div>
        <button id="og-edit-cat-btn" class="og-edit-category-btn">
          <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2l-5.5 9h11L12 2zm0 3.84L13.93 9h-3.87L12 5.84zM17.5 13c-2.49 0-4.5 2.01-4.5 4.5s2.01 4.5 4.5 4.5 4.5-2.01 4.5-4.5-2.01-4.5-4.5-4.5zm0 7c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5zM3 21.5h8v-8H3v8zm2-6h4v4H5v-4z"/></svg>
          <span>Category: </span>
          <span id="og-edit-cat-name" class="og-edit-cat-value">${this._escHtml(this._editItemCategory)}</span>
          <svg class="og-cat-chevron" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
        </button>
        <input id="og-edit-note" class="og-edit-note" type="text" placeholder="Add a note..."
               value="${this._escAttr(this._editingItem.note || '')}"
               autocomplete="off" autocorrect="on" autocapitalize="sentences" />
        ${this._editingItem.crossed_off ? `
          <button id="og-uncross-btn" class="og-uncross-single-btn">Mark as active</button>
        ` : ''}
      </div>
      <div id="og-confirm-overlay" class="confirm-overlay hidden">
        <div class="confirm-dialog">
          <p id="og-confirm-text"></p>
          <div class="confirm-buttons">
            <button id="og-confirm-cancel" class="confirm-btn cancel-btn">Cancel</button>
            <button id="og-confirm-remove" class="confirm-btn remove-btn">Remove</button>
          </div>
        </div>
      </div>
    `;

    this._bindEditViewEvents();
  }

  _bindEditViewEvents() {
    const root = this._getRoot();

    root.querySelector('#og-edit-back').addEventListener('click', () => this._handleEditBack());
    root.querySelector('#og-edit-delete').addEventListener('click', () => {
      if (this._editingItem) this._showConfirm(this._editingItem.id, this._editingItem.name);
    });

    const nameInput = root.querySelector('#og-edit-name');
    nameInput.addEventListener('input', () => { this._editNameDirty = true; });
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameInput.blur(); });
    nameInput.addEventListener('blur', () => {
      if (this._editNameDirty && this._editingItem) this._handleEditNameSave();
    });

    const noteInput = root.querySelector('#og-edit-note');
    noteInput.addEventListener('input', () => { this._editNoteDirty = true; });
    noteInput.addEventListener('blur', () => {
      if (this._editNoteDirty && this._editingItem) this._handleEditNoteSave();
    });

    root.querySelector('#og-less-btn').addEventListener('click', () => this._handleQty(-1));
    root.querySelector('#og-more-btn').addEventListener('click', () => this._handleQty(1));
    root.querySelector('#og-edit-cat-btn').addEventListener('click', () => this._renderCategoryPicker());

    const uncrossBtn = root.querySelector('#og-uncross-btn');
    if (uncrossBtn) {
      uncrossBtn.addEventListener('click', async () => {
        await this._toggleCrossedOff(this._editingItem.id, false);
        this._editingItem.crossed_off = false;
        this._handleEditBack();
      });
    }

    // Confirm dialog
    root.querySelector('#og-confirm-cancel').addEventListener('click', () => this._hideConfirm());
    root.querySelector('#og-confirm-remove').addEventListener('click', () => {
      if (this._pendingRemoveId) this._removeItem(this._pendingRemoveId);
      this._hideConfirm();
      this._editingItem = null;
      this._renderListView();
    });
    root.querySelector('#og-confirm-overlay').addEventListener('click', (e) => {
      if (e.target.classList.contains('confirm-overlay')) this._hideConfirm();
    });
  }

  _handleEditBack() {
    if (this._editNameDirty && this._editingItem) this._handleEditNameSave();
    if (this._editNoteDirty && this._editingItem) this._handleEditNoteSave();
    this._editingItem = null;
    this._renderListView();
  }

  async _handleEditNameSave() {
    if (!this._editingItem || !this._currentListId) return;
    const root = this._getRoot();
    const input = root.querySelector('#og-edit-name');
    const newName = input.value.trim();
    if (!newName || newName === this._editingItem.name) { this._editNameDirty = false; return; }
    const oldName = this._editingItem.name;
    const editingItem = this._editingItem;
    const listId = this._currentListId;
    const listName = this._currentListName;
    this._beginMutation(listId);
    try {
      await this._ws('ourgroceries_kiosk/update_item', {
        list_id: listId, item_id: editingItem.id, name: newName,
      });
      const localItem = this._currentListId === listId
        ? this._items.find(i => i.id === editingItem.id) : null;
      if (localItem) localItem.name = newName;
      this._bumpItemsGenerationIfCurrent(listId);
      editingItem.name = newName;
      this._editNameDirty = false;
      this._refreshAddViewItems();
      if (localItem && !localItem.crossed_off) {
        this._setOnList(oldName, listName, false);
        this._setOnList(newName, listName, true);
      }
      this._saveSnapshot();
    } catch (err) {
      console.error('OG Kiosk: rename failed', err);
    } finally {
      this._endMutation(listId);
    }
  }

  async _handleEditNoteSave() {
    if (!this._editingItem || !this._currentListId) return;
    const root = this._getRoot();
    const textarea = root.querySelector('#og-edit-note');
    const newNote = textarea ? textarea.value : '';
    this._editNoteDirty = false;
    const editingItem = this._editingItem;
    const listId = this._currentListId;
    this._beginMutation(listId);
    try {
      await this._ws('ourgroceries_kiosk/update_item_note', {
        list_id: listId, item_id: editingItem.id,
        item_name: editingItem.name, note: newNote,
      });
      const localItem = this._currentListId === listId
        ? this._items.find(i => i.id === editingItem.id) : null;
      if (localItem) localItem.note = newNote;
      editingItem.note = newNote;
      this._masterNotes[this._itemKey(editingItem.name)] = newNote;
    } catch (err) {
      console.error('OG Kiosk: note save failed', err);
    } finally {
      this._endMutation(listId);
    }
  }

  _parseQuantity(name) {
    const match = name.match(/^(.*?)\s+\((\d+)\)$/);
    if (match) return { baseName: match[1], quantity: parseInt(match[2], 10) };
    return { baseName: name, quantity: 1 };
  }

  _formatWithQuantity(baseName, qty) {
    return qty <= 1 ? baseName : `${baseName} (${qty})`;
  }

  async _handleQty(delta) {
    if (!this._editingItem || !this._currentListId) return;
    const root = this._getRoot();
    const input = root.querySelector('#og-edit-name');
    const currentName = input.value.trim();
    const { baseName, quantity } = this._parseQuantity(currentName);
    const newQty = quantity + delta;
    if (newQty < 1) return;
    const newName = this._formatWithQuantity(baseName, newQty);
    input.value = newName;
    this._editNameDirty = false;
    const editingItem = this._editingItem;
    const listId = this._currentListId;
    this._beginMutation(listId);
    try {
      await this._ws('ourgroceries_kiosk/update_item', {
        list_id: listId, item_id: editingItem.id, name: newName,
      });
      const localItem = this._currentListId === listId
        ? this._items.find(i => i.id === editingItem.id) : null;
      if (localItem) localItem.name = newName;
      this._bumpItemsGenerationIfCurrent(listId);
      editingItem.name = newName;
      this._refreshAddViewItems();
    } catch (err) {
      console.error('OG Kiosk: quantity change failed', err);
      input.value = currentName;
    } finally {
      this._endMutation(listId);
    }
  }

  /* ---- Category Picker ---- */

  // Without a return context the picker belongs to Item Details
  // and returns there; with one it was opened by adding an
  // uncategorized item and returns to the add/list view.
  _renderCategoryPicker(returnContext = null) {
    const root = this._getRoot();
    if (!root) return;
    this._categoryPickerReturn = returnContext;
    this._setView('categories');

    let categories = this._allCategories.length > 0
      ? [...this._allCategories]
      : [...new Set(Object.values(this._masterCategories))];
    // No "Uncategorized" row: the footer button covers it, like
    // the native app.  In Item Details it clears the category.
    categories = categories.filter(cat => cat !== 'Uncategorized');
    categories.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

    const currentCat = this._editItemCategory || 'Uncategorized';
    const itemName = returnContext
      ? returnContext.name
      : (this._editingItem
        ? this._parseQuantity(this._editingItem.name.trim()).baseName
        : '');

    let html = `
      <div class="og-category-picker">
      <div class="og-category-picker-header">
        <div class="og-category-header-row">
          <button id="og-cat-back" class="og-category-back-btn" aria-label="Back">
            <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
            <span>Back</span>
          </button>
          <span class="og-category-header-title">${this._escHtml(itemName)}</span>
          <span class="og-category-header-spacer"></span>
        </div>
        <div class="og-category-header-subtitle">Choose a category</div>
      </div>
      <div class="og-category-list">
    `;

    for (const cat of categories) {
      const selected = cat === currentCat;
      html += `
        <button class="og-category-item${selected ? ' selected' : ''}" data-category="${this._escAttr(cat)}">
          <span class="og-category-item-name">${this._escHtml(cat)}</span>
          ${selected ? '<svg class="og-category-check" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>' : ''}
        </button>
      `;
    }
    html += `
      </div>
      <div class="og-category-picker-footer">
        <button id="og-cat-keep" class="og-category-keep-btn">Keep uncategorized</button>
      </div>
      </div>`;
    root.innerHTML = html;

    root.querySelector('#og-cat-back').addEventListener('click', () => {
      // Back skips categorization entirely: the item keeps
      // whatever category it had, nothing is sent.
      if (returnContext) this._closeCategoryPicker(returnContext);
      else this._renderEditView();
    });

    root.querySelector('#og-cat-keep').addEventListener('click', () => {
      // In the add prompt this is a skip; from Item Details it
      // clears an existing category.
      this._handleCategorySelect('Uncategorized');
    });

    root.querySelectorAll('.og-category-item').forEach(btn => {
      btn.addEventListener('click', () => this._handleCategorySelect(btn.dataset.category));
    });
  }

  async _handleCategorySelect(categoryName) {
    const returnContext = this._categoryPickerReturn;
    if (!this._editingItem && !returnContext) return;
    const baseName = returnContext
      ? returnContext.name : this._editingItem.name;
    const oldCategory = this._editItemCategory;
    this._editItemCategory = categoryName;

    const itemKey = this._itemKey(baseName);
    if (categoryName === 'Uncategorized') {
      delete this._masterCategories[itemKey];
    } else {
      this._masterCategories[itemKey] = categoryName;
    }
    this._recentCategoryChoices[itemKey] = {
      category: categoryName === 'Uncategorized' ? '' : categoryName,
      at: Date.now(),
    };
    // Keep the list row's own category in step, so grouping is
    // right immediately and survives a categories refresh that
    // still carries the pre-choice master data.
    const localItems = this._items.filter(
      i => this._itemKey(i.name) === itemKey);
    // The backend matches the master entry by base name but the
    // shopping-list item by full name, so send the list row's
    // current name ("Milk (2)"), not the stripped base name.
    const itemName = localItems.length > 0
      ? localItems[0].name
      : (returnContext ? returnContext.fullName : baseName);
    const oldCategoryIds = localItems.map(i => i.category_id);
    const newCategoryId = categoryName === 'Uncategorized'
      ? '' : (this._categoryNameToId[categoryName.toLowerCase()] || '');
    localItems.forEach(i => { i.category_id = newCategoryId; });

    // Choosing Uncategorized in the add prompt is a skip: the item
    // already has no category, so there is nothing to send.
    const skipSend = returnContext
      && categoryName === 'Uncategorized'
      && oldCategory === 'Uncategorized';

    if (returnContext) this._closeCategoryPicker(returnContext);
    else this._renderEditView();
    if (skipSend) return;

    const listId = returnContext
      ? returnContext.listId : (this._currentListId || '');
    this._beginMutation(listId);
    try {
      await this._ws('ourgroceries_kiosk/set_item_category', {
        item_name: itemName,
        category_name: categoryName === 'Uncategorized' ? '' : categoryName,
        list_id: listId,
      });
      this._saveSnapshot();
    } catch (err) {
      console.error('OG Kiosk: category change failed', err);
      if (oldCategory === 'Uncategorized') delete this._masterCategories[itemKey];
      else this._masterCategories[itemKey] = oldCategory;
      delete this._recentCategoryChoices[itemKey];
      localItems.forEach((item, idx) => {
        item.category_id = oldCategoryIds[idx];
      });
      this._editItemCategory = oldCategory;
      // Re-render so the rolled-back category is what shows, not
      // the rejected choice until the next poll.
      if (this._view === 'list') this._renderListItems();
      else if (this._view === 'add') this._refreshAddViewItems();
      else if (this._view === 'edit') {
        const root = this._getRoot();
        const el = root && root.querySelector('#og-edit-cat-name');
        if (el) el.textContent = oldCategory;
      }
      if (returnContext && this._currentListId === listId) {
        const message = `Failed to set category for "${baseName}"`;
        if (this._view === 'add') this._showAddViewError(message);
        else if (this._view === 'list') this._showStatus(message, 'error');
      }
    } finally {
      this._endMutation(listId);
    }
  }

  /* ---- Generic list-view confirm dialog ---- */

  _showListConfirm(message, actionLabel, onConfirm) {
    const root = this._getRoot();
    const overlay = root && root.querySelector('#og-confirm-overlay');
    const text = root && root.querySelector('#og-confirm-text');
    const okBtn = root && root.querySelector('#og-confirm-ok');
    const cancelBtn = root && root.querySelector('#og-confirm-cancel');
    if (!overlay || !text || !okBtn || !cancelBtn) return;
    text.textContent = message;
    okBtn.textContent = actionLabel;
    overlay.classList.remove('hidden');
    // Replace listeners with fresh ones
    const newOk = okBtn.cloneNode(true);
    okBtn.parentNode.replaceChild(newOk, okBtn);
    const newCancel = cancelBtn.cloneNode(true);
    cancelBtn.parentNode.replaceChild(newCancel, cancelBtn);
    newOk.addEventListener('click', () => { onConfirm(); this._hideListConfirm(); });
    newCancel.addEventListener('click', () => this._hideListConfirm());
    overlay.onclick = (e) => { if (e.target === overlay) this._hideListConfirm(); };
  }

  _hideListConfirm() {
    const root = this._getRoot();
    const overlay = root && root.querySelector('#og-confirm-overlay');
    if (overlay) overlay.classList.add('hidden');
  }

  /* ---- Edit-view confirm dialog ---- */

  _showConfirm(itemId, name) {
    this._pendingRemoveId = itemId;
    const root = this._getRoot();
    const overlay = root.querySelector('#og-confirm-overlay');
    const text = root.querySelector('#og-confirm-text');
    if (overlay && text) {
      text.textContent = `Remove "${name}"?`;
      overlay.classList.remove('hidden');
    }
  }

  _hideConfirm() {
    this._pendingRemoveId = null;
    const root = this._getRoot();
    const overlay = root && root.querySelector('#og-confirm-overlay');
    if (overlay) overlay.classList.add('hidden');
  }

  /* ---- Settings View ---- */

  _renderSettings() {
    const root = this._getRoot();
    if (!root) return;
    const prevView = this._view;
    this._setView('settings');

    const isAdmin = !!(this._hass && this._hass.user && this._hass.user.is_admin);
    const hasPin = !!this._config.admin_pin;
    const showAdmin = isAdmin || this._settingsUnlocked;
    const themeKeys = ['system', ...Object.keys(THEMES)];

    let html = `
      <div class="og-header">
        <button class="og-header-back-btn" id="og-settings-back" aria-label="Back">
          <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
        </button>
        <span class="og-header-title">Settings</span>
        <span style="width:48px"></span>
      </div>
      <div class="og-settings-body">
    `;
    const themeName = this._config.theme === 'system'
      ? 'SYSTEM'
      : (this._config.theme || 'citrus').replace(/_/g, ' ').toUpperCase();
    html += `
        <div class="og-setting-section">
          <div class="og-setting-label">THEME <span class="og-theme-name" id="og-theme-name">${this._escHtml(themeName)}</span></div>
          <div class="og-theme-grid">
    `;

    for (const key of themeKeys) {
      const t = key === 'system' ? _resolveTheme('system') : THEMES[key];
      const active = this._config.theme === key;
      html += `
        <button class="og-theme-swatch${active ? ' active' : ''}" data-theme="${key}" style="background:${t.headerBg};" title="${key}">
          ${active ? '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="white" d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>' : ''}
        </button>
      `;
    }

    html += `
          </div>
        </div>
        <div class="og-setting-section">
          <div class="og-setting-label">DENSITY</div>
          <div class="og-setting-row">
            <button class="og-setting-option${this._config.density === 'default' || !this._config.density ? ' active' : ''}" data-density="default">Default</button>
            <button class="og-setting-option${this._config.density === 'comfortable' ? ' active' : ''}" data-density="comfortable">Comfortable</button>
            <button class="og-setting-option${this._config.density === 'compact' ? ' active' : ''}" data-density="compact">Compact</button>
          </div>
        </div>
    `;

    if (showAdmin) {
      // --- Admin list settings ---
      html += `
        <div class="og-setting-section">
          <div class="og-setting-label">List Mode</div>
          <div class="og-setting-row">
            <button class="og-setting-option${this._config.list_mode !== 'single' ? ' active' : ''}" data-mode="all">All lists</button>
            <button class="og-setting-option${this._config.list_mode === 'single' ? ' active' : ''}" data-mode="single">Single list</button>
          </div>
        </div>
        <div class="og-setting-section" id="og-list-select-section" style="${this._config.list_mode === 'single' ? '' : 'display:none'}">
          <div class="og-setting-label">Locked List</div>
          <div class="og-setting-list-options">
      `;

      for (const list of this._lists) {
        const active = this._config.locked_list && list.name.toLowerCase() === this._config.locked_list.toLowerCase();
        html += `<button class="og-setting-list-option${active ? ' active' : ''}" data-list-name="${this._escAttr(list.name)}">${this._escHtml(list.name)}</button>`;
      }

      html += `
          </div>
        </div>
        <div class="og-setting-section" id="og-default-list-section" style="${this._config.list_mode !== 'single' ? '' : 'display:none'}">
          <div class="og-setting-label">Default List (optional)</div>
          <div class="og-setting-list-options">
            <button class="og-setting-list-option${!this._config.default_list ? ' active' : ''}" data-list-name="">None</button>
      `;

      for (const list of this._lists) {
        const active = this._config.default_list && list.name.toLowerCase() === this._config.default_list.toLowerCase();
        html += `<button class="og-setting-list-option${active ? ' active' : ''}" data-list-name="${this._escAttr(list.name)}">${this._escHtml(list.name)}</button>`;
      }

      html += `
          </div>
        </div>
      `;
    } else {
      // --- Non-admin: show PIN unlock ---
      html += `
        <div class="og-setting-section">
          <div class="og-setting-label">Admin Settings</div>
          ${hasPin ? `
            <div class="og-pin-unlock">
              <div class="og-pin-hint">Enter PIN to unlock</div>
              <div class="og-pin-row">
                <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" id="og-pin-input" class="og-pin-input" placeholder="PIN" autocomplete="off">
                <button class="og-pin-submit" id="og-pin-submit">Unlock</button>
              </div>
              <div class="og-pin-error" id="og-pin-error" style="display:none">Incorrect PIN</div>
            </div>
          ` : `
            <div class="og-pin-no-access">
              <span>An admin must configure these settings.</span>
            </div>
          `}
        </div>
      `;
    }

    html += `
      </div>
    `;

    root.innerHTML = html;

    root.querySelector('#og-settings-back').addEventListener('click', async () => {
      // Admin/unlocked selecting single mode must pick a locked list before leaving
      if (showAdmin && this._config.list_mode === 'single' && !this._config.locked_list) {
        const section = root.querySelector('#og-list-select-section');
        if (section) {
          section.style.display = '';
          section.scrollIntoView({ behavior: 'smooth' });
          section.classList.add('og-setting-highlight');
          setTimeout(() => section.classList.remove('og-setting-highlight'), 1500);
        }
        return;
      }

      // Clear PIN unlock when leaving settings
      this._settingsUnlocked = false;

      // Single-list mode: always navigate to the locked list
      if (this._config.list_mode === 'single' && this._config.locked_list) {
        await this._navigateToListByName(this._config.locked_list);
      } else if (prevView === 'list' && this._currentListId) {
        this._renderListView();
      } else {
        this._renderLists();
      }
    });

    // Theme swatches
    root.querySelectorAll('.og-theme-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        this._config.theme = btn.dataset.theme;
        this._applyTheme();
        this._saveLocalConfig();
        this._renderSettings();
      });
    });

    // Density
    root.querySelectorAll('[data-density]').forEach(btn => {
      btn.addEventListener('click', () => {
        this._config.density = btn.dataset.density;
        this._applyDensity();
        this._saveLocalConfig();
        this._renderSettings();
      });
    });

    if (showAdmin) {
      // List mode
      root.querySelectorAll('[data-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          this._config.list_mode = btn.dataset.mode;
          this._saveLocalConfig();
          this._renderSettings();
        });
      });

      // Locked list / default list
      const listSelectSection = root.querySelector('#og-list-select-section');
      const defaultListSection = root.querySelector('#og-default-list-section');

      if (listSelectSection) {
        listSelectSection.querySelectorAll('.og-setting-list-option').forEach(btn => {
          btn.addEventListener('click', () => {
            this._config.locked_list = btn.dataset.listName;
            this._saveLocalConfig();
            this._renderSettings();
          });
        });
      }

      if (defaultListSection) {
        defaultListSection.querySelectorAll('.og-setting-list-option').forEach(btn => {
          btn.addEventListener('click', () => {
            this._config.default_list = btn.dataset.listName;
            this._saveLocalConfig();
            this._renderSettings();
          });
        });
      }

    } else {
      // PIN unlock for non-admin
      const pinInput = root.querySelector('#og-pin-input');
      const pinSubmit = root.querySelector('#og-pin-submit');
      const pinError = root.querySelector('#og-pin-error');

      const tryUnlock = () => {
        if (pinInput && this._config.admin_pin && pinInput.value === this._config.admin_pin) {
          this._settingsUnlocked = true;
          this._renderSettings();
        } else if (pinError) {
          pinError.style.display = '';
          if (pinInput) { pinInput.value = ''; pinInput.focus(); }
        }
      };

      if (pinSubmit) pinSubmit.addEventListener('click', tryUnlock);
      if (pinInput) pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock(); });
    }
  }

  /* ---- First-run Wizard ---- */

  _renderWizard() {
    const root = this._getRoot();
    if (!root) return;
    this._setView('wizard');

    if (this._wizardStep === 1) {
      const themeKeys = ['system', ...Object.keys(THEMES)];
      let html = `
        <div class="og-wizard">
          <div class="og-wizard-title">Choose a Theme</div>
          <div class="og-theme-grid large">
      `;
      for (const key of themeKeys) {
        const t = key === 'system' ? _resolveTheme('system') : THEMES[key];
        html += `
          <button class="og-theme-swatch large" data-theme="${key}" style="background:${t.headerBg};" title="${key}">
            <span class="og-swatch-label">${key}</span>
          </button>
        `;
      }
      html += '</div></div>';
      root.innerHTML = html;

      root.querySelectorAll('.og-theme-swatch').forEach(btn => {
        btn.addEventListener('click', () => {
          this._config.theme = btn.dataset.theme;
          this._applyTheme();
          this._wizardStep = 2;
          this._renderWizard();
        });
      });

    } else if (this._wizardStep === 2) {
      root.innerHTML = `
        <div class="og-wizard">
          <div class="og-wizard-title">List Mode</div>
          <button class="og-wizard-choice" data-mode="all">
            <strong>All Lists</strong>
            <span>Browse and switch between all your OurGroceries lists</span>
          </button>
          <button class="og-wizard-choice" data-mode="single">
            <strong>Single List</strong>
            <span>Lock the card to one specific list</span>
          </button>
        </div>
      `;

      root.querySelectorAll('.og-wizard-choice').forEach(btn => {
        btn.addEventListener('click', () => {
          this._config.list_mode = btn.dataset.mode;
          this._wizardStep = 3;
          this._renderWizard();
        });
      });

    } else if (this._wizardStep === 3) {
      const isSingle = this._config.list_mode === 'single';
      let html = `
        <div class="og-wizard">
          <div class="og-wizard-title">${isSingle ? 'Choose Your List' : 'Default List (optional)'}</div>
      `;

      if (!isSingle) {
        html += `<button class="og-wizard-list-option" data-name="">Skip — show all lists</button>`;
      }

      for (const list of this._lists) {
        html += `<button class="og-wizard-list-option" data-name="${this._escAttr(list.name)}">${this._escHtml(list.name)}</button>`;
      }
      html += '</div>';
      root.innerHTML = html;

      root.querySelectorAll('.og-wizard-list-option').forEach(btn => {
        btn.addEventListener('click', () => {
          if (isSingle) {
            this._config.locked_list = btn.dataset.name;
          } else {
            this._config.default_list = btn.dataset.name;
          }
          this._fireConfigChanged();
          this._initialLoad();
        });
      });
    }
  }

  _fireConfigChanged() {
    const ev = new CustomEvent('config-changed', {
      detail: { config: { ...this._config } },
      bubbles: true, composed: true,
    });
    this.dispatchEvent(ev);
  }

  _saveLocalConfig() {
    try {
      localStorage.setItem('og-kiosk-device-config', JSON.stringify({
        theme: this._config.theme,
        list_mode: this._config.list_mode,
        locked_list: this._config.locked_list,
        default_list: this._config.default_list,
        density: this._config.density,
      }));
    } catch (_) { /* localStorage full or unavailable */ }
  }

  /* ---- Autocomplete ---- */

  _updateAutocomplete() {
    const root = this._getRoot();
    const input = root && root.querySelector('#og-input');
    const dropdown = root && root.querySelector('#og-autocomplete');
    if (!input || !dropdown) return;

    const query = input.value.trim().toLowerCase();
    const candidates = query.length < 1 ? this._getRecentCandidates() : this._getAutocompleteCandidates(query);

    if (candidates.length === 0) { this._hideAutocomplete(); return; }

    this._autocompleteIdx = -1;
    dropdown.innerHTML = '';

    const currentNamesLower = new Set(
      this._items.filter(i => !i.crossed_off).map(i => this._itemKey(i.name))
    );

    candidates.slice(0, 10).forEach(c => {
      const div = document.createElement('div');
      div.className = 'ac-item';
      const onList = currentNamesLower.has(this._itemKey(c.text));
      let html = query.length > 0 ? this._highlightMatch(c.text, query) : this._escHtml(c.text);
      if (onList) html += '<span class="ac-on-list">(on list)</span>';
      div.innerHTML = html;
      div.addEventListener('click', () => {
        // Keep the typed text fully selected so the next item typed
        // replaces it (handled in _addItem).
        this._hideAutocomplete();
        this._addItem(c.text);
      });
      dropdown.appendChild(div);
    });
    dropdown.classList.add('open');
  }

  _hideAutocomplete() {
    const root = this._getRoot();
    const dropdown = root && root.querySelector('#og-autocomplete');
    if (dropdown) { dropdown.classList.remove('open'); dropdown.innerHTML = ''; }
    this._autocompleteIdx = -1;
  }

  _moveAutocomplete(dir) {
    const root = this._getRoot();
    const dropdown = root && root.querySelector('#og-autocomplete');
    if (!dropdown) return;
    const items = dropdown.querySelectorAll('.ac-item');
    if (items.length === 0) return;
    items.forEach(it => it.classList.remove('highlighted'));
    this._autocompleteIdx += dir;
    if (this._autocompleteIdx < 0) this._autocompleteIdx = items.length - 1;
    if (this._autocompleteIdx >= items.length) this._autocompleteIdx = 0;
    items[this._autocompleteIdx].classList.add('highlighted');
    items[this._autocompleteIdx].scrollIntoView({ block: 'nearest' });
  }

  _getAutocompleteCandidates(query) {
    const pool = this._buildAutocompletePool();
    const scored = [];
    for (const entry of pool) {
      const score = this._fuzzyScore(entry.text, query);
      if (score > 0) scored.push({ text: entry.text, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  _getRecentCandidates() {
    const history = this._getHistory();
    const seen = new Set();
    const results = [];
    for (const h of history) {
      const key = h.toLowerCase();
      if (!seen.has(key)) { seen.add(key); results.push({ text: h }); }
    }
    return results;
  }

  _buildAutocompletePool() {
    const history = this._getHistory();
    const historyDisplay = {};
    for (const h of history) { const key = h.toLowerCase(); if (!historyDisplay[key]) historyDisplay[key] = h; }

    const seenBase = new Set();
    const pool = [];
    const addEntry = (display) => {
      const base = this._parseQuantity(display).baseName.toLowerCase();
      if (seenBase.has(base)) return;
      seenBase.add(base);
      pool.push({ text: display });
    };

    // Current list items first
    for (const item of this._items) {
      if (!item.crossed_off) addEntry(this._parseQuantity(item.name.trim()).baseName);
    }
    // Master items in server frequency order (most commonly added first)
    for (const mi of this._masterItems) {
      const name = typeof mi === 'string' ? mi : mi.name;
      const key = name.trim().toLowerCase();
      addEntry(historyDisplay[key] || this._titleCase(key));
    }
    // Local history as fallback
    for (const h of history) addEntry(h);
    return pool;
  }

  _fuzzyScore(text, query) {
    const lower = text.toLowerCase();
    if (lower === query) return 200;
    if (lower.startsWith(query)) return 100 + (1 / text.length);
    const words = lower.split(/\s+/);
    for (const w of words) { if (w.startsWith(query)) return 80 + (1 / text.length); }
    if (lower.includes(query)) return 60 + (1 / text.length);
    return 0;
  }

  _highlightMatch(text, query) {
    const idx = text.toLowerCase().indexOf(query);
    if (idx >= 0) {
      return this._escHtml(text.slice(0, idx)) + '<span class="ac-match">' +
        this._escHtml(text.slice(idx, idx + query.length)) + '</span>' +
        this._escHtml(text.slice(idx + query.length));
    }
    return this._escHtml(text);
  }

  _titleCase(str) { return str.replace(/\b\w/g, c => c.toUpperCase()); }

  /* ---- History ---- */

  _getHistory() {
    try { const raw = localStorage.getItem(this._HISTORY_KEY); if (raw) return JSON.parse(raw); } catch (e) {}
    return [];
  }

  _addToHistory(item) {
    if (!item) return;
    const trimmed = item.trim();
    if (!trimmed) return;
    try {
      let history = this._getHistory();
      history = history.filter(h => h.toLowerCase() !== trimmed.toLowerCase());
      history.unshift(trimmed);
      if (history.length > this._MAX_HISTORY) history = history.slice(0, this._MAX_HISTORY);
      localStorage.setItem(this._HISTORY_KEY, JSON.stringify(history));
    } catch (e) {}
  }

  /* ---- Status message ---- */

  _showStatus(message, type = 'success') {
    const root = this._getRoot();
    const el = root && root.querySelector('#og-status');
    if (!el) return;
    if (this._statusTimeoutId) clearTimeout(this._statusTimeoutId);
    el.textContent = message;
    el.className = 'og-status ' + type;
    this._statusTimeoutId = setTimeout(() => el.classList.add('hidden'), 2500);
  }

  /* ---- Utils ---- */

  _escHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  _escAttr(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ---- Styles ---- */

  _buildStyles() {
    return `
      :host {
        --header-bg: #81a51d;
        --category-bg: #d3bb19;
        --page-bg: #fdf8e8;
        --item-bg: #fff8e8;
        --text-primary: #333333;
        --text-on-accent: #ffffff;
        --accent-color: #81a51d;
        --crossed-off-bg: #f5f0d8;
        --crossed-off-text: #888888;
        --badge-bg: #81a51d;
        --divider-color: rgba(0,0,0,0.08);
        --overlay-bg: rgba(0,0,0,0.45);

        display: block;
        height: 100%;
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        user-select: none;
        -webkit-user-select: none;
      }

      ha-card {
        position: relative;
        overflow: hidden;
        border-radius: var(--ha-card-border-radius, 12px);
        background: var(--page-bg);
        color: var(--text-primary);
        box-shadow: 0 2px 8px rgba(0,0,0,0.12);
        height: 100%;
        display: flex;
        flex-direction: column;
      }

      :host(.og-adding:not(.og-admin)) ha-card {
        position: fixed;
        inset: 0;
        z-index: 100;
        border-radius: 0;
      }

      .hidden { display: none !important; }

      .og-root {
        position: relative;
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
      }

      .og-loading {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 200px;
      }
      .og-loading-spinner {
        width: 36px; height: 36px;
        border: 3px solid var(--divider-color);
        border-top-color: var(--accent-color);
        border-radius: 50%;
        animation: og-spin 0.8s linear infinite;
      }
      @keyframes og-spin {
        to { transform: rotate(360deg); }
      }

      /* ---- Header ---- */
      .og-header {
        background: var(--header-bg);
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .og-header-title {
        flex: 1;
        font-size: 26px;
        font-weight: 700;
        color: var(--text-on-accent);
        letter-spacing: -0.3px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .og-header-back-btn {
        width: 40px; height: 40px; min-width: 40px;
        border: none; border-radius: 50%;
        background: rgba(255,255,255,0.15);
        color: var(--text-on-accent);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        touch-action: manipulation;
      }
      .og-header-back-btn:active { background: rgba(255,255,255,0.3); }
      .og-header-icon-btn {
        width: 40px; height: 40px; min-width: 40px;
        border: none; border-radius: 50%;
        background: rgba(255,255,255,0.15);
        color: var(--text-on-accent);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        touch-action: manipulation;
      }
      .og-header-icon-btn:active { background: rgba(255,255,255,0.3); }

      /* ---- List of Lists ---- */
      .og-lists-container {
        flex: 1;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        min-height: 0;
      }
      .og-list-row {
        display: flex; align-items: center;
        width: 100%; box-sizing: border-box;
        padding: 16px 20px;
        border: none; border-bottom: 1px solid var(--divider-color);
        background: var(--item-bg);
        text-align: left; font-size: 20px;
        color: var(--text-primary);
        cursor: pointer; touch-action: manipulation;
        transition: background 0.15s;
      }
      .og-list-row:active { opacity: 0.7; }
      .og-list-row-name { flex: 1; }
      .og-list-row-badge {
        background: var(--badge-bg);
        color: var(--text-on-accent);
        font-size: 14px; font-weight: 700;
        min-width: 28px; height: 28px;
        border-radius: 14px;
        display: flex; align-items: center; justify-content: center;
        padding: 0 8px;
      }

      /* ---- List view items ---- */
      .og-list-view-body {
        display: flex; flex-direction: column;
        flex: 1;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        min-height: 0;
      }
      .og-items-container { display: flex; flex-direction: column; }
      .og-category-bar {
        background: var(--category-bg);
        padding: 4px 16px;
        font-size: 17px; font-weight: 700;
        color: var(--text-on-accent);
        letter-spacing: 0.2px;
      }
      .og-item {
        display: flex; align-items: center;
        padding: 14px 16px;
        background: var(--item-bg);
        border-bottom: 1px solid var(--divider-color);
        min-height: 48px;
      }
      .og-item-name {
        flex: 1;
        font-size: 21px; line-height: 1.3;
        word-break: break-word;
        color: var(--text-primary);
        cursor: pointer;
      }
      .og-item-menu-btn {
        width: 44px; height: 44px; min-width: 44px;
        border: none; border-radius: 50%;
        background: transparent;
        color: var(--accent-color);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        touch-action: manipulation;
      }
      .og-item-menu-btn:active { background: rgba(0,0,0,0.05); }
      .og-item-pending { opacity: 0.55; }
      .og-item-pending .og-item-content { cursor: default; }
      .og-item-menu-btn:disabled { opacity: 0.4; cursor: default; }

      /* ---- Add item row (in list view) ---- */
      .og-add-item-row {
        display: flex; gap: 8px; align-items: center;
        padding: 12px 16px;
        background: var(--page-bg);
        border-bottom: 1px solid var(--divider-color);
        position: sticky; top: 0; z-index: 10;
      }
      .og-input-wrapper { flex: 1; position: relative; }
      .og-add-item-row input {
        width: 100%; box-sizing: border-box;
        height: 48px; padding: 0 14px;
        border: 2px solid var(--divider-color);
        border-radius: 8px;
        background: var(--item-bg);
        color: var(--text-primary);
        font-size: 18px; outline: none;
        cursor: pointer;
      }
      .og-add-item-row input::placeholder { color: var(--crossed-off-text); opacity: 0.8; }
      .og-add-item-row.og-tapped input { border-color: var(--accent-color); }

      /* ---- Add view ---- */
      .og-add-view-scroll {
        flex: 1; min-height: 0;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        display: flex; flex-direction: column;
      }
      .og-add-header {
        gap: 8px;
        position: sticky; top: 0; z-index: 20;
      }
      .og-add-input-wrapper {
        flex: 1; position: relative;
        display: flex; align-items: center;
      }
      .og-add-input-wrapper input {
        width: 100%; box-sizing: border-box;
        height: 42px; padding: 0 36px 0 12px;
        border: none; border-radius: 8px;
        background: rgba(255,255,255,0.2);
        color: var(--text-on-accent);
        font-size: 18px; outline: none;
      }
      .og-add-input-wrapper input::placeholder {
        color: rgba(255,255,255,0.7);
      }
      .og-add-clear-btn {
        position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
        width: 32px; height: 32px; border: none; border-radius: 50%;
        background: transparent; color: rgba(255,255,255,0.7);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        touch-action: manipulation;
      }
      .og-add-clear-btn:active { opacity: 0.7; }
      .og-add-toast {
        margin: 6px 12px 0;
        display: flex; align-items: center; justify-content: space-between;
        padding: 12px 16px;
        background: var(--snackbar-bg, #323232); color: var(--snackbar-text, #fff);
        border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.25);
        font-size: 15px;
        opacity: 1; transition: opacity 0.25s ease;
        pointer-events: auto;
      }
      .og-add-toast.hidden { display: none; }
      .og-add-toast.visible { opacity: 1; }
      .og-add-view-body {
        display: flex; flex-direction: column;
      }
      .og-add-view-item {
        display: flex; align-items: center;
        width: 100%; box-sizing: border-box;
        padding: 14px 16px;
        border: none; border-bottom: 1px solid var(--divider-color);
        background: var(--item-bg);
        text-align: left;
        cursor: pointer; touch-action: manipulation;
        color: var(--text-primary);
      }
      .og-add-view-item:active { opacity: 0.7; }
      .og-add-view-item-text {
        flex: 1; min-width: 0;
        display: flex; flex-direction: column; gap: 2px;
      }
      .og-add-view-item-name {
        font-size: 20px; line-height: 1.3;
      }
      .og-add-view-note {
        font-size: 14px; color: var(--crossed-off-text);
        font-style: italic;
      }
      .og-add-view-on-list {
        font-size: 14px; color: var(--crossed-off-text);
      }

      /* ---- Crossed-off items ---- */
      .og-crossed-container {
        display: flex; flex-direction: column;
        background: var(--crossed-off-bg);
      }
      .og-crossed-item {
        display: flex; align-items: center;
        padding: 12px 16px;
        border-bottom: 1px solid var(--divider-color);
      }
      .og-crossed-name {
        flex: 1;
        font-size: 20px; line-height: 1.3;
        text-decoration: line-through;
        color: var(--crossed-off-text);
        cursor: pointer;
      }
      .og-item-menu-btn.crossed { color: var(--crossed-off-text); }

      /* ---- Crossed-off action buttons ---- */
      .og-crossed-actions {
        display: flex; flex-direction: column;
        background: var(--crossed-off-bg);
        padding: 8px 16px 16px;
      }
      .og-crossed-action-btn {
        display: flex; align-items: center; gap: 10px;
        width: 100%; box-sizing: border-box;
        padding: 14px 16px;
        border: none; border-radius: 8px;
        background: rgba(0,0,0,0.04);
        font-size: 16px; cursor: pointer;
        touch-action: manipulation;
        color: var(--accent-color);
        margin-top: 8px;
      }
      .og-crossed-action-btn:active { opacity: 0.7; }

      /* ---- Autocomplete ---- */
      .autocomplete-dropdown {
        position: absolute; top: 100%; left: 0; right: 0; z-index: 10;
        background: var(--item-bg);
        border: 1px solid var(--divider-color);
        border-radius: 0 0 8px 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.12);
        max-height: 280px; overflow-y: auto;
        display: none;
      }
      .autocomplete-dropdown.open { display: block; }
      .ac-item {
        padding: 12px 14px; font-size: 17px;
        cursor: pointer; border-bottom: 1px solid var(--divider-color);
        color: var(--text-primary);
        touch-action: manipulation;
      }
      .ac-item:last-child { border-bottom: none; }
      .ac-item:active, .ac-item.highlighted { background: rgba(0,0,0,0.05); }
      .ac-item .ac-match { font-weight: 700; }
      .ac-item .ac-on-list { font-size: 12px; color: var(--crossed-off-text); margin-left: 8px; }

      /* ---- Status ---- */
      .og-status {
        padding: 6px 16px; font-size: 14px; text-align: center;
      }
      .og-status.success { color: #4caf50; }
      .og-status.error { color: #d44; }

      /* ---- Snackbar ---- */
      .og-snackbar {
        position: absolute; bottom: 0; left: 0; right: 0;
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 16px;
        background: var(--snackbar-bg, #323232); color: var(--snackbar-text, #fff);
        font-size: 14px;
        z-index: 100;
        transition: transform 0.2s ease, opacity 0.2s ease;
      }
      .og-snackbar.hidden { transform: translateY(100%); opacity: 0; pointer-events: none; }
      .og-snackbar-text { flex: 1; }
      .og-snackbar-action {
        background: none; border: none; color: var(--accent-color, #4caf50);
        font-size: 14px; font-weight: 700; text-transform: uppercase;
        cursor: pointer; padding: 0 0 0 16px; touch-action: manipulation;
      }
      .og-snackbar-action:active { opacity: 0.7; }

      /* ---- Empty state ---- */
      .og-empty {
        padding: 40px 16px; text-align: center;
        color: var(--crossed-off-text); font-size: 17px;
      }

      /* ---- Edit view ---- */
      .og-edit-header {
        background: var(--page-bg);
        padding: 14px 16px;
        display: flex; align-items: center;
        border-bottom: 1px solid var(--divider-color);
        min-height: 52px;
      }
      .og-edit-back-btn {
        border: none; background: transparent;
        color: var(--accent-color);
        cursor: pointer; display: flex; align-items: center; gap: 2px;
        font-size: 17px; font-weight: 500;
        padding: 8px 4px; touch-action: manipulation;
        white-space: nowrap;
      }
      .og-edit-back-btn:active { opacity: 0.6; }
      .og-edit-header-center {
        flex: 1; text-align: center;
        font-size: 18px; font-weight: 700;
        color: var(--text-primary);
      }
      .og-edit-delete-btn {
        width: 44px; height: 44px; min-width: 44px;
        border: none; border-radius: 8px;
        background: transparent; color: var(--accent-color);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        touch-action: manipulation;
      }
      .og-edit-delete-btn:active { opacity: 0.6; }
      .og-edit-body {
        padding: 20px 16px;
        display: flex; flex-direction: column; gap: 16px;
      }
      .og-edit-name-input {
        width: 100%; box-sizing: border-box;
        height: 52px; padding: 0 14px;
        border: 1px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--text-primary); font-size: 18px;
        outline: none;
      }
      .og-edit-name-input:focus { border-color: var(--accent-color); }
      .og-edit-qty-row {
        display: flex; align-items: center;
        align-self: flex-start;
        border: 2px solid var(--accent-color);
        border-radius: 8px; overflow: hidden;
      }
      .og-qty-btn {
        border: none; background: transparent;
        color: var(--accent-color);
        font-size: 17px; font-weight: 600;
        padding: 10px 24px; cursor: pointer;
        touch-action: manipulation;
      }
      .og-qty-btn:active { background: rgba(0,0,0,0.05); }
      .og-qty-divider { width: 2px; height: 24px; background: var(--accent-color); }
      .og-edit-category-btn {
        display: flex; align-items: center; gap: 8px;
        width: 100%; box-sizing: border-box;
        padding: 14px; border: 1px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--accent-color); font-size: 17px;
        cursor: pointer; touch-action: manipulation;
        text-align: left;
      }
      .og-edit-category-btn:active { opacity: 0.7; }
      .og-edit-cat-value { font-weight: 600; }
      .og-cat-chevron { margin-left: auto; flex-shrink: 0; opacity: 0.5; }
      .og-uncross-single-btn {
        width: 100%; padding: 14px; border: 2px solid var(--accent-color);
        border-radius: 8px; background: transparent;
        color: var(--accent-color); font-size: 17px; font-weight: 600;
        cursor: pointer; touch-action: manipulation;
      }
      .og-uncross-single-btn:active { opacity: 0.7; }

      /* ---- Item note & thumbnail ---- */
      .og-item-content {
        flex: 1;
        display: flex; flex-direction: column; gap: 3px;
        cursor: pointer; min-width: 0;
      }
      .og-item-note {
        font-size: 14px; line-height: 1.3;
        color: var(--crossed-off-text);
        word-break: break-word;
      }
      .og-item-thumb {
        width: 44px; height: 44px; flex-shrink: 0;
        object-fit: cover; border-radius: 4px;
        cursor: pointer; margin-left: 8px;
      }
      .og-item-thumb:active { opacity: 0.8; }

      /* ---- Add view thumbnail ---- */
      .og-add-view-thumb {
        width: 44px; height: 44px; flex-shrink: 0;
        object-fit: cover; border-radius: 4px;
        margin-left: auto; padding-left: 8px;
        pointer-events: none;
      }

      /* ---- Edit view note ---- */
      .og-edit-note {
        width: 100%; box-sizing: border-box;
        height: 52px; padding: 0 14px;
        border: 1px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--text-primary); font-size: 18px;
        outline: none;
      }
      .og-edit-note:focus { border-color: var(--accent-color); }
      .og-edit-note::placeholder { color: var(--crossed-off-text); opacity: 0.8; }

      /* ---- Image lightbox ---- */
      .og-image-lightbox {
        position: absolute; inset: 0; z-index: 200;
        background: #000;
        display: flex; flex-direction: column;
      }
      .og-lightbox-header {
        position: absolute; top: 0; left: 0; right: 0;
        z-index: 10;
        background: rgba(0,0,0,0.55);
        padding: 14px 16px;
        display: flex; align-items: center; gap: 8px;
        min-height: 52px;
      }
      .og-lightbox-back-btn {
        border: none; background: transparent; color: #fff;
        cursor: pointer; display: flex; align-items: center;
        padding: 8px; touch-action: manipulation; flex-shrink: 0;
      }
      .og-lightbox-back-btn:active { opacity: 0.7; }
      .og-lightbox-title {
        color: #fff; font-size: 16px; font-weight: 600;
        flex: 1; word-break: break-word;
      }
      .og-lightbox-body {
        flex: 1; display: flex; align-items: center; justify-content: center;
        overflow: hidden; cursor: pointer;
      }
      .og-lightbox-img {
        max-width: 100%; max-height: 100%; object-fit: contain;
      }

      /* ---- Category picker ---- */
      .og-category-picker {
        display: flex; flex-direction: column;
        flex: 1; min-height: 0;
        /* Keep the footer on screen even when the card itself is
           not height-constrained by the dashboard. */
        max-height: calc(100dvh - 16px);
      }
      .og-category-picker-header {
        background: var(--header-bg);
        padding: 14px 16px 12px;
      }
      .og-category-header-row {
        display: flex; align-items: center;
      }
      .og-category-back-btn {
        display: flex; align-items: center; gap: 2px;
        border: none; background: transparent;
        color: var(--text-on-accent);
        cursor: pointer; text-align: left;
        font-size: 17px; font-weight: 500;
        padding: 8px 4px; touch-action: manipulation;
        min-width: 76px;
      }
      .og-category-back-btn:active { opacity: 0.7; }
      .og-category-header-title {
        flex: 1; text-align: center;
        font-size: 20px; font-weight: 700;
        color: var(--text-on-accent);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .og-category-header-spacer { min-width: 76px; }
      .og-category-header-subtitle {
        text-align: center;
        font-size: 15px;
        color: var(--text-on-accent);
        margin-top: 4px;
      }
      .og-category-list {
        flex: 1; min-height: 0; overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      .og-category-item {
        display: flex; align-items: center;
        width: 100%; box-sizing: border-box;
        padding: 16px 20px;
        border: none; border-bottom: 1px solid var(--divider-color);
        background: var(--item-bg);
        text-align: left; font-size: 18px;
        color: var(--text-primary);
        cursor: pointer; touch-action: manipulation;
      }
      .og-category-item:active { opacity: 0.7; }
      .og-category-item-name { flex: 1; }
      .og-category-check { color: var(--accent-color); flex-shrink: 0; }
      .og-category-picker-footer {
        display: flex; justify-content: flex-end;
        padding: 14px 16px calc(14px + env(safe-area-inset-bottom, 0px));
        background: var(--page-bg);
        border-top: 1px solid var(--divider-color);
      }
      .og-category-keep-btn {
        border: none; background: transparent;
        color: var(--accent-color);
        cursor: pointer; text-align: right;
        font-size: 17px; font-weight: 500;
        padding: 8px 4px; touch-action: manipulation;
      }
      .og-category-keep-btn:active { opacity: 0.7; }

      /* ---- Confirm dialog ---- */
      .confirm-overlay {
        position: absolute; inset: 0; z-index: 200;
        background: var(--overlay-bg);
        display: flex; align-items: center; justify-content: center;
        padding: 24px;
      }
      .confirm-dialog {
        background: var(--item-bg);
        border-radius: 12px; padding: 24px;
        max-width: 340px; width: 100%;
        box-shadow: 0 8px 32px rgba(0,0,0,0.25);
      }
      .confirm-dialog p {
        font-size: 18px; margin: 0 0 20px; line-height: 1.4;
        color: var(--text-primary);
      }
      .confirm-buttons { display: flex; gap: 12px; }
      .confirm-btn {
        flex: 1; height: 50px; border: none; border-radius: 8px;
        font-size: 17px; font-weight: 600;
        cursor: pointer; touch-action: manipulation;
      }
      .confirm-btn:active { opacity: 0.7; }
      .cancel-btn { background: rgba(0,0,0,0.08); color: var(--text-primary); }
      .remove-btn { background: #d44; color: #fff; }

      /* ---- Settings ---- */
      .og-settings-body {
        padding: 16px;
        max-height: 70vh; overflow-y: auto;
      }
      .og-setting-section { margin-bottom: 24px; transition: background 0.3s; border-radius: 8px; }
      .og-setting-highlight { background: rgba(var(--rgb-accent-color, 255,165,0), 0.15); padding: 8px; margin-left: -8px; margin-right: -8px; }
      @keyframes og-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.5; } }
      .og-setting-highlight .og-setting-label { animation: og-pulse 0.5s ease-in-out 2; }
      .og-setting-label {
        font-size: 14px; font-weight: 600;
        text-transform: uppercase; letter-spacing: 0.5px;
        color: var(--crossed-off-text);
        margin-bottom: 10px;
      }
      .og-theme-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
        gap: 8px;
      }
      .og-theme-name {
        font-weight: 400; opacity: 0.6;
        margin-left: 4px;
      }
      .og-theme-grid.large {
        grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
        gap: 12px; padding: 0 16px;
      }
      .og-theme-swatch {
        width: 100%; aspect-ratio: 1;
        border: 3px solid transparent; border-radius: 10px;
        cursor: pointer; touch-action: manipulation;
        display: flex; align-items: center; justify-content: center;
        transition: border-color 0.2s;
      }
      .og-theme-swatch:active { opacity: 0.7; }
      .og-theme-swatch.active { border-color: var(--text-primary); }
      .og-theme-swatch.large {
        aspect-ratio: auto; min-height: 60px;
        flex-direction: column; gap: 4px;
      }
      .og-swatch-label {
        color: #fff; font-size: 11px; font-weight: 600;
        text-shadow: 0 1px 2px rgba(0,0,0,0.4);
      }
      .og-setting-row { display: flex; flex-wrap: wrap; gap: 8px; }
      .og-setting-option {
        flex: 0 0 auto; padding: 10px 20px; border: 2px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--text-primary); font-size: 16px; font-weight: 500;
        cursor: pointer; touch-action: manipulation;
        text-align: center;
      }
      .og-setting-option.active { border-color: var(--accent-color); color: var(--accent-color); font-weight: 700; }
      .og-setting-option:active { opacity: 0.7; }
      .og-setting-list-options { display: inline-flex; flex-direction: column; gap: 6px; }
      .og-setting-list-option {
        padding: 10px 16px; border: 1px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--text-primary); font-size: 16px;
        cursor: pointer; touch-action: manipulation;
        text-align: left;
      }
      .og-setting-list-option.active { border-color: var(--accent-color); color: var(--accent-color); font-weight: 600; }
      .og-setting-list-option:active { opacity: 0.7; }

      /* ---- PIN ---- */
      .og-pin-unlock {
        display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
      }
      .og-pin-no-access {
        color: var(--crossed-off-text); font-size: 15px;
      }
      .og-pin-hint {
        font-size: 14px; color: var(--crossed-off-text);
      }
      .og-pin-row { display: flex; gap: 8px; align-items: center; }
      .og-pin-input {
        width: 100px; padding: 10px; border: 2px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg); color: var(--text-primary);
        font-size: 18px; text-align: center; letter-spacing: 4px;
        outline: none;
      }
      .og-pin-input:focus { border-color: var(--accent-color); }
      .og-pin-submit {
        padding: 10px 18px; border: none; border-radius: 8px;
        background: var(--accent-color); color: #fff;
        font-size: 15px; font-weight: 600;
        cursor: pointer; touch-action: manipulation;
      }
      .og-pin-submit:active { opacity: 0.7; }
      .og-pin-error { color: #d44; font-size: 14px; font-weight: 500; margin-top: 2px; }

      /* ---- Wizard ---- */
      .og-wizard {
        padding: 24px 16px;
        display: flex; flex-direction: column; gap: 16px;
      }
      .og-wizard-title {
        font-size: 24px; font-weight: 700;
        color: var(--text-primary);
        text-align: center;
      }
      .og-wizard-choice {
        padding: 20px 16px;
        border: 2px solid var(--divider-color);
        border-radius: 12px; background: var(--item-bg);
        text-align: left; cursor: pointer;
        touch-action: manipulation;
        display: flex; flex-direction: column; gap: 4px;
        color: var(--text-primary);
      }
      .og-wizard-choice:active { border-color: var(--accent-color); }
      .og-wizard-choice strong { font-size: 18px; }
      .og-wizard-choice span { font-size: 14px; color: var(--crossed-off-text); }
      .og-wizard-list-option {
        padding: 16px 20px;
        border: 1px solid var(--divider-color);
        border-radius: 8px; background: var(--item-bg);
        color: var(--text-primary); font-size: 18px;
        cursor: pointer; touch-action: manipulation;
        text-align: left;
      }
      .og-wizard-list-option:active { border-color: var(--accent-color); }

      /* ---- Comfortable density ---- */
      :host(.og-comfortable) .og-header { padding-block: 8px; min-height: 44px; }
      :host(.og-comfortable) .og-header-title { font-size: 22px; }
      :host(.og-comfortable) .og-header-icon-btn { width: 35px; height: 35px; min-width: 35px; }
      :host(.og-comfortable) .og-header-icon-btn svg { width: 20px; height: 20px; }
      :host(.og-comfortable) .og-header-back-btn { width: 35px; height: 35px; min-width: 35px; }
      :host(.og-comfortable) .og-header-back-btn svg { width: 19px; height: 19px; }
      :host(.og-comfortable) .og-add-item-row { padding: 8px 16px; }
      :host(.og-comfortable) .og-add-item-row input { height: 40px; font-size: 16px; }
      :host(.og-comfortable) .og-item { padding-block: 7px; min-height: 39px; }
      :host(.og-comfortable) .og-item-name { font-size: 18px; }
      :host(.og-comfortable) .og-item-note { font-size: 13px; }
      :host(.og-comfortable) .og-item-thumb { width: 40px; height: 40px; }
      :host(.og-comfortable) .og-add-view-thumb { width: 40px; height: 40px; }
      :host(.og-comfortable) .og-item-menu-btn { height: 37px; min-height: 37px; }
      :host(.og-comfortable) .og-crossed-item { padding-block: 6px; min-height: 39px; }
      :host(.og-comfortable) .og-crossed-name { font-size: 17px; }
      :host(.og-comfortable) .og-category-bar { padding-block: 3px; font-size: 16px; }
      :host(.og-comfortable) .og-list-row { padding: 13px 20px; font-size: 18px; }
      :host(.og-comfortable) .og-crossed-action-btn { padding-block: 7px; min-height: 37px; font-size: 15px; }
      :host(.og-comfortable) .og-add-view-item { padding: 9px 16px; font-size: 17px; }
      :host(.og-comfortable) .og-add-view-item-name { font-size: 17px; }
      :host(.og-comfortable) .og-add-view-on-list { font-size: 12px; }
      :host(.og-comfortable) .og-add-input-wrapper input { height: 36px; font-size: 17px; }
      :host(.og-comfortable) .og-setting-option { font-size: 15px; padding: 9px 17px; }
      :host(.og-comfortable) .og-setting-list-option { font-size: 15px; padding: 9px 14px; }

      /* ---- Compact density ---- */
      :host(.og-compact) .og-header { padding-block: 0; min-height: 40px; }
      :host(.og-compact) .og-header-title { font-size: 18px; }
      :host(.og-compact) .og-header-icon-btn { width: 30px; height: 30px; min-width: 30px; }
      :host(.og-compact) .og-header-icon-btn svg { width: 18px; height: 18px; }
      :host(.og-compact) .og-header-back-btn { width: 30px; height: 30px; min-width: 30px; }
      :host(.og-compact) .og-header-back-btn svg { width: 16px; height: 16px; }
      :host(.og-compact) .og-add-item-row { padding: 4px 16px; }
      :host(.og-compact) .og-add-item-row input { height: 32px; font-size: 14px; }
      :host(.og-compact) .og-item { padding-block: 0; min-height: 30px; }
      :host(.og-compact) .og-item-name { font-size: 14px; }
      :host(.og-compact) .og-item-note { font-size: 11px; }
      :host(.og-compact) .og-item-thumb { width: 32px; height: 32px; }
      :host(.og-compact) .og-add-view-thumb { width: 32px; height: 32px; }
      :host(.og-compact) .og-item-menu-btn { height: 30px; min-height: 30px; }
      :host(.og-compact) .og-crossed-item { padding-block: 0; min-height: 30px; }
      :host(.og-compact) .og-crossed-name { font-size: 14px; }
      :host(.og-compact) .og-category-bar { padding-block: 2px; font-size: 14px; }
      :host(.og-compact) .og-list-row { padding: 10px 20px; font-size: 17px; }
      :host(.og-compact) .og-crossed-action-btn { padding-block: 0; min-height: 30px; font-size: 14px; }
      :host(.og-compact) .og-add-view-item { height: 32px; font-size: 14px; padding: 4px 16px; }
      :host(.og-compact) .og-add-view-item-name { font-size: 14px; }
      :host(.og-compact) .og-add-view-on-list { font-size: 10px; }
      :host(.og-compact) .og-add-input-wrapper input { height: 30px; font-size: 16px; }
      :host(.og-compact) .og-setting-option { font-size: 13px; padding: 8px 14px; }
      :host(.og-compact) .og-setting-list-option { font-size: 13px; padding: 8px 12px; }
    `;
  }
}

/* ------------------------------------------------------------------ */
/*  Registration                                                      */
/* ------------------------------------------------------------------ */

customElements.define('ourgroceries-kiosk-card', OurGroceriesKioskCard);
customElements.define('ourgroceries-kiosk-card-editor', OurGroceriesKioskCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'ourgroceries-kiosk-card',
  name: 'OurGroceries Kiosk Card',
  description: 'Kitchen tablet kiosk card for managing OurGroceries lists.',
  preview: true,
});

console.info(
  `%c OurGroceries Kiosk %c v${OG_CARD_VERSION} `,
  'background: #6B8E23; color: #fff; font-weight: bold; padding: 2px 6px; border-radius: 4px 0 0 4px;',
  'background: #C5A500; color: #fff; padding: 2px 6px; border-radius: 0 4px 4px 0;'
);
