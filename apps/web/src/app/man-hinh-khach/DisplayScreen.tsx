'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MonitorSmartphone, Volume2 } from 'lucide-react';
import type { DisplayState } from '@pos/shared-types';
import { Alert, Button, CustomerDisplay, Field, Input } from '@pos/ui';
import './display-page.css';

const KEY = 'pos.display';

interface Saved {
  token: string;
  name: string;
  shopName: string;
}

function load(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

/**
 * Trang hộp QR: chưa ghép → nhập mã 6 số (quét QR trên máy bán hàng thì tự điền);
 * đã ghép → chạm một lần (bật loa + giữ màn hình sáng) → kết nối realtime, hiện trạng thái quầy.
 */
export function DisplayScreen({ backendUrl, initialCode }: { backendUrl: string; initialCode: string }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [state, setState] = useState<DisplayState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSaved(load());
    setReady(true);
  }, []);

  // ---------- Ghép ----------
  const [code, setCode] = useState(initialCode);
  const [claiming, setClaiming] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const claim = useCallback(
    async (c: string) => {
      setClaiming(true);
      setError(null);
      try {
        const res = await fetch(`${backendUrl}/public/display/claim`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: c.replace(/\s/g, '') }),
        });
        const data = (await res.json().catch(() => ({}))) as { token?: string; name?: string; shopName?: string; error?: string };
        if (!res.ok || !data.token) throw new Error(data.error ?? 'Ghép không thành công');
        const s = { token: data.token, name: data.name ?? 'Hộp QR', shopName: data.shopName ?? '' };
        localStorage.setItem(KEY, JSON.stringify(s));
        setSaved(s);
        setState({ kind: 'idle', shopName: s.shopName });
        // Bỏ ?code= khỏi địa chỉ (tải lại không ghép lần nữa)
        history.replaceState(null, '', location.pathname);
      } catch (err) {
        setError((err as Error).message === 'Failed to fetch' ? 'Không kết nối được máy chủ — kiểm tra Wi-Fi / 4G' : (err as Error).message);
      } finally {
        setClaiming(false);
      }
    },
    [backendUrl],
  );

  // Quét QR trên máy bán hàng → có sẵn mã → ghép luôn
  const autoTried = useRef(false);
  useEffect(() => {
    if (!ready || saved || !initialCode || autoTried.current) return;
    autoTried.current = true;
    void claim(initialCode);
  }, [ready, saved, initialCode, claim]);

  // ---------- Kết nối realtime ----------
  useEffect(() => {
    if (!saved || !started) return;
    let ws: WebSocket | null = null;
    let stop = false;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (stop) return;
      ws = new WebSocket(`${backendUrl.replace(/^http/, 'ws')}/pos/stream`);
      ws.onopen = () => ws?.send(JSON.stringify({ type: 'display-auth', token: saved.token }));
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(String(ev.data)) as { type?: string; state?: DisplayState };
          if (m.type === 'ready') {
            setConnected(true);
            retry = 1000;
          } else if (m.type === 'display' && m.state) setState(m.state);
        } catch {
          /* tin lạ */
        }
      };
      ws.onclose = (ev) => {
        setConnected(false);
        if (stop) return;
        if (ev.code === 4401) {
          // Bị gỡ khỏi máy bán hàng / máy bị thu hồi → về màn ghép
          localStorage.removeItem(KEY);
          setSaved(null);
          setStarted(false);
          setError(ev.reason || 'Thiết bị đã bị gỡ — ghép lại trên máy bán hàng');
          return;
        }
        timer = setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };
    connect();
    return () => {
      stop = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [saved, started, backendUrl]);

  // Giữ màn hình luôn sáng
  useEffect(() => {
    if (!started) return;
    let lock: { release(): Promise<void> } | null = null;
    const req = () =>
      void (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => undefined);
    req();
    const onVis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, [started]);

  function start() {
    // Trình duyệt chỉ cho phát âm thanh sau một lần chạm — đọc thử một câu ngắn để "mở khoá" loa
    try {
      const u = new SpeechSynthesisUtterance('Sẵn sàng');
      const vi = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('vi'));
      if (vi) u.voice = vi;
      u.lang = vi?.lang ?? 'vi-VN';
      u.volume = 0.6;
      speechSynthesis.speak(u);
    } catch {
      /* không có giọng đọc — sẽ phát tiếng "ting" */
    }
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    setStarted(true);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.replace(/\s/g, '').length !== 6) return setCodeError('Nhập đủ mã ghép 6 số');
    void claim(code);
  }

  if (!ready) return null;

  if (!saved) {
    return (
      <main className="dpage">
        <div className="dpage__card">
          <span className="dpage__icon">
            <MonitorSmartphone size={34} />
          </span>
          <h1>Ghép màn hình khách</h1>
          <p>
            Trên máy bán hàng: <b>Thiết bị quầy → Hộp QR / máy tính bảng → Thêm thiết bị</b>, rồi nhập mã 6 số hiện ra (hoặc quét mã QR bên cạnh mã).
          </p>
          <form noValidate onSubmit={submit} className="dpage__form">
            <Field error={codeError}>
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Mã ghép 6 số"
                value={code}
                maxLength={7}
                onChange={(e) => {
                  setCode(e.target.value.replace(/[^\d\s]/g, ''));
                  setCodeError(null);
                }}
                className="dpage__code"
              />
            </Field>
            <Button type="submit" size="lg" block loading={claiming}>
              Ghép
            </Button>
          </form>
          {error && <Alert>{error}</Alert>}
        </div>
      </main>
    );
  }

  if (!started) {
    return (
      <main className="dpage dpage--start" onClick={start}>
        <div className="dpage__card">
          <span className="dpage__icon">
            <Volume2 size={34} />
          </span>
          <h1>{saved.name}</h1>
          <p>{saved.shopName}</p>
          <Button size="lg" block onClick={start}>
            Chạm để bắt đầu
          </Button>
          <p className="dpage__hint">Bật loa để đọc tiền chuyển khoản; màn hình sẽ luôn sáng.</p>
        </div>
      </main>
    );
  }

  return <CustomerDisplay state={state ?? { kind: 'idle', shopName: saved.shopName }} speak offline={!connected} />;
}
