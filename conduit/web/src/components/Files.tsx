import { useRef, useState } from "react";
import { LIMITS } from "@shared/limits";
import type { FileDelivery, FileRef, Node, NodeId } from "@shared/types";
import { errText, fmtBytes, fmtTime, nodeName } from "../lib/util";

const DELIVERY_TONE: Record<FileDelivery["status"], string> = {
  pending: "text-signal",
  delivered: "text-ok",
  failed: "text-bad",
};
const DELIVERY_LABEL: Record<FileDelivery["status"], string> = {
  pending: "Sending…",
  delivered: "Delivered",
  failed: "Failed",
};

export function FilesPanel({
  files,
  deliveries,
  nodes,
  attachedIds,
  onUpload,
  onDownload,
  onSend,
  onAttach,
  onDetach,
}: {
  files: FileRef[];
  deliveries: FileDelivery[];
  nodes: Node[];
  attachedIds: Set<string>;
  onUpload(file: File): Promise<void>;
  onDownload(file: FileRef): void;
  onSend(file: FileRef, nodeId: NodeId): Promise<void>;
  onAttach(file: FileRef): void;
  onDetach(id: string): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError("");
    try {
      for (const file of Array.from(list)) {
        if (file.size > LIMITS.fileBytes) {
          setError(`${file.name} is larger than ${fmtBytes(LIMITS.fileBytes)} and was skipped.`);
          continue;
        }
        try {
          await onUpload(file);
        } catch (e) {
          setError(`${file.name}: ${errText(e)}`);
        }
      }
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <section aria-label="Files">
      <div className="rounded-2xl border border-line bg-deck/95 p-3.5">
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          id="file-input"
          onChange={(e) => void pick(e.target.files)}
        />
        <label
          htmlFor="file-input"
          className={`flex h-12 cursor-pointer items-center justify-center rounded-xl border border-signal font-semibold text-signal ${
            busy ? "pointer-events-none opacity-50" : ""
          }`}
        >
          {busy ? "Uploading…" : "Upload a file"}
        </label>
        <p className="mt-2 text-sm text-mute">
          Up to {fmtBytes(LIMITS.fileBytes)} each. Files travel through the main computer, never directly between
          laptops. Secret-looking files (.env, private keys, credentials) are refused, but a name check cannot catch
          every secret, so don't upload anything sensitive.
        </p>
        {error && (
          <p role="alert" className="mt-2 rounded-lg border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
      </div>

      {files.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-mute">
          No files yet. Task outputs and uploads appear here.
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {files.map((f) => (
            <li key={f.id}>
              <FileCard
                file={f}
                nodes={nodes}
                deliveries={deliveries.filter((d) => d.fileId === f.id)}
                attached={attachedIds.has(f.id)}
                onDownload={onDownload}
                onSend={onSend}
                onAttach={onAttach}
                onDetach={onDetach}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FileCard({
  file,
  nodes,
  deliveries,
  attached,
  onDownload,
  onSend,
  onAttach,
  onDetach,
}: {
  file: FileRef;
  nodes: Node[];
  deliveries: FileDelivery[];
  attached: boolean;
  onDownload(file: FileRef): void;
  onSend(file: FileRef, nodeId: NodeId): Promise<void>;
  onAttach(file: FileRef): void;
  onDetach(id: string): void;
}) {
  const targets = nodes.filter((n) => n.id !== file.fromNodeId);
  const [to, setTo] = useState<NodeId | "">("");
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!to) return;
    setSending(true);
    try {
      await onSend(file, to);
    } finally {
      setSending(false);
    }
  };

  return (
    <article className="rounded-2xl border border-line bg-deck/95 p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-mono text-sm text-fg">{file.name}</h3>
          <p className="mt-0.5 font-mono text-[11px] text-mute">
            {fmtBytes(file.sizeBytes)} · from {file.fromNodeId ? nodeName(file.fromNodeId) : "an upload"} ·{" "}
            {fmtTime(file.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onDownload(file)}
          className="h-11 shrink-0 rounded-lg border border-line px-3 text-sm font-medium text-fg"
          aria-label={`Download ${file.name}`}
        >
          Download
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <label className="sr-only" htmlFor={`send-${file.id}`}>
          Send {file.name} to
        </label>
        <select
          id={`send-${file.id}`}
          value={to}
          onChange={(e) => setTo(e.target.value as NodeId | "")}
          className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-ink px-2 text-sm"
        >
          <option value="">Send to a laptop…</option>
          {targets.map((n) => (
            <option key={n.id} value={n.id} disabled={n.status === "offline"}>
              {n.name}
              {n.status === "offline" ? " (offline)" : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void send()}
          disabled={!to || sending}
          className="h-11 shrink-0 rounded-xl bg-signal px-4 text-sm font-semibold text-ink disabled:opacity-40"
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>

      <button
        type="button"
        onClick={() => (attached ? onDetach(file.id) : onAttach(file))}
        aria-pressed={attached}
        className={`mt-2 h-11 w-full rounded-xl border text-sm ${
          attached ? "border-signal/60 bg-signal/10 text-signal" : "border-line text-mute"
        }`}
      >
        {attached ? "Attached to the next task ✓" : "Attach to the next task"}
      </button>

      {deliveries.length > 0 && (
        <ul className="mt-2.5 space-y-1" aria-label="Deliveries">
          {deliveries.map((d) => (
            <li key={d.id} className="font-mono text-[11.5px] text-mute">
              → {nodeName(d.toNodeId)}: <span className={DELIVERY_TONE[d.status]}>{DELIVERY_LABEL[d.status]}</span>
              {d.status === "delivered" && d.savedAs ? ` as ${d.savedAs}` : ""}
              {d.status === "failed" && d.error ? `. ${d.error}` : ""}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
