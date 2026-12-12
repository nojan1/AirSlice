import { useState } from "react";
import { api } from "./api";
import type { Printer, QueueEntry } from "./types";
import { WarnTip, fmtDuration, isBusy, remoteImg, toast, usePoll } from "./ui";
import { money } from "./Trays";
import { tr } from "./i18n";

/** "Bambu Lab P1S 0.4 nozzle" → "P1S 0.4 nozzle" */
function groupName(profile: string) {
  return profile.replace(/^Bambu Lab /i, "");
}

/** Free to take the next print: online, idle, not switched off. */
function isFree(p: Printer) {
  return p.status.connected && !isBusy(p.status) && p.power?.on !== false;
}

/** The queue on the print page, one group per printer type (what it was
 * sliced for), so a print can go to whichever printer of that type is free. */
export function QueueBoard({ printers }: { printers: Printer[] | null }) {
  const [queue, setQueue] = useState<QueueEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      setQueue(await api.get<QueueEntry[]>("queue"));
    } catch {
      /* keep the last */
    }
  };
  usePoll(load, 5000);
  if (!queue || queue.length === 0) return null;

  async function act(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      await load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const groups = [...new Set(queue.map((q) => q.group))];
  return (
    <section className="queue-board">
      <h2>{tr("Queue")}</h2>
      {groups.map((g) => {
        const items = queue.filter((q) => q.group === g);
        const total = items.reduce((s, q) => s + (q.prediction_secs ?? 0), 0);
        const priced = items.filter((q) => q.cost);
        // Only a full total: a sum missing some prints would look exact.
        const totalCost = priced.length === items.length && priced.length > 0 ? { total: priced.reduce((s, q) => s + q.cost!.total, 0), currency: priced[0].cost!.currency } : null;
        // Colours the prints still need that no tray holds: which spools to load, for which prints.
        const missing: { key: string; color: string; label: string; prints: number[] }[] = [];
        items.forEach((q, i) =>
          (q.colours ?? [])
            .filter((c) => !c.loaded)
            .forEach((c) => {
              const key = `${c.name}|${c.kind}`;
              const m = missing.find((x) => x.key === key) ?? missing[missing.push({ key, color: c.color, label: `${tr(c.name)} ${c.kind}`, prints: [] }) - 1];
              if (!m.prints.includes(i + 1)) m.prints.push(i + 1);
            }),
        );
        const ofType = (printers ?? []).filter((p) => p.machine_profile === g);
        const free = ofType.filter(isFree);
        // Free printers of other types: a print can be sliced again for them.
        const others = (printers ?? []).filter((p) => p.machine_profile !== g && isFree(p));
        return (
          <div key={g} className="panel queue-group">
            <div className="row">
              <b className="grow">{groupName(g)}</b>
              <button
                className="btn ghost small"
                disabled={busy}
                onClick={() =>
                  window.confirm(items.length === 1 ? tr("Remove the 1 print from the {0} queue? It stays sliced in the history.", [groupName(g)]) : tr("Remove all {0} prints from the {1} queue? They stay sliced in the history.", [items.length, groupName(g)])) &&
                  act(() => api.del(`queue?group=${encodeURIComponent(g)}`), tr("Queue cleared"))
                }
              >
                {tr("Clear queue")}
              </button>
            </div>
            <div className="faint small num">
                {items.length === 1 ? tr("1 print") : tr("{0} prints", [items.length])}
                {total ? `, ${fmtDuration(total)}` : ""}
                {totalCost ? `, ≈\u00a0${money(totalCost)}` : ""}
              </div>
            {missing.length > 0 && (
              <div className="queue-missing small">
                <span className="faint">{tr("Not loaded:")}</span>
                {missing.map((m) => (
                  <span key={m.key} className="queue-missing-item" title={m.prints.length === 1 ? tr("For print {0}", [m.prints[0]]) : tr("For prints {0}", [m.prints.join(", ")])}>
                    <span className="cdot" style={{ background: m.color }} aria-hidden />
                    {m.label} <span className="faint num">({m.prints.join(", ")})</span>
                  </span>
                ))}
              </div>
            )}
            <p className="faint small" style={{ margin: "2px 0 8px" }}>
              {free.length
                ? tr("Free now: {0}. Clear the plate before you start.", [free.map((p) => p.name).join(", ")])
                : ofType.length
                  ? tr("No {0} is free right now.", [groupName(g)])
                  : tr("No printer of this type is set up.")}
            </p>
            <ol className="queue">
              {items.map((q, i) => (
                <li key={q.id}>
                  {q.has_thumbnail && q.plate ? (
                    <img className="plate-thumb" src={`api/jobs/${q.job_id}/plates/${q.plate}/thumbnail`} alt="" loading="lazy" />
                  ) : q.cover ? (
                    <img src={remoteImg(q.cover)} alt="" loading="lazy" />
                  ) : (
                    <div className="thumb-ph">{i + 1}</div>
                  )}
                  <a href={`#/job/${q.job_id}`}>
                    <div className="file-name">
                      {i + 1}. {q.title}
                    </div>
                    {q.plate_label && <div className="file-meta ellipsis">{q.plate_label[0].toUpperCase() + q.plate_label.slice(1)}</div>}
                    {q.slicing ? (
                      <div className="file-meta">{q.progress ? tr("Slicing… {0} %", [q.progress.percent]) : tr("Slicing…")}</div>
                    ) : (
                      <div className="file-meta">
                        {fmtDuration(q.prediction_secs)}
                        {q.weight_g ? `, ${Math.round(q.weight_g)} g` : ""}
                        {q.cost ? `, ≈\u00a0${money(q.cost)}` : ""}
                        {(q.colours?.length ?? 0) > 0 && (
                          <span className="cdots">
                            {q.colours!.map((c) => (
                              <span
                                key={`${c.color}${c.kind}`}
                                className={`cdot ${c.loaded ? "" : "missing"}`}
                                style={{ background: c.color }}
                                title={c.loaded ? `${tr(c.name)} ${c.kind}` : tr("{0} {1} — not loaded", [tr(c.name), c.kind])}
                                aria-label={c.loaded ? `${tr(c.name)} ${c.kind}` : tr("{0} {1} — not loaded", [tr(c.name), c.kind])}
                              />
                            ))}
                            {!q.filament_ok && <WarnTip label={tr("Filament not loaded")} lines={q.filament_warnings?.length ? q.filament_warnings : [tr("Filament not loaded — tap to choose trays")]} />}
                          </span>
                        )}
                        {!q.filament_ok && !q.colours?.length && <WarnTip label={tr("Filament not loaded")} lines={q.filament_warnings?.length ? q.filament_warnings : [tr("Filament not loaded — tap to choose trays")]} />}
                      </div>
                    )}
                  </a>
                  <div className="queue-actions">
                    <button className="btn ghost small" aria-label={tr("Move {0} up", [q.title])} disabled={busy || i === 0} onClick={() => act(() => api.post(`queue/${q.id}/move`, { direction: "up" }))}>
                      ↑
                    </button>
                    <button
                      className="btn ghost small"
                      aria-label={tr("Move {0} down", [q.title])}
                      disabled={busy || i === items.length - 1}
                      onClick={() => act(() => api.post(`queue/${q.id}/move`, { direction: "down" }))}
                    >
                      ↓
                    </button>
                    <button className="btn ghost small" aria-label={tr("Remove {0} from the queue", [q.title])} disabled={busy} onClick={() => window.confirm(tr("Remove “{0}” from the queue?", [q.title])) && act(() => api.del(`queue/${q.id}`), tr("Removed from the queue"))}>
                      ✕
                    </button>
                  </div>
                  {!q.slicing && (free.length > 0 || (others.length > 0 && !q.presliced)) && (
                    <div className="queue-start">
                      {free.map((p) => (
                        <button
                          key={p.id}
                          className="btn small primary"
                          disabled={busy}
                          // Opens the print: trays and options are checked there before it starts.
                          onClick={() => {
                            location.hash = `#/job/${q.job_id}`;
                          }}
                        >
                          {tr("Start on {0}…", [p.name])}
                        </button>
                      ))}
                      {!q.presliced &&
                        others.map((p) => (
                          <button
                            key={p.id}
                            className="btn small"
                            disabled={busy}
                            onClick={() => {
                              if (!window.confirm(tr("Slice “{0}” again for {1} ({2})? It leaves this queue and joins the {2} queue once it's sliced.", [q.title, p.name, groupName(p.machine_profile)]))) return;
                              void act(() => api.post(`queue/${q.id}/reslice`, { printer_id: p.id }), tr("Slicing for {0}", [p.name]));
                            }}
                          >
                            {tr("Slice for {0}", [p.name])}
                          </button>
                        ))}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </section>
  );
}
