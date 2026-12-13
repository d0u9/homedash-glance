# Open-Meteo's forecast API to homedash.weather, one place.
# Request it with timeformat=unixtime and these variables:
#   current=weather_code,temperature_2m,apparent_temperature,
#     relative_humidity_2m,precipitation,wind_speed_10m,
#     wind_direction_10m,wind_gusts_10m,uv_index
#   hourly=temperature_2m,weather_code,precipitation_probability
#   daily=weather_code,temperature_2m_max,temperature_2m_min,
#     precipitation_probability_max,sunrise,sunset,uv_index_max
# Set the place's id and name below. Open-Meteo refreshes every 15
# minutes, so the sample promises one update within 45.
def place: {id: "home", name: "Home"};

def iso: todate;
def local_date($offset): (. + $offset) | todate | .[0:10];
. as $f
| $f.utc_offset_seconds as $offset
| $f.current as $c
| $f.daily as $d
| $f.hourly as $h
| {
    contract: "homedash.weather",
    contract_version: 1,
    data_version: ($c.time | tostring),
    observed_at: ($c.time | iso),
    max_silence_seconds: 2700,
    data: {items: [place + {
      timezone: $f.timezone,
      current: {
        time: ($c.time | iso),
        weather_code: $c.weather_code,
        temperature: $c.temperature_2m,
        apparent_temperature: $c.apparent_temperature,
        humidity: $c.relative_humidity_2m,
        precipitation: $c.precipitation,
        wind_speed: $c.wind_speed_10m,
        wind_direction: $c.wind_direction_10m,
        wind_gusts: $c.wind_gusts_10m,
        uv_index: $c.uv_index
      },
      days: [range($d.time | length) | {
        date: ($d.time[.] | local_date($offset)),
        weather_code: $d.weather_code[.],
        temperature_max: $d.temperature_2m_max[.],
        temperature_min: $d.temperature_2m_min[.],
        precipitation_probability_max: $d.precipitation_probability_max[.],
        sunrise: ($d.sunrise[.] | if . then iso else null end),
        sunset: ($d.sunset[.] | if . then iso else null end),
        uv_index_max: $d.uv_index_max[.]
      }][0:10],
      hours: [range($h.time | length) | select($h.time[.] + 3600 > $c.time) | {
        time: ($h.time[.] | iso),
        weather_code: $h.weather_code[.],
        temperature: $h.temperature_2m[.],
        precipitation_probability: $h.precipitation_probability[.]
      }][0:48],
      air: null
    }]}
  }
