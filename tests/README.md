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
