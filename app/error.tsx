"use client";

import { Button } from "@/components/ui/button";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-text-secondary">An unexpected error occurred. Try reloading the page.</p>
      <Button className="mt-6" onClick={() => reset()}>Try again</Button>
    </main>
  );
}
