"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { saveSupplier } from "@/lib/services/purchasing";

const schema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 160),
  contactName: zf.optStr(120),
  email: zf.email(),
  phone: zf.optStr(40),
  website: zf.optStr(200),
  paymentTerms: zf.optStr(80),
  leadTimeDays: zf.int(0, 365),
  minOrder: zf.money(),
  notes: zf.optStr(4000),
  isActive: zf.bool(),
});

export async function saveSupplierAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(schema, form, async (i) => {
    const ctx = await staffAction(i.id ? "purchasing.update" : "purchasing.create");
    if (i.website && !/^https?:\/\//i.test(i.website)) i.website = `https://${i.website}`;
    const db = await getDb();
    const row = await saveSupplier(db, ctx, i.id, {
      name: i.name,
      contactName: i.contactName,
      email: i.email,
      phone: i.phone,
      website: i.website,
      paymentTerms: i.paymentTerms,
      leadTimeDays: i.leadTimeDays,
      minOrderCents: Math.max(0, i.minOrder),
      notes: i.notes,
      isActive: i.id ? i.isActive : true,
    });
    revalidatePath("/admin/suppliers");
    revalidatePath(`/admin/suppliers/${row.id}`);
    return { message: i.id ? "Supplier saved." : "Supplier created.", data: { id: row.id } };
  });
}
