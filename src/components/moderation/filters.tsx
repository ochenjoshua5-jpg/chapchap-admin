"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

/**
 * URL-driven filters. State lives in the query string so results are shareable,
 * back/forward works, and the server (not the browser) does the filtering and
 * pagination — the database never returns an unbounded list.
 */
export function FilterBar({
  searchLabel = "Search",
  searchPlaceholder,
  selects,
  schools,
  showSchool,
}: {
  searchLabel?: string;
  searchPlaceholder?: string;
  selects?: Array<{ name: string; label: string; options: Array<{ value: string; label: string }> }>;
  schools?: Array<{ id: string; name: string }>;
  showSchool?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const submit = (formData: FormData) => {
    const next = new URLSearchParams();
    for (const [key, value] of formData.entries()) {
      if (typeof value === "string" && value.trim() && value !== "all") next.set(key, value.trim());
    }
    // Any filter change restarts pagination.
    next.delete("cursor");
    startTransition(() => router.push(`${pathname}?${next.toString()}`));
  };

  return (
    <form
      action={(formData) => submit(formData)}
      className="grid gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]"
      role="search"
    >
      <label className="sr-only" htmlFor="q">
        {searchLabel}
      </label>
      <Input id="q" name="q" placeholder={searchPlaceholder ?? searchLabel} defaultValue={params.get("q") ?? ""} />
      {selects?.map((select) => (
        <label key={select.name} className="sr-only" htmlFor={select.name}>
          {select.label}
        </label>
      ))}
      {selects?.map((select) => (
        <Select key={select.name} id={select.name} name={select.name} defaultValue={params.get(select.name) ?? "all"} aria-label={select.label}>
          <option value="all">{select.label}: any</option>
          {select.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      ))}
      {showSchool && schools && schools.length > 0 && (
        <Select name="school" defaultValue={params.get("school") ?? "all"} aria-label="School">
          <option value="all">School: any</option>
          {schools.map((school) => (
            <option key={school.id} value={school.id}>
              {school.name}
            </option>
          ))}
        </Select>
      )}
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Filtering…" : "Apply"}
      </Button>
    </form>
  );
}
