# Tests

Self-contained checks with stubbed cloud/websocket layers — no Home
Assistant install and no OurGroceries account needed.

## Backend

```sh
python3 tests/backend_test.py
```

Needs `aiohttp` and `ourgroceries` (both already present wherever
Home Assistant runs this integration;
`pip install aiohttp ourgroceries` otherwise). Covers the pooled transport's cache/singleflight behaviour,
invalidation on mutation, base-name identity for quantity items
("Sallad (2)"), and unload/close semantics.

## Frontend

```sh
npm install --no-save jsdom   # one-time, only dependency
node tests/frontend_harness.test.js
```

Runs the real card JS in jsdom against a stubbed websocket backend:
snapshot first paint, optimistic add/cross-off/remove with rollback,
and the async race cases (navigation during in-flight replies,
overlapping adds, stale map/initial-load replies), plus the
add-view UX: select-all after choosing an item, quantity in the
add row on duplicate tap, local row for a brand-new item, and no
"Added" toast.
