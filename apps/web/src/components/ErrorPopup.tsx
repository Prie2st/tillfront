import { useId, useLayoutEffect, useRef } from "react";

export type ErrorNotice = {
  reason: string;
  action?: { label: string; run: () => void };
};

/** Mount once per failure. A continuing background error must not reopen a dismissed popup. */
export function ErrorPopup({ reason, action, dismiss }: ErrorNotice & { dismiss?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    // The lending wallet picker may be reopening its own dialog in this render.
    const frame = requestAnimationFrame(() => {
      if (!dismiss && document.querySelector("dialog.error-popup[open]")) return;
      dialog.showModal();
    });
    return () => {
      cancelAnimationFrame(frame);
      dialog.close();
    };
  }, []);

  function close() {
    ref.current?.close();
    dismiss?.();
  }

  return (
    <dialog
      className="error-popup"
      ref={ref}
      role="alertdialog"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div className="error-content">
        <svg className="error-symbol" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="24" fill="currentColor" opacity=".09" />
          <circle cx="24" cy="24" r="11" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M24 18.5v6" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="24" cy="29" r="1.4" fill="currentColor" />
        </svg>
        <h2 id={id}>{reason}</h2>
        <button
          type="button"
          className="primary"
          onClick={() => {
            close();
            action?.run();
          }}
        >
          {action?.label ?? "Got it"}
        </button>
        {action && <button type="button" className="plain" onClick={close}>Cancel</button>}
      </div>
    </dialog>
  );
}
