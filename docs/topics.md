# n8n Topic Data Structures

This document defines the `data` structure of each topic that n8n provides for HomeDash, and the detail resources fetched on demand. Transport, subscription and signing are in [architecture.md](architecture.md) §5. The n8n endpoints and the frontend widgets both follow this document.

## Common Conventions

- The response body of each topic and its push body use the same envelope: `{"version", "observed_at", "data"}` (§5.1).
- `version` is the data source's `version` in the n8n `sources` table, that is, its write time (UTC ISO 8601). ISO times in one format compare as strings in time order, which meets the "monotonically increasing" requirement.
- `observed_at` is the `fetched_at` of this write.
- Summary data holds only what the home page needs and stays small. Large content such as history series and long-range data goes through the detail interface `GET /api/v1/details/{kind}/{key}`, which HomeDash requests from n8n on demand.
- Times are always UTC ISO 8601; plain dates are `YYYY-MM-DD` without a time zone.
- Units are fixed and not carried in the data: temperature in °C, wind speed in km/h, precipitation in mm, humidity and probability in %.
- Facts that change with time, such as "today" and the day of the week, are not written into topics. The browser computes them from the topic's time zone, so n8n need not push again at midnight.

## 1. Calendar `topics/calendar`

Source: the `calendar` table, the same data as the existing `GET /webhook/calendar`.

```json
{
  "timezone": "Australia/Sydney",
  "regions": [
    {"id": "au-nsw", "name": "NSW"},
    {"id": "cn", "name": "中国", "provisional": false}
  ],
  "months": {
    "2026-12": [
      {"date": "2026-12-13", "weekday": 7,
       "lunar": {"label": "十月廿四", "month": 10, "day": 24, "leap": false, "year": "丙午", "zodiac": "马"},
       "term": null, "festivals": [],
       "holidays": [{"region": "cn", "id": "cn-national-day", "name": "国庆节", "off": true}]}
    ],
    "2027-01": []
  }
}
```

- `months` holds the current and the next month, which covers the next month's dates the calendar card shows at the end of a month.
- The fields of `days` match `api-calendar.md` exactly, without `name_en`, `observed` and `observed_for`, which the home page does not use.
- n8n pushes on the first of each month and when holiday data changes.
- Detail `calendar/{YYYY-MM}`: requested when the calendar card turns to another month; it returns the existing `api-calendar` response for that month.

## 2. Weather `topics/weather`

Source: the `weather` and `air_quality` tables, that is, Open-Meteo's raw responses, trimmed and renamed by n8n before publishing.

```json
{
  "places": [
    {
      "id": "sydney", "name": "Sydney", "timezone": "Australia/Sydney",
      "current": {
        "time": "2026-12-13T04:00:00Z", "is_day": true, "weather_code": 2,
        "temperature": 30.1, "apparent_temperature": 31.0, "humidity": 48,
        "precipitation": 0, "wind_speed": 18, "wind_direction": 40, "wind_gusts": 30, "uv_index": 9
      },
      "today": {
        "date": "2026-12-13", "weather_code": 2,
        "temperature_max": 32, "temperature_min": 22,
        "sunrise": "2026-12-12T18:37:00Z", "sunset": "2026-12-13T09:00:00Z",
        "uv_index_max": 9, "precipitation_probability_max": 20
      },
      "hourly": [{"time": "2026-12-13T05:00:00Z", "temperature": 30, "weather_code": 2, "precipitation_probability": 10}],
      "daily": [{"date": "2026-12-14", "weather_code": 61, "temperature_max": 27, "temperature_min": 20, "precipitation_probability_max": 70}],
      "air": {"us_aqi": 60, "european_aqi": 35, "pm2_5": 20}
    }
  ]
}
```

- `places` is in the order configured in n8n. The first is the current location (GPS coordinates); the home page shows its details and lists the rest in a multi-city table.
- `hourly` covers the 24 hours from now, `daily` the following 7 days.
- `air` is `null` when air quality was not fetched. It comes from a different table than the weather, and each fails on its own; this follows n8n's existing design.
- `weather_code` is the WMO weather code, which the frontend maps to an icon and text.

## 3. Markets `topics/markets`

Source: the `markets` table.

```json
{
  "order": ["spx", "ndx", "cl", "audcny"],
  "instruments": {
    "spx": {
      "kind": "quote", "name": "S&P 500", "symbol": "^GSPC", "currency": "USD", "timezone": "America/New_York",
      "price": 6012.3, "previous_close": 5990.1, "change": 22.2, "change_pct": 0.37,
      "day_high": 6020.0, "day_low": 5985.5, "high_52w": 6100.0, "low_52w": 4800.0,
      "as_of": "2026-12-12T21:00:00Z", "trading": false,
      "spark": [[1797120000, 5990.1], [1797120300, 5994.0]],
      "bars_version": "2026-12-12T22:00:00Z"
    }
  }
}
```

- `order` is the order configured in n8n; `instruments` is indexed by ID.
- `spark` is the day's movement, taken from `ranges["1d"].chart`: at most 120 `[unix seconds, close]` pairs.
- `bars_version` is the `fetched_at` of the instrument's daily bars in the `bars` table, or `null` when it has none. HomeDash and the browser use it to tell whether a cached detail is stale (§5.4).
- 100 instruments take about 250 KB, within the 4 MiB limit per entry.
- Detail `bars/{id}`: the `/webhook/homedash/bars/{instrument}?days=3500` of §5.1.
- Detail `ranges/{id}`: `ranges` and `ranges_long` merged, for a later chart View.

## 4. Home Environment `topics/sensors`

Source: the `sensors` table.

```json
{
  "order": ["bedroom", "living"],
  "sensors": {
    "bedroom": {
      "name": "Bedroom", "unit": "°C", "value": 23.5, "humidity": 55,
      "available": true, "as_of": "2026-12-13T03:50:00Z", "last_reported": "2026-12-13T03:58:00Z"
    }
  }
}
```

- The fields are the table's existing fields. With `available: false`, `value` is `null`: the sensor is unreachable.
- A binding can use `observed_at_path: /sensors/bedroom/last_reported` so that each sensor shows its own report time (§12).
- Detail `sensor/{id}`: the table's `ranges` (24h, 1w, 3m, 6m, 1y), for a later history chart View.

## 5. Switch States `topics/switches` (new in n8n)

n8n has no switch data yet; it needs a new data source. The structure follows §5.4, a subset of HA's native state.

**Choosing entities: HA labels.** The list is kept only in HA: label the devices or entities to show with `homedash`. Adding or removing a device later only adds or removes the label, with no entity IDs written and no configuration changed.

Mechanism (n8n reads HA's registries directly with the read-only account; HA needs no configuration):

1. n8n reads through the existing `ha-query` websocket: `config/label_registry/list` (labels), `config/entity_registry/list_for_display` (each entity's labels `lb` and area `ai`), `config/device_registry/list` (devices' labels and areas), `config/area_registry/list` (area names) and `get_states` (states).
2. Entities with the label are listed directly; a labelled device expands into its switch-like entities (`switch.`, `light.` and so on). An entity without an area takes its device's area.
3. Order: by area name, then by entity name.

Once a new device is labelled, n8n reads it on its next run and pushes it, and the device appears on the home page; the delay depends on how often the n8n data source runs.

The same mechanism suits the e-ink panel: it reads the members of `group.home_dash`, which an HA automation can update on `entity_registry_updated` by calling `group.set` with its own label (`label_entities()`), with no firmware change. The e-ink panel uses its own label (at most 24 shown; the sandbox uses another label). The e-ink panel stays as it is for now and moves later.

```json
{
  "areas": [{"id": "living_room", "name": "Living room"}, {"id": "bedroom", "name": "Bedroom"}],
  "order": ["switch.living_light", "light.bedroom"],
  "entities": {
    "switch.living_light": {"name": "Living room light", "area": "living_room", "state": "on", "last_reported": "2026-12-13T03:00:00Z"},
    "light.bedroom": {"name": "Bedroom light", "area": "bedroom", "state": "unavailable", "last_reported": null}
  }
}
```

- `state` keeps HA's value as is, including `on`, `off`, `unavailable` and `unknown`; the frontend shows each differently.
- `order` is sorted by area, then by name.
- The label name `homedash` is set in the n8n configuration.
- Verified on the test HA (2026.11.3): an account in the `system-read-only` group can read the four registries above and `get_states` through the websocket, and `list_for_display` carries each entity's labels and area; it cannot call REST `/api/template` (401), so nothing depends on templates. Expanding device labels was not tested (the test machine has no device with a switch).
- If HomeDash later connects to HA directly, an HA Provider emits the same structure and the widgets do not change.

## Confirmed

1. The home page shows only a selected list of markets. The selected instrument IDs are set in the widget options; the topic still holds all instruments, and the rest go to a separate markets page later.
2. Switches are chosen by HA label, see section 5. HomeDash and the e-ink panel share the mechanism, each with its own label.
3. Weather places are configured in n8n and, like markets, listed in configuration order. The first is the current location, configured by GPS coordinates; the home page shows its details and lists the other places in a multi-city table.
4. The calendar shows the holidays of the current location's region and of China, including China's make-up working days (`holidays[].off` is `false`). Regions are configured in n8n's `calendar.regions`, currently `au-nsw` and `cn`.
