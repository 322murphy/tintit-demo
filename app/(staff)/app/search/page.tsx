import { globalSearch } from "@/lib/search";
import Link from "next/link";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const hits = q ? await globalSearch(q) : [];
  return (
    <div>
      <h1 className="text-2xl font-black">Search</h1>
      <form className="mt-4">
        <input name="q" defaultValue={q} className="h-10 w-full max-w-lg rounded border border-white/15 bg-black px-3" />
      </form>
      <ul className="mt-6 space-y-2">
        {hits.map((h) => (
          <li key={`${h.type}-${h.id}`}>
            <Link href={h.href} className="text-[#F5C400]">
              {h.title}
            </Link>
            <p className="text-sm text-white/50">
              {h.type} · {h.subtitle}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
