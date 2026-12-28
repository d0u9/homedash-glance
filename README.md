# homedash-glance

A glanceable live dashboard for any screen. One Go binary reads data from
any producer that speaks its [contracts](contracts/), keeps it in memory and
pushes it to browsers over SSE. There is no database, and nothing is fetched
until a browser is connected.

Widgets: calendar, weather, markets, floor plan, sensors, servers, news and
more, plus your own as [plugins](docs/plugins.md).

## Try the demo

You need Go and Node.js. The demo shows invented data.

```bash
make build
```

Serve the sample data, and leave it running:

```bash
python3 -m http.server 8090 --bind 127.0.0.1 --directory examples/demo
```

In another terminal:

```bash
bin/homedash-glance -config examples/demo/config.yaml
```

Open http://127.0.0.1:8080/.

## Use your own data

Write a configuration file; [the demo's](examples/demo/config.yaml) is a
starting point, and the [schema](contracts/config/schema.json) lists every
key. Each source names a contract and where to read it:

- **Pull** an HTTP address at an interval, **subscribe** over WebSub, or read
  a **file**.
- A source can subscribe to several topics (`websub.topics`); its mapping
  combines them.
- A producer that sends another format needs a jq mapping. See the
  [weather recipe](examples/recipes/open-meteo-weather/).
- Secrets are read from environment variables, named by the `*_env` keys.

Check a configuration without serving:

```bash
bin/homedash-glance check -config path/to/config.yaml
```

Check what a mapping makes of one input:

```bash
bin/homedash-glance map -mapping path/to/weather.jq -input path/to/answer.json
```

Write the contracts this build implements to a tar archive, to check a producer
against them offline:

```bash
bin/homedash-glance contracts export > contracts.tar
```

## Run the container

```bash
docker run -p 8080:8080 -v ./config:/etc/homedash-glance:ro ghcr.io/d0u9/homedash-glance
```

`config/` holds `config.yaml` and the directories it names, readable by
user 65532. In it, listen on `0.0.0.0:8080` and allow the host name your
browser uses. The program writes no files.

There is no login. `server.allowed_hosts` limits the host names it answers
to, not who can connect: keep it on a network you trust.

## Develop

`make check` runs every check. The [architecture](docs/architecture.md)
describes the target design, parts of which are not built yet.
