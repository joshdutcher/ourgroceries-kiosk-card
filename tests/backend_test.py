"""Backend tests with a stubbed cloud command layer.

Run from the repository root:  python3 tests/backend_test.py
No Home Assistant install needed; api.py is loaded directly and the
cloud command layer is stubbed.
"""
import asyncio
import importlib.util
import sys
import time
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "og_api",
    Path(__file__).resolve().parents[1]
    / "custom_components" / "ourgroceries_kiosk" / "api.py",
)
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
OurGroceriesAPI = _mod.OurGroceriesAPI

failures = 0


def check(name, cond):
    global failures
    print(f"{'PASS' if cond else 'FAIL'}  {name}")
    if not cond:
        failures += 1


class FakeClient:
    _team_id = "team"
    _session_key = "key"
    _category_id = "CAT"
    _master_list_id = "MASTER"

    async def login(self):
        pass


async def main():
    api = OurGroceriesAPI("u", "p")
    api._client = FakeClient()
    api._logged_in = True

    calls = []

    async def fake_command(command, **payload):
        calls.append((command, payload.get("listId")))
        await asyncio.sleep(0.05)
        if command == "getOverview":
            return {"shoppingLists": [
                {"id": "L1", "name": "Shopping List", "activeCount": 1},
                {"id": "L2", "name": "Biltema", "activeCount": 0},
            ]}
        if command == "getList" and payload["listId"] == "CAT":
            return {"list": {"id": "CAT", "items": [
                {"id": "c1", "value": "Mejeri"}]}}
        if command == "getList" and payload["listId"] == "MASTER":
            return {"list": {"id": "MASTER", "items": [
                {"id": "m1", "value": "Mjölk", "categoryId": "c1",
                 "addedCount": 3}]}}
        if command == "getList":
            items = [{"id": "i1", "value": "Bröd"}]
            if payload["listId"] == "L1":
                # Quantity lives in the name after a duplicate add.
                items.append({"id": "i2", "value": "Sallad (2)"})
            return {"list": {"id": payload["listId"], "items": items}}
        return {}

    api._command = fake_command

    # Singleflight: 5 overlapping get_lists -> 1 cloud call
    await asyncio.gather(*(api.get_lists() for _ in range(5)))
    check("singleflight get_lists x5 = 1 cloud call",
          calls.count(("getOverview", None)) == 1)

    # Cache: repeat within TTL -> still 1
    await api.get_lists()
    check("cache get_lists within TTL",
          calls.count(("getOverview", None)) == 1)

    # Categories: parallel fetch (2 x 50ms in ~50ms, not 100ms) + cached
    t0 = time.perf_counter()
    cats = await api.get_categories()
    dt = time.perf_counter() - t0
    check(f"categories parallel ({dt*1000:.0f}ms < 90ms)", dt < 0.09)
    check("categories content", cats["master_categories"] == {"mjölk": "Mejeri"})
    n = len(calls)
    await api.get_categories()
    check("categories cached", len(calls) == n)

    # Item list map reuses cached lists; fetches each list once
    item_map = await api.get_item_list_map()
    check("item_list_map content, quantity keyed by base name",
          item_map == {"bröd": ["Shopping List", "Biltema"],
                       "sallad": ["Shopping List"]})
    check("item_list_map did not refetch overview",
          calls.count(("getOverview", None)) == 1)

    # Mutation invalidates lists + map + items
    await api.add_item("L1", "Mjölk")
    n_overview = calls.count(("getOverview", None))
    await api.get_lists()
    check("add_item invalidates lists cache",
          calls.count(("getOverview", None)) == n_overview + 1)

    # get_list_items singleflight, no TTL cache
    before = calls.count(("getList", "L1"))
    await asyncio.gather(*(api.get_list_items("L1") for _ in range(3)))
    check("singleflight get_list_items x3 = 1 cloud call",
          calls.count(("getList", "L1")) == before + 1)
    await api.get_list_items("L1")
    check("get_list_items short-TTL cached (map reuse)",
          calls.count(("getList", "L1")) == before + 1)
    await api.add_item("L1", "Ägg")
    await api.get_list_items("L1")
    check("add_item invalidates items cache",
          calls.count(("getList", "L1")) == before + 2)

    # In-flight read started before a mutation must not repopulate cache
    api2 = OurGroceriesAPI("u", "p")
    api2._client = FakeClient()
    api2._logged_in = True
    gate = asyncio.Event()

    async def slow_command(command, **payload):
        if command == "getOverview":
            await gate.wait()
            return {"shoppingLists": [
                {"id": "L1", "name": "Shopping List", "activeCount": 1}]}
        return {}

    api2._command = slow_command
    task = asyncio.ensure_future(api2.get_lists())
    await asyncio.sleep(0.01)
    api2._invalidate("lists")  # mutation lands mid-flight
    gate.set()
    await task
    check("pre-mutation in-flight read not cached",
          "lists" not in api2._cache)


    # Category change for a quantity item matches the master entry
    # by base name and the shopping-list item by full name.
    api3 = OurGroceriesAPI("u", "p")
    api3._client = FakeClient()
    api3._logged_in = True
    changes = []

    async def category_command(command, **payload):
        if command == "getList" and payload["listId"] == "CAT":
            return {"list": {"id": "CAT", "items": [
                {"id": "c1", "value": "Mejeri"},
                {"id": "c2", "value": "Dryck"}]}}
        if command == "getList" and payload["listId"] == "MASTER":
            return {"list": {"id": "MASTER", "items": [
                {"id": "m1", "value": "Milk", "categoryId": "c1"}]}}
        if command == "getList" and payload["listId"] == "L1":
            return {"list": {"id": "L1", "items": [
                {"id": "i1", "value": "Milk (2)", "categoryId": "c1"},
                {"id": "i2", "value": "Milk", "categoryId": "c1"}]}}
        if command == "changeItemValue":
            changes.append(payload)
            return {}
        return {}

    api3._command = category_command
    await api3.set_item_category("Milk (2)", "Dryck", list_id="L1")
    check("category: master matched by base name, list item by full name",
          [(c["listId"], c["itemId"], c["categoryId"]) for c in changes]
          == [("MASTER", "m1", "c2"), ("L1", "i1", "c2")])
    await api3.close()

    # Master categories keyed by base name even if the master entry
    # itself carries a quantity suffix.
    api4 = OurGroceriesAPI("u", "p")
    api4._client = FakeClient()
    api4._logged_in = True

    async def master_qty_command(command, **payload):
        if command == "getList" and payload["listId"] == "CAT":
            return {"list": {"id": "CAT", "items": [
                {"id": "c1", "value": "Mejeri"}]}}
        if command == "getList" and payload["listId"] == "MASTER":
            return {"list": {"id": "MASTER", "items": [
                {"id": "m1", "value": "Sallad (2)", "categoryId": "c1"}]}}
        return {}

    api4._command = master_qty_command
    cats4 = await api4.get_categories()
    check("categories: master quantity keyed by base name",
          cats4["master_categories"] == {"sallad": "Mejeri"})
    await api4.close()

    # Close cancels outstanding shared reads and never reopens.
    api5 = OurGroceriesAPI("u", "p")
    api5._client = FakeClient()
    api5._logged_in = True
    gate5 = asyncio.Event()

    async def hanging_command(command, **payload):
        # Mirror the real _command's closed check (stubbed here).
        api5._raise_if_closed()
        await gate5.wait()
        return {"shoppingLists": []}

    api5._command = hanging_command
    read_task = asyncio.ensure_future(api5.get_lists())
    await asyncio.sleep(0.01)
    await asyncio.wait_for(api5.close(), timeout=2)
    check("close: outstanding shared read cancelled",
          read_task.done() and read_task.cancelled())
    check("close: no session left or recreated",
          api5._http is None and api5._inflight == {})
    for name, coro in [
        ("get_lists", api5.get_lists()),
        ("add_item", api5.add_item("L1", "Mjölk")),
        ("warm_cache returns quietly", None),
    ]:
        if coro is None:
            await api5.warm_cache()
            check(f"close: {name}", True)
            continue
        try:
            await coro
            check(f"close: {name} refuses after close", False)
        except RuntimeError:
            check(f"close: {name} refuses after close", True)
    try:
        api5._http_session()
        check("close: _http_session refuses to reopen", False)
    except RuntimeError:
        check("close: _http_session refuses to reopen", True)
    await api5.close()  # idempotent
    check("close: idempotent", api5._http is None)

    # A call failing after close is not retried via re-auth.
    api6 = OurGroceriesAPI("u", "p")
    api6._client = FakeClient()
    api6._logged_in = True
    attempts = []

    async def failing_command(command, **payload):
        attempts.append(command)
        api6._closed = True  # unload lands mid-call
        raise ValueError("session expired")

    api6._command = failing_command
    try:
        await api6.add_item("L1", "Mjölk")
        check("close: no re-auth retry after close", False)
    except ValueError:
        check("close: no re-auth retry after close",
              attempts == ["insertItem"])

    await api.close()
    await api2.close()
    print("\nALL PASS" if failures == 0 else f"\n{failures} FAILURES")
    sys.exit(1 if failures else 0)


asyncio.run(main())
