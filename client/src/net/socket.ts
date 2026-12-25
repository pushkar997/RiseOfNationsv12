import type { ClientMessage, ServerMessage } from '../../../shared/types';

type MessageHandler = (msg: ServerMessage) => void;

export class GameSocket {
  private ws: WebSocket | null = null;
  private handlers = new Set<MessageHandler>();
  private reconnectTimer: number | null = null;
  private closedManually = false;
  public connected = false;
  public latencyMs = 0;
  private pingTimer: number | null = null;

  public onStatusChange?: (connected: boolean) => void;

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect(): Promise<void> {
    this.closedManually = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.onStatusChange?.(true);
        if (this.reconnectTimer) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.startPing();
        // Auto-reconnect if saved session exists
        try {
          const savedCode = sessionStorage.getItem('eod_roomCode');
          const savedToken = sessionStorage.getItem('eod_reconnectToken');
          const savedName = sessionStorage.getItem('eod_playerName') || 'Player';
          const savedNation = (sessionStorage.getItem('eod_nation') || 'aurelia') as never;
          if (savedCode && savedToken) {
            this.send({
              type: 'join_room',
              roomCode: savedCode,
              reconnectToken: savedToken,
              name: savedName,
              nation: savedNation,
            });
          }
        } catch {
          // ignore storage errors
        }
        resolve();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          if (msg.type === 'pong') {
            this.latencyMs = Math.max(0, Math.round(performance.now() - msg.ts));
            return;
          }
          if (msg.type === 'welcome') {
            try {
              sessionStorage.setItem('eod_roomCode', msg.roomCode);
              sessionStorage.setItem('eod_reconnectToken', msg.reconnectToken);
            } catch {
              // ignore
            }
          }
          for (const h of this.handlers) h(msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.onStatusChange?.(false);
        this.stopPing();
        if (!this.closedManually && !this.reconnectTimer) {
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 1500);
        }
      };

      ws.onerror = () => {
        // handled by close
      };
    });
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.connected) {
        this.send({ type: 'ping', ts: performance.now() });
      }
    }, 3000);
  }

  private stopPing() {
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  clearSession() {
    try {
      sessionStorage.removeItem('eod_roomCode');
      sessionStorage.removeItem('eod_reconnectToken');
    } catch {
      // ignore
    }
  }

  disconnect() {
    this.closedManually = true;
    this.stopPing();
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }
}

export const gameSocket = new GameSocket();
