"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function AppSegmentError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto my-12 max-w-md p-8 text-center space-y-4">
      <AlertTriangle className="mx-auto h-8 w-8 text-warning" />
      <h2 className="text-lg font-semibold">Unable to load this section</h2>
      <p className="text-xs text-text-secondary">
        A temporary data or rendering error occurred. Your trades and account data remain safe.
      </p>
      <Button onClick={() => reset()}>Try again</Button>
    </Card>
  );
}
