"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface WidgetErrorBoundaryState {
  hasError: boolean;
}

export class WidgetErrorBoundary extends React.Component<
  { children: React.ReactNode; label?: string },
  WidgetErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; label?: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): WidgetErrorBoundaryState {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <Card className="p-6 text-center space-y-3 border-warning/40 bg-warning/5">
          <AlertTriangle className="mx-auto h-5 w-5 text-warning" />
          <div className="text-sm font-medium">
            {this.props.label ? `${this.props.label} encountered a rendering error.` : "Widget failed to render."}
          </div>
          <Button size="sm" variant="secondary" onClick={() => this.setState({ hasError: false })}>
            Retry Widget
          </Button>
        </Card>
      );
    }
    return this.props.children;
  }
}
