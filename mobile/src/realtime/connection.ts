import { api } from "../api/client";
import { apiUrl } from "../lib/env";
import { backoff } from "../sync/backoff";
import { status } from "../sync/runner";

export function connectEvents(onEvent: (event: string) => void) {
  let stopped = false;
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let heartbeat: ReturnType<typeof setInterval>;
  let attempts = 0;
  let lastPong = 0;

  function reconnect() {
    clearInterval(heartbeat);
    if (stopped) return;
    status.setState({ socket: "retrying" });
    retry = setTimeout(open, backoff(attempts++));
  }

  async function open() {
    status.setState({ socket: "connecting" });
    try {
      const { ticket } = await api<{ ticket: string }>("/api/auth/ws-ticket/", {
        method: "POST",
      });
      if (stopped) return;
      const wsUrl = apiUrl.replace(/^http/, "ws");
      const connection = new WebSocket(
        `${wsUrl}/ws/events/?ticket=${encodeURIComponent(ticket)}`,
      );
      socket = connection;
      connection.onopen = () => {
        if (stopped) return;
        attempts = 0;
        lastPong = Date.now();
        status.setState({ socket: "connected" });
        heartbeat = setInterval(() => {
          if (Date.now() - lastPong > 55_000) connection.close();
          else if (connection.readyState === WebSocket.OPEN)
            connection.send(JSON.stringify({ event: "ping" }));
        }, 25_000);
      };
      connection.onmessage = ({ data }) => {
        try {
          const { event } = JSON.parse(String(data));
          if (event === "pong") lastPong = Date.now();
          else if (!stopped && typeof event === "string") onEvent(event);
        } catch {
          /* The next valid event can still be processed. */
        }
      };
      connection.onerror = () => connection.close();
      connection.onclose = reconnect;
    } catch {
      reconnect();
    }
  }

  void open();
  return () => {
    stopped = true;
    clearInterval(heartbeat);
    clearTimeout(retry);
    socket?.close();
    status.setState({ socket: "offline" });
  };
}
