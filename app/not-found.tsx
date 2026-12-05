import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 text-center">
      <h1 className="font-mono text-5xl font-semibold text-accent">404</h1>
      <p className="mt-2 text-sm text-text-secondary">The page you are looking for does not exist.</p>
      <Button asChild className="mt-6"><Link href="/dashboard">Return to Dashboard</Link></Button>
    </main>
  );
}
