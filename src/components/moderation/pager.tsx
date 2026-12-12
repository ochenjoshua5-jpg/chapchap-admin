"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";

/** Cursor pagination: forward through `next`, back via the browser history. */
export function Pager({ next, count, pageSize }: { next: string | null; count: number; pageSize: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = (cursor: string | null) => {
    const query = new URLSearchParams(params.toString());
    if (cursor) query.set("cursor", cursor);
    else query.delete("cursor");
    startTransition(() => router.push(`${pathname}?${query.toString()}`));
  };

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <p>
        {count} shown{pageSize ? ` · page size ${pageSize}` : ""}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => router.back()} disabled={pending}>
          <ChevronLeft aria-hidden /> Previous
        </Button>
        <Button variant="outline" size="sm" onClick={() => go(next)} disabled={!next || pending}>
          Next <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
