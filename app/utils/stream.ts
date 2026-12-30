// using tauri command to send request
// see src-tauri/src/stream.rs, and src-tauri/src/main.rs
// Register before dispatch: the native response task can emit chunks before
// stream_fetch returns the request ID and headers.

type ResponseEvent = {
  id: number;
  payload: {
    request_id: number;
    status?: number;
    chunk?: number[];
  };
};

type StreamResponse = {
  request_id: number;
  status: number;
  status_text: string;
  headers: Record<string, string>;
};

export function fetch(url: string, options?: RequestInit): Promise<Response> {
  const tauri = window.__TAURI__;
  if (tauri) {
    const {
      signal,
      method = "GET",
      headers: _headers = {},
      body = [],
    } = options || {};
    const abortReason = () =>
      signal?.reason ??
      new DOMException("The operation was aborted", "AbortError");
    if (signal?.aborted) return Promise.reject(abortReason());

    let unlisten: (() => void) | undefined;
    const detach = async () => {
      try {
        await unlisten?.();
      } catch (e) {
        console.error("stream unlisten error", e);
      }
    };
    let setRequestId!: (id?: number) => void;
    const requestIdPromise = new Promise<number | undefined>(
      (resolve) => (setRequestId = resolve),
    );
    const ts = new TransformStream();
    const writer = ts.writable.getWriter();

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", onAbort);
      // Release any queued events if startup ends without a request ID.
      setRequestId();
      void detach();
      writer.ready.then(() => {
        writer.close().catch((e) => console.error(e));
      });
    };

    const requestHeaders: Record<string, string> = {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7",
      "User-Agent": navigator.userAgent,
    };
    for (const item of new Headers(_headers || {})) {
      requestHeaders[item[0]] = item[1];
    }

    const onResponse = (e: ResponseEvent) =>
      requestIdPromise.then((request_id) => {
        const { request_id: rid, chunk, status } = e?.payload || {};
        if (closed || request_id != rid) {
          return;
        }
        if (chunk) {
          writer.ready.then(() => {
            writer.write(new Uint8Array(chunk));
          });
        } else if (status === 0) {
          // end of body
          close();
        }
      });
    let onAbort: () => void;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => {
        close();
        reject(abortReason());
      };
      signal?.addEventListener("abort", onAbort);
    });

    const start = async () => {
      // @ts-ignore event is exposed by the Tauri bridge
      unlisten = await tauri.event.listen("stream-response", onResponse);
      if (closed) {
        // Aborted while the bridge was registering the listener.
        void detach();
        throw abortReason();
      }

      const res: StreamResponse = await tauri.invoke("stream_fetch", {
        method: method.toUpperCase(),
        url,
        headers: requestHeaders,
        // TODO FormData
        body:
          typeof body === "string"
            ? Array.from(new TextEncoder().encode(body))
            : [],
      });
      const { request_id, status, status_text: statusText, headers } = res;
      if (closed) throw abortReason();
      const response = new Response(ts.readable, {
        status,
        statusText,
        headers,
      });
      setRequestId(request_id);
      if (status >= 300) {
        setTimeout(close, 100);
      }
      return response;
    };

    return Promise.race([aborted, start()]).catch((e) => {
      close();
      if (signal?.aborted) throw e;
      console.error("stream error", e);
      return new Response("", { status: 599 });
    });
  }
  return window.fetch(url, options);
}
