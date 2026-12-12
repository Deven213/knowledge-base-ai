"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { FEATURE_CATEGORIES, type FeatureKey, type FeatureState } from "@/lib/features";
import { Badge, SectionCard, Switch, Toast } from "../ui";

function StatusBadge({ f }: { f: FeatureState }) {
  if (f.status === "on") return <Badge tone="green">On</Badge>;
  if (f.status === "unavailable") return <Badge tone="amber">Unavailable</Badge>;
  return <Badge tone="slate">Off</Badge>;
}

/** Modules, grouped, each with a switch. Turning one off hides it and blocks its pages and API; nothing is deleted. */
export function FeatureManagement({ initial }: { initial: FeatureState[] }) {
  const router = useRouter();
  const [features, setFeatures] = useState(initial);
  const [busyKey, setBusyKey] = useState<FeatureKey | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const byKey = (key: FeatureKey) => features.find((f) => f.key === key)!;

  async function toggle(f: FeatureState) {
    const enabled = !f.enabled;
    setBusyKey(f.key);
    try {
      const res = await fetch(`/api/features/${f.key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const body = (await res.json().catch(() => null)) as { features?: FeatureState[]; error?: string } | null;
      if (!res.ok || !body?.features) throw new Error(body?.error ?? `Request failed (${res.status})`);

      // Mention features that lost (or regained) availability because of this change.
      const changed = body.features.filter((n) => n.key !== f.key && n.available !== byKey(n.key).available).map((n) => n.name);
      setFeatures(body.features);
      setToast({
        ok: true,
        text:
          `${f.name} ${enabled ? "enabled" : "disabled"}.` +
          (changed.length ? ` ${enabled ? "Now available again" : "Now unavailable"}: ${changed.join(", ")}.` : ""),
      });
      router.refresh(); // re-render server components: sidebar, page gates, availability everywhere
    } catch (err) {
      setToast({ ok: false, text: (err as Error).message });
    } finally {
      setBusyKey(null);
    }
  }

  const onCount = features.filter((f) => f.available).length;

  return (
    <>
      <p className="mb-6 max-w-3xl text-sm text-slate-500">
        <span className="font-medium text-slate-700 tabular-nums">
          {onCount} of {features.length}
        </span>{" "}
        modules are available. Turning a feature off hides it and blocks its pages and API. No data is deleted, and turning it back on restores everything as it was.
      </p>

      <div className="space-y-6">
        {FEATURE_CATEGORIES.map((category) => {
          const inCategory = features.filter((f) => f.category === category);
          return (
            <SectionCard key={category} title={category} description={`${inCategory.filter((f) => f.available).length} of ${inCategory.length} available`} flush>
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {inCategory.map((f) => {
                  const dep = f.dependsOn ? byKey(f.dependsOn) : null;
                  const blocked = !!(dep && !dep.available);
                  const cause = f.blockedBy ? byKey(f.blockedBy).name : dep?.name;
                  return (
                    <li key={f.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-6">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-medium text-slate-900">{f.name}</h3>
                          <StatusBadge f={f} />
                          {f.roadmap && <Badge tone="blue">Coming soon</Badge>}
                        </div>
                        <p className="mt-0.5 text-sm text-slate-500">{f.description}</p>
                        {dep && (
                          <p className={`mt-1.5 flex items-start gap-1.5 text-xs ${blocked ? "text-amber-700" : "text-slate-500"}`}>
                            <Link2 className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                            <span>
                              {blocked ? (
                                <>
                                  Needs <strong className="font-medium">{cause}</strong>, which is turned off.{" "}
                                  {f.enabled ? `This stays switched on but can't be used until ${cause} is back on.` : `Turn ${cause} on first to enable this.`}
                                </>
                              ) : (
                                <>
                                  Needs <strong className="font-medium text-slate-700">{dep.name}</strong> to be on.
                                </>
                              )}
                            </span>
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        <Switch
                          checked={f.enabled}
                          disabled={blocked}
                          busy={busyKey === f.key}
                          label={`${f.enabled ? "Disable" : "Enable"} ${f.name}`}
                          onChange={() => void toggle(f)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          );
        })}
      </div>

      {toast && <Toast tone={toast.ok ? "ok" : "error"}>{toast.text}</Toast>}
    </>
  );
}
