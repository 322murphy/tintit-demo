import { checkInVehicle } from "@/lib/actions/jobs";
import { redirect } from "next/navigation";

export default async function CheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  async function save(formData: FormData) {
    "use server";
    await checkInVehicle({
      jobId: id,
      mileage: formData.get("mileage") ? Number(formData.get("mileage")) : undefined,
      fuel: String(formData.get("fuel") || ""),
      condition: String(formData.get("condition") || ""),
      notes: String(formData.get("notes") || ""),
      damage: formData.get("damage") ? { notes: String(formData.get("damage")) } : undefined,
      acknowledged: formData.get("ack") === "on",
    });
    redirect(`/app/jobs/${id}`);
  }
  return (
    <form action={save} className="mx-auto max-w-md space-y-3">
      <h1 className="text-2xl font-black">Vehicle check-in</h1>
      <input name="mileage" placeholder="Mileage" className="h-10 w-full rounded border border-white/15 bg-black px-3" />
      <input name="fuel" placeholder="Fuel" className="h-10 w-full rounded border border-white/15 bg-black px-3" />
      <input name="condition" placeholder="Condition" className="h-10 w-full rounded border border-white/15 bg-black px-3" />
      <textarea name="damage" placeholder="Existing damage" className="min-h-20 w-full rounded border border-white/15 bg-black px-3 py-2" />
      <textarea name="notes" placeholder="Customer notes" className="min-h-20 w-full rounded border border-white/15 bg-black px-3 py-2" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="ack" /> Customer acknowledged
      </label>
      <button className="w-full rounded-md bg-[#F5C400] py-2 font-bold text-black">Complete check-in</button>
    </form>
  );
}
