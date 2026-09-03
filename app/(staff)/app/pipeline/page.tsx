import { getDb } from "@/lib/db";
import { leads, pipelineStages, quotes, vehicles } from "@/lib/db/schema";
import { formatMoney, vehicleLabel } from "@/lib/utils";
import Link from "next/link";
import { moveLeadStage } from "@/lib/actions/pipeline";

export default async function PipelinePage() {
  const db = await getDb();
  const [stages, leadRows, vehicleRows, quoteRows] = await Promise.all([
    db.select().from(pipelineStages),
    db.select().from(leads),
    db.select().from(vehicles),
    db.select().from(quotes),
  ]);
  const vehiclesById = new Map(vehicleRows.map((v) => [v.id, v]));
  const quotesById = new Map(quoteRows.map((q) => [q.id, q]));

  return (
    <div>
      <h1 className="text-2xl font-black">Pipeline</h1>
      <p className="text-sm text-white/50">Stages auto-advance from events. Drag is not required when the system already knows.</p>
      <div className="mt-6 flex gap-3 overflow-x-auto pb-4">
        {stages
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((stage) => {
            const cards = leadRows.filter((l) => l.pipelineStageId === stage.id);
            return (
              <div key={stage.id} className="w-64 shrink-0 rounded-xl border border-white/10 bg-[#121212] p-3">
                <h2 className="text-sm font-bold">
                  {stage.name} <span className="text-white/40">{cards.length}</span>
                </h2>
                <div className="mt-3 space-y-2">
                  {cards.map((lead) => {
                    const vehicle = lead.vehicleId ? vehiclesById.get(lead.vehicleId) : null;
                    const quote = lead.quoteId ? quotesById.get(lead.quoteId) : null;
                    return (
                      <div key={lead.id} className="rounded-lg border border-white/10 p-3 text-sm">
                        <Link href={lead.customerId ? `/app/customers/${lead.customerId}` : "#"} className="font-semibold">
                          {lead.firstName} {lead.lastName}
                        </Link>
                        <p className="text-white/60">{vehicle ? vehicleLabel(vehicle) : lead.requestedService}</p>
                        <p className="text-[#F5C400]">{quote ? formatMoney(quote.totalCents) : lead.quoteAmountCents ? formatMoney(lead.quoteAmountCents) : "—"}</p>
                        <p className="text-xs text-white/40">{lead.source} · {lead.lastActivityAt.toLocaleDateString()}</p>
                        <form
                          action={async (fd) => {
                            "use server";
                            await moveLeadStage(lead.id, String(fd.get("stageId")));
                          }}
                          className="mt-2"
                        >
                          <select name="stageId" defaultValue={stage.id} className="h-8 w-full rounded bg-black text-xs">
                            {stages.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <button className="mt-1 text-xs text-[#F5C400]">Move</button>
                        </form>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
