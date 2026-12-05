import Link from "next/link";
import { Activity } from "lucide-react";
import { en } from "@/lib/i18n/en";

export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-10">
      <Link href="/" className="mb-8 flex items-center gap-2 text-lg font-semibold tracking-tight text-text-primary">
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent">
          <Activity className="h-4 w-4" />
        </span>
        {en.brand.name}
      </Link>
      <div className="w-full max-w-md">{children}</div>
      <p className="mt-8 text-center text-xs text-text-secondary">{en.brand.disclaimer}</p>
    </div>
  );
}
