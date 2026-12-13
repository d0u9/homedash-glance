// Placeholder client: shows the SSE stream so the transport can be checked
// by eye. The real client (reconnect, watchdog, store) replaces it.
const $ = (id) => document.getElementById(id);
const log = (line) => {
  $("log").textContent = `${new Date().toLocaleTimeString()} ${line}\n` + $("log").textContent.slice(0, 4000);
};

const es = new EventSource("/api/v1/events");
es.addEventListener("open", () => { $("status").textContent = "open"; });
es.addEventListener("error", () => { $("status").textContent = "error (browser retries)"; });
for (const name of ["snapshot", "update", "heartbeat"]) {
  es.addEventListener(name, (e) => {
    const msg = JSON.parse(e.data);
    if (msg.revision !== undefined) $("revision").textContent = msg.revision;
    $("last").textContent = `${name} ${msg.server_time}`;
    log(`${name} ${e.data}`);
  });
}
