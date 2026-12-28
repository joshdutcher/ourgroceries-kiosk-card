"""Async OurGroceries API client wrapper.

Performance notes (measured against ourgroceries.com, 2026-12):

* Every cloud command costs ~120 ms on a warm keepalive connection but
  ~410 ms when a fresh TCP+TLS connection is opened, and the
  ``ourgroceries`` library creates a brand new ``aiohttp.ClientSession``
  for every single call.  This wrapper therefore sends commands through
  one pooled session of its own (the library is still used for login,
  which establishes the session cookie / team / list ids).
* The master list is large (2 000+ items for a long-lived account) and
  takes ~1 s to fetch, so categories/master data are cached for a few
  minutes instead of being refetched on every card load and poll.
* Identical reads that overlap in time (several cards/devices polling,
  initial load racing the item-list map) share one in-flight request
  instead of each hitting the cloud.
"""

import asyncio
import logging
import re
import time
from functools import wraps
from typing import Any, Callable, Coroutine

import aiohttp
import ourgroceries as og

_LOGGER = logging.getLogger(__name__)

_BASE_URL = "https://www.ourgroceries.com"
_YOUR_LISTS_URL = f"{_BASE_URL}/your-lists/"
_AUTH_COOKIE = "ourgroceries-auth"

# Cache lifetimes in seconds.  Lists and the item->list map only need to
# absorb overlapping polls from multiple cards; categories/master data
# change rarely, so they can live longer.  Mutations invalidate the
# affected entries immediately (see _invalidate calls below).
_LISTS_TTL = 15
_CATEGORIES_TTL = 300
_ITEM_LIST_MAP_TTL = 20
# Short enough to stay fresh, long enough for the item-list map fetch
# that follows a poll to reuse the current list instead of refetching it.
_ITEMS_TTL = 5

# Types safe to serve from Home Assistant's own origin (no HTML or SVG).
_PHOTO_CONTENT_TYPES = frozenset(
    {"image/avif", "image/gif", "image/jpeg", "image/png", "image/webp"}
)


class PhotoUnavailableError(Exception):
    """The photo can't be served, and logging in again would not help."""


def _auto_reauth(func: Callable[..., Coroutine[Any, Any, Any]]):
    """Decorator that retries an API call once after re-authenticating.

    The OurGroceries session cookie can expire server-side at any time.
    When that happens, the library raises an exception (e.g. JSON decode
    error on the HTML login redirect).  This decorator catches the first
    failure, forces a fresh login, and retries the call exactly once.
    Concurrent failures share a single re-login: if another call has
    already replaced the client, this call just retries.
    """

    @wraps(func)
    async def wrapper(self: "OurGroceriesAPI", *args, **kwargs):
        client_before = self._client
        try:
            return await func(self, *args, **kwargs)
        except PhotoUnavailableError:
            raise
        except Exception as first_err:
            _LOGGER.debug(
                "OurGroceries call %s failed (%s), re-authenticating",
                func.__name__,
                first_err,
            )
            if self._closed:
                # Unloaded while the call was in flight: retrying
                # would reopen a session nobody will close.
                raise
            if self._client is client_before:
                await self._force_relogin()
            return await func(self, *args, **kwargs)

    return wrapper


class OurGroceriesAPI:
    """Wraps the ourgroceries library with a persistent session."""

    def __init__(self, username: str, password: str) -> None:
        self._username = username
        self._password = password
        self._client: og.OurGroceries | None = None
        self._logged_in = False
        self._login_lock = asyncio.Lock()
        self._http: aiohttp.ClientSession | None = None
        # key -> (expires_at_monotonic, value)
        self._cache: dict[str, tuple[float, Any]] = {}
        # key -> in-flight task, so overlapping identical reads share one
        # cloud request (singleflight)
        self._inflight: dict[str, asyncio.Task] = {}
        # key -> generation, bumped on invalidation so a read that was
        # already in flight before a mutation cannot repopulate the
        # cache with pre-mutation data
        self._generations: dict[str, int] = {}
        # Set by close(): a closed API must never reopen its pooled
        # session (unload would never close the new one).
        self._closed = False

    async def close(self) -> None:
        """Cancel outstanding work and close the pooled HTTP session.

        Background warm-up and shielded shared reads may still be
        running at unload; leaving them would let a retry recreate
        the session on this removed instance, where nothing would
        ever close it.  Mark closed first so no retry/login can
        reopen the transport, then cancel and await the shared
        reads before closing the session itself.
        """
        self._closed = True
        inflight = [task for task in self._inflight.values()
                    if not task.done()]
        for task in inflight:
            task.cancel()
        if inflight:
            await asyncio.gather(*inflight, return_exceptions=True)
        self._inflight.clear()
        if self._http is not None and not self._http.closed:
            await self._http.close()
        self._http = None

    def _raise_if_closed(self) -> None:
        if self._closed:
            raise RuntimeError("OurGroceries API is closed")

    def _http_session(self) -> aiohttp.ClientSession:
        self._raise_if_closed()
        if self._http is None or self._http.closed:
            connector = aiohttp.TCPConnector(limit=8, ttl_dns_cache=300)
            timeout = aiohttp.ClientTimeout(total=30)
            self._http = aiohttp.ClientSession(
                connector=connector, timeout=timeout
            )
        return self._http

    async def _ensure_login(self) -> og.OurGroceries:
        self._raise_if_closed()
        if self._client is not None and self._logged_in:
            return self._client
        async with self._login_lock:
            self._raise_if_closed()
            if self._client is None or not self._logged_in:
                self._client = og.OurGroceries(self._username, self._password)
                await self._client.login()
                self._logged_in = True
        self._raise_if_closed()
        return self._client

    async def _force_relogin(self) -> None:
        """Drop the current session and create a fresh one."""
        self._raise_if_closed()
        async with self._login_lock:
            self._raise_if_closed()
            _LOGGER.info("OurGroceries: forcing fresh login")
            self._logged_in = False
            self._client = og.OurGroceries(self._username, self._password)
            await self._client.login()
            self._logged_in = True

    async def validate_credentials(self) -> bool:
        """Test login. Returns True on success, raises on failure."""
        self._raise_if_closed()
        client = og.OurGroceries(self._username, self._password)
        await client.login()
        self._client = client
        self._logged_in = True
        return True

    async def warm_cache(self) -> None:
        """Pre-fetch lists/categories/item-list map in the background.

        Called once at setup so the first card load after a Home
        Assistant restart is served from cache instead of waiting for
        several sequential cloud roundtrips.
        """
        if self._closed:
            return
        results = await asyncio.gather(
            self.get_lists(),
            self.get_categories(),
            self.get_item_list_map(),
            return_exceptions=True,
        )
        for result in results:
            if isinstance(result, Exception):
                _LOGGER.debug("OurGroceries cache warm-up failed: %s", result)

    async def _command(self, command: str, **payload: Any) -> dict:
        """Send one command to OurGroceries over the pooled session.

        This mirrors what the library's ``_post`` sends, but reuses the
        connection: ~120 ms per command instead of ~410 ms with a fresh
        TCP+TLS handshake every time.
        """
        client = await self._ensure_login()
        self._raise_if_closed()
        body: dict[str, Any] = {"command": command}
        if client._team_id:
            body["teamId"] = client._team_id
        body.update(payload)
        cookies = {_AUTH_COOKIE: client._session_key}
        session = self._http_session()
        async with session.post(
            _YOUR_LISTS_URL, json=body, cookies=cookies
        ) as resp:
            if resp.status != 200:
                text = await resp.text()
                raise ValueError(
                    f"OurGroceries command {command} failed: "
                    f"{resp.status} {text[:200]}"
                )
            # An expired session answers with the HTML login page, which
            # raises here and triggers the _auto_reauth retry.
            return await resp.json(content_type=None)

    def _invalidate(self, *keys: str) -> None:
        """Drop cached/in-flight reads after a mutation."""
        for key in keys:
            self._cache.pop(key, None)
            self._inflight.pop(key, None)
            self._generations[key] = self._generations.get(key, 0) + 1

    async def _shared_call(
        self,
        key: str,
        ttl: float,
        factory: Callable[[], Coroutine[Any, Any, Any]],
    ) -> Any:
        """Return a cached result, sharing one in-flight fetch.

        ``ttl`` of 0 means "dedupe overlapping calls, but never serve a
        stored result".
        """
        self._raise_if_closed()
        if ttl > 0:
            cached = self._cache.get(key)
            if cached is not None and cached[0] > time.monotonic():
                return cached[1]

        task = self._inflight.get(key)
        if task is None:
            generation = self._generations.get(key, 0)
            task = asyncio.ensure_future(factory())
            self._inflight[key] = task

            def _done(done_task: asyncio.Task, key: str = key,
                      generation: int = generation, ttl: float = ttl) -> None:
                if self._inflight.get(key) is done_task:
                    self._inflight.pop(key, None)
                if (
                    ttl > 0
                    and not done_task.cancelled()
                    and done_task.exception() is None
                    and self._generations.get(key, 0) == generation
                ):
                    self._cache[key] = (
                        time.monotonic() + ttl,
                        done_task.result(),
                    )

            task.add_done_callback(_done)
        return await asyncio.shield(task)

    async def get_lists(self) -> list[dict]:
        """Return all shopping lists with name, id, and active item count."""
        return await self._shared_call(
            "lists", _LISTS_TTL, self._fetch_lists
        )

    @_auto_reauth
    async def _fetch_lists(self) -> list[dict]:
        data = await self._command("getOverview")
        lists = data.get("shoppingLists", [])
        result = []
        for sl in lists:
            result.append({
                "id": sl.get("id", ""),
                "name": sl.get("name", ""),
                "item_count": sl.get("activeCount", sl.get("itemCount", 0)),
            })
        return result

    async def get_list_items(self, list_id: str) -> list[dict]:
        """Return items for a specific list."""
        return await self._shared_call(
            f"items:{list_id}",
            _ITEMS_TTL,
            lambda: self._fetch_list_items(list_id),
        )

    @_auto_reauth
    async def _fetch_list_items(self, list_id: str) -> list[dict]:
        data = await self._command("getList", listId=list_id)
        items = data.get("list", {}).get("items", [])
        result = []
        for item in items:
            crossed = bool(
                item.get("crossedOff")
                or item.get("crossedOffAt")
            )
            result.append({
                "id": item.get("id", ""),
                "name": item.get("value", ""),
                "crossed_off": crossed,
                "crossed_off_at": item.get("crossedOffAt", 0),
                "category_id": item.get("categoryId", ""),
                "note": item.get("note", ""),
                "photo_id": item.get("photoId", ""),
            })
        return result

    @_auto_reauth
    async def add_item(self, list_id: str, name: str) -> None:
        """Add an item to a list."""
        # No categoryId: the server auto-categorizes from the master list.
        await self._command(
            "insertItem", listId=list_id, value=name, note=None
        )
        self._invalidate("lists", "item_list_map", f"items:{list_id}")

    @_auto_reauth
    async def remove_item(self, list_id: str, item_id: str) -> None:
        """Remove an item from a list."""
        await self._command(
            "deleteItem", listId=list_id, itemId=item_id
        )
        self._invalidate("lists", "item_list_map", f"items:{list_id}")

    @_auto_reauth
    async def update_item(
        self, list_id: str, item_id: str, name: str, category_id: str = ""
    ) -> None:
        """Rename an item (and optionally change its category)."""
        await self._command(
            "changeItemValue",
            itemId=item_id,
            listId=list_id,
            newValue=name,
            categoryId=category_id,
        )
        self._invalidate("item_list_map", f"items:{list_id}")

    @_auto_reauth
    async def toggle_crossed_off(
        self, list_id: str, item_id: str, cross_off: bool
    ) -> None:
        """Toggle the crossed-off state of an item."""
        await self._command(
            "setItemCrossedOff",
            listId=list_id,
            itemId=item_id,
            crossedOff=cross_off,
        )
        self._invalidate("lists", "item_list_map", f"items:{list_id}")

    @_auto_reauth
    async def delete_crossed_off(self, list_id: str) -> None:
        """Delete all crossed-off items from a list."""
        await self._command("deleteAllCrossedOffItems", listId=list_id)
        self._invalidate("lists", "item_list_map", f"items:{list_id}")

    async def get_categories(self) -> dict:
        """Return category mapping and master list item categories."""
        return await self._shared_call(
            "categories", _CATEGORIES_TTL, self._fetch_categories
        )

    @_auto_reauth
    async def _fetch_categories(self) -> dict:
        client = await self._ensure_login()

        # Category list and master list are independent: fetch in
        # parallel instead of one after the other.  The master list is
        # the expensive one (~1 s for a large account).
        cat_data, master = await asyncio.gather(
            self._command("getList", listId=client._category_id),
            self._command("getList", listId=client._master_list_id),
        )
        cat_items = cat_data.get("list", {}).get("items", [])
        cat_map = {c["id"]: c["value"] for c in cat_items}
        all_categories = sorted(cat_map.values(), key=str.lower)

        master_items = master.get("list", {}).get("items", [])

        master_categories = {}
        for item in master_items:
            cat_id = item.get("categoryId", "")
            if cat_id and cat_id in cat_map:
                name = re.sub(
                    r"\s+\(\d+\)$", "",
                    item.get("value", "").strip().lower(),
                )
                if name:
                    master_categories[name] = cat_map[cat_id]

        master_item_names = [
            {
                "name": item.get("value", ""),
                "added_count": item.get("addedCount", 0),
                "photo_id": item.get("photoId", ""),
                "note": item.get("note", ""),
            }
            for item in master_items
            if item.get("value", "").strip()
        ]

        return {
            "categories": all_categories,
            "master_categories": master_categories,
            "category_id_map": cat_map,
            "category_name_to_id": {v.lower(): k for k, v in cat_map.items()},
            "master_items": master_item_names,
        }

    async def get_item_list_map(self) -> dict:
        """Return a map of lowercase item names to lists they appear on.

        Only includes non-crossed-off items.  Keys are base names:
        quantity lives in the item name ("sallad (2)" after a duplicate
        add), and the card's master-list rows key on the base name, so
        a quantity suffix here would make the "On X list" annotation
        vanish at the next poll.
        """
        return await self._shared_call(
            "item_list_map",
            _ITEM_LIST_MAP_TTL,
            self._fetch_item_list_map,
        )

    async def _fetch_item_list_map(self) -> dict:
        # Reuse the (cached/shared) lists and per-list item reads, so a
        # card that just loaded its list does not fetch it a second time
        # here, and overlapping cards share the whole map fetch.
        lists = await self.get_lists()
        valid = [(sl["id"], sl.get("name", "")) for sl in lists if sl.get("id")]
        results = await asyncio.gather(
            *(self.get_list_items(lid) for lid, _ in valid)
        )

        item_map: dict[str, list[str]] = {}
        for (_, list_name), items in zip(valid, results):
            for item in items:
                if item.get("crossed_off"):
                    continue
                name = re.sub(
                    r"\s+\(\d+\)$", "",
                    item.get("name", "").strip().lower(),
                )
                if name:
                    item_map.setdefault(name, [])
                    if list_name not in item_map[name]:
                        item_map[name].append(list_name)

        return item_map

    @_auto_reauth
    async def set_item_category(
        self,
        item_name: str,
        category_name: str,
        list_id: str = "",
    ) -> None:
        """Set category on master list and optionally on a shopping list."""
        client = await self._ensure_login()

        # The three reads are independent: fetch them in parallel.
        fetches = [
            self._command("getList", listId=client._category_id),
            self._command("getList", listId=client._master_list_id),
        ]
        if list_id:
            fetches.append(self._command("getList", listId=list_id))
        results = await asyncio.gather(*fetches)
        cat_data, master = results[0], results[1]
        list_data = results[2] if list_id else None

        # Resolve category name to ID
        cat_items = cat_data.get("list", {}).get("items", [])
        cat_name_to_id = {c["value"].lower(): c["id"] for c in cat_items}

        category_id = ""
        if category_name:
            category_id = cat_name_to_id.get(category_name.lower(), "")
            if not category_id:
                _LOGGER.warning("Category '%s' not found", category_name)
                return

        item_lower = item_name.strip().lower()
        # Quantity lives in the name ("Milk (2)"), but the master
        # entry is the base name ("Milk"): match the master list by
        # base name, the shopping list by the full name.  Matching
        # the master list by full name silently skipped it, and the
        # old master category reappeared on the next refresh.
        item_base = re.sub(r"\s+\(\d+\)$", "", item_lower)

        # Update master list
        master_items = master.get("list", {}).get("items", [])
        master_list_id = master.get("list", {}).get("id", "")

        for mi in master_items:
            master_base = re.sub(
                r"\s+\(\d+\)$", "",
                mi.get("value", "").strip().lower(),
            )
            if master_base == item_base:
                await self._command(
                    "changeItemValue",
                    itemId=mi["id"],
                    listId=master_list_id,
                    newValue=mi["value"],
                    categoryId=category_id,
                )
                break

        # Update shopping list if provided
        if list_data is not None:
            list_items = list_data.get("list", {}).get("items", [])

            for li in list_items:
                if li.get("value", "").strip().lower() == item_lower:
                    await self._command(
                        "changeItemValue",
                        itemId=li["id"],
                        listId=list_id,
                        newValue=li["value"],
                        categoryId=category_id,
                    )
                    break

        self._invalidate("categories")
        if list_id:
            self._invalidate(f"items:{list_id}")

    @_auto_reauth
    async def update_item_note(
        self,
        list_id: str,
        item_id: str,
        item_name: str,
        note: str,
    ) -> None:
        """Update the note on an item via direct API call."""
        await self._command(
            "changeItemValue",
            listId=list_id,
            itemId=item_id,
            newValue=item_name,
            note=note,
        )
        self._invalidate("categories", f"items:{list_id}")

    @_auto_reauth
    async def fetch_photo(self, photo_id: str) -> tuple[bytes, str]:
        """Fetch a photo by ID. Returns (image_bytes, content_type).

        Only responses that look like an expired session (401/403 or the HTML
        login page) trigger a re-login; a missing photo must not.
        """
        client = await self._ensure_login()
        url = f"{_BASE_URL}/your-lists/photo/{photo_id}"
        cookies = {_AUTH_COOKIE: client._session_key}
        session = self._http_session()
        async with session.get(url, cookies=cookies) as resp:
            if resp.status in (401, 403):
                raise ValueError(f"Photo fetch failed: {resp.status}")
            if resp.status != 200:
                raise PhotoUnavailableError(f"status {resp.status}")
            content_type = resp.content_type
            if content_type == "text/html":
                raise ValueError("Photo fetch returned the login page")
            if content_type == "application/octet-stream":
                # aiohttp's default when the header is missing
                content_type = "image/jpeg"
            if content_type not in _PHOTO_CONTENT_TYPES:
                raise PhotoUnavailableError(f"type {content_type}")
            data = await resp.read()
            return data, content_type
