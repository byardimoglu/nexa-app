"use client";

import { useEffect, useState } from "react";

type ApiState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; httpStatus: number; data: unknown }
  | { status: "error"; httpStatus?: number; message: string };

export function ApiJsonPreview({ endpoint }: { endpoint: string }) {
  const [state, setState] = useState<ApiState>({ status: "idle" });

  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;

    async function run() {
      setState({ status: "loading" });

      try {
        const res = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });

        const httpStatus = res.status;
        const data = await res.json().catch(() => null);

        if (!isMounted) return;
        setState({ status: "success", httpStatus, data });
      } catch (error) {
        if (!isMounted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    void run();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [endpoint]);

  return (
    <section style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <strong>API:</strong>
        <a href={endpoint} target="_blank" rel="noreferrer">
          {endpoint}
        </a>
      </div>

      {state.status === "loading" && <p style={{ marginTop: 8 }}>Loading…</p>}

      {state.status === "error" && (
        <p style={{ marginTop: 8, color: "#b91c1c" }}>{state.message}</p>
      )}

      {state.status === "success" && (
        <>
          <p style={{ marginTop: 8 }}>HTTP: {state.httpStatus}</p>
          <pre style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>
            {JSON.stringify(state.data, null, 2)}
          </pre>
        </>
      )}
    </section>
  );
}
