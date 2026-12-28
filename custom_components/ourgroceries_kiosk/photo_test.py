"""Photo proxy tests, run against Home Assistant's real auth middleware."""

from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest
from aiohttp import web
from homeassistant.components.http.auth import async_sign_path
from homeassistant.setup import async_setup_component

import custom_components.ourgroceries_kiosk as integration
from custom_components.ourgroceries_kiosk import api as api_module
from custom_components.ourgroceries_kiosk.const import DOMAIN

PHOTO = "/api/ourgroceries_kiosk/photo/abc123"


@pytest.fixture
async def api(hass):
    """Register the view and WebSocket commands with a stubbed API."""
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "websocket_api", {})
    stub = AsyncMock(spec=api_module.OurGroceriesAPI)
    stub.fetch_photo.return_value = (b"img", "image/png")
    items = [{"name": "Milk", "photo_id": "abc123"}, {"name": "Egg", "photo_id": ""}]
    stub.get_list_items.return_value = items
    stub.get_categories.return_value = {"categories": ["Dairy"], "master_items": items}
    hass.data[DOMAIN] = {"entry": stub}
    integration._register_websocket_handlers(hass)
    hass.http.register_view(integration.OurGroceriesPhotoView())
    return stub


@pytest.mark.parametrize("query", ["", "?authSig=garbage"])
async def test_unsigned_request_is_refused(api, hass_client_no_auth, query):
    client = await hass_client_no_auth()
    resp = await client.get(PHOTO + query)
    # 403, not 401: HA counts 401s towards IP bans
    assert resp.status == 403
    api.fetch_photo.assert_not_called()


async def test_signature_expires_and_covers_one_photo(hass, api, hass_client_no_auth):
    client = await hass_client_no_auth()
    expired = async_sign_path(hass, PHOTO, timedelta(seconds=-60))
    assert (await client.get(expired)).status == 403
    other = async_sign_path(hass, PHOTO, timedelta(hours=1)).replace("abc123", "zzz")
    assert (await client.get(other)).status == 403
    api.fetch_photo.assert_not_called()


@pytest.mark.parametrize(
    ("command", "key"),
    [
        ({"type": "ourgroceries_kiosk/get_list_items", "list_id": "L"}, "items"),
        ({"type": "ourgroceries_kiosk/get_categories"}, "master_items"),
    ],
)
async def test_websocket_urls_load_and_are_stable(
    api, hass_ws_client, hass_client_no_auth, command, key
):
    ws = await hass_ws_client()
    urls = []
    for _ in range(2):
        await ws.send_json_auto_id(command)
        with_photo, without_photo = (await ws.receive_json())["result"][key]
        assert without_photo["photo_url"] == ""
        urls.append(with_photo["photo_url"])
    assert urls[0] == urls[1]
    # The API's own dicts must stay free of per-user URLs
    assert "photo_url" not in api.get_list_items.return_value[0]

    resp = await (await hass_client_no_auth()).get(urls[0])
    assert resp.status == 200
    assert await resp.read() == b"img"
    assert resp.headers["Cache-Control"].startswith("private")
    assert resp.headers["X-Content-Type-Options"] == "nosniff"


async def test_url_is_per_session_and_renewed(hass, api):
    sign = integration._signed_photo_url
    with patch.object(integration.time, "monotonic", return_value=0.0) as clock:
        with patch.object(
            integration, "async_sign_path", side_effect=["a1", "b1", "a2"]
        ):
            assert sign(hass, "a", "p") == "a1"
            assert sign(hass, "b", "p") == "b1"
            clock.return_value = integration.PHOTO_URL_REUSE_SECONDS + 1
            assert sign(hass, "a", "p") == "a2"
    assert len(hass.data[integration.PHOTO_URLS_KEY]) == 1


@pytest.mark.parametrize(
    ("status", "content_type", "expected", "logins"),
    [
        (200, "image/png", "image/png", 0),
        (200, "application/octet-stream", "image/jpeg", 0),
        (200, "image/svg+xml", None, 0),
        (404, "text/html", None, 0),
        (500, "text/plain", None, 0),
        (401, "text/plain", None, 1),
        (200, "text/html", None, 1),
    ],
)
async def test_fetch_photo(
    aiohttp_client, socket_enabled, status, content_type, expected, logins
):
    async def handler(_request):
        return web.Response(status=status, body=b"x", content_type=content_type)

    app = web.Application()
    app.router.add_get("/your-lists/photo/{id}", handler)
    server = await aiohttp_client(app)
    client = api_module.OurGroceriesAPI("user", "pass")
    client._client = AsyncMock(_session_key="key")
    client._logged_in = True
    real_get = api_module.aiohttp.ClientSession.get

    def local_get(session, url, **kwargs):
        path = url.removeprefix("https://www.ourgroceries.com")
        return real_get(session, server.make_url(path), **kwargs)

    with (
        patch.object(api_module.aiohttp.ClientSession, "get", local_get),
        patch.object(client, "_force_relogin", AsyncMock()) as relogin,
    ):
        if expected:
            assert await client.fetch_photo("p") == (b"x", expected)
        else:
            with pytest.raises((ValueError, api_module.PhotoUnavailableError)):
                await client.fetch_photo("p")
    await client.close()
    assert relogin.await_count == logins
