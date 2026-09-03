import { getDb } from "@/lib/db";
import { inventoryItems } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export default async function InventoryPage() {
  const rows = await (await getDb()).select().from(inventoryItems);
  async function adjust(formData: FormData) {
    "use server";
    const id = String(formData.get("id"));
    const remaining = Number(formData.get("remainingFeet"));
    await (await getDb()).update(inventoryItems).set({ remainingFeet: remaining, updatedAt: new Date() }).where(eq(inventoryItems.id, id));
  }
  return (
    <div>
      <h1 className="text-2xl font-black">Film inventory</h1>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="text-white/50">
          <tr>
            <th className="py-2">Film</th>
            <th>Remaining</th>
            <th>Reorder at</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id} className="border-t border-white/10">
              <td className="py-2">
                {item.manufacturer} {item.series} {item.shade} {item.widthInches}&quot;
                {item.remainingFeet <= item.reorderPointFeet ? (
                  <span className="ml-2 text-red-300">LOW</span>
                ) : null}
              </td>
              <td>
                <form action={adjust} className="flex gap-2">
                  <input type="hidden" name="id" value={item.id} />
                  <input name="remainingFeet" defaultValue={item.remainingFeet} className="h-8 w-20 rounded bg-black px-2" />
                  <button className="text-[#F5C400]">Save</button>
                </form>
              </td>
              <td>{item.reorderPointFeet} ft</td>
              <td>{item.sku}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
