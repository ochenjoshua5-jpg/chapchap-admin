import Image from "next/image";
import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0b1b3a] p-10 text-white lg:flex">
        <Image
          src="/school.jpg"
          alt="Illustration of the ChapChap school network: a white clock tower and blue-roofed buildings among stylised hills"
          fill
          priority
          sizes="(min-width: 1024px) 52vw, 100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#061027]/92 via-[#061027]/35 to-transparent" aria-hidden />
        <div className="relative">
          <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <span className="grid size-9 place-items-center rounded-lg bg-white/15 backdrop-blur" aria-hidden>
              CC
            </span>
            ChapChap
          </Link>
        </div>
        <div className="relative max-w-md space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#ffe08a]">Command Centre</p>
          <p className="text-2xl font-semibold leading-snug text-white">Moderation and operations for every school in the network.</p>
          <p className="text-sm leading-relaxed text-white/75">
            Staff access requires two-factor authentication. Every action is recorded in an append-only audit log, and all enforcement happens inside the database.
          </p>
        </div>
      </div>
      <div className="flex flex-col">
        <div className="flex items-center justify-between px-5 py-4">
          <span className="text-sm font-semibold tracking-tight lg:hidden">ChapChap Command Centre</span>
          <span className="hidden text-sm text-muted-foreground lg:inline">Staff access only</span>
          <ThemeToggle />
        </div>
        <main id="main" className="flex flex-1 items-center justify-center px-5 py-10">
          <div className="w-full max-w-sm">{children}</div>
        </main>
        <footer className="px-5 py-4 text-center text-xs text-muted-foreground">
          If you are a student, use the ChapChap mobile app. Staff accounts are provisioned by a super admin.
        </footer>
      </div>
    </div>
  );
}
