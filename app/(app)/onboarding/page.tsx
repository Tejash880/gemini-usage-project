"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { completeOnboarding } from "@/app/(app)/onboarding/actions";
import { normalizeTimeZone } from "@/lib/utils/format";
import { en } from "@/lib/i18n/en";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD", "CHF"] as const;
const COMMON_TIMEZONES = [
  "UTC", "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
] as const;

const formSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(80),
  baseCurrency: z.string().min(3).max(5),
  timezone: z.string().min(1),
  startingBalance: z.coerce.number().min(0, "Starting balance must be 0 or greater"),
  customStrategyTag: z.string().trim().max(40).optional(),
});

export default function OnboardingPage() {
  const router = useRouter();
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { displayName: "", baseCurrency: "USD", timezone: "UTC", startingBalance: 10000, customStrategyTag: "" },
  });

  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) setValue("timezone", normalizeTimeZone(tz));
  }, [setValue]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    const res = await completeOnboarding(values);
    if (!res.ok) { toast.error(res.error); return; }
    toast.success("Profile configured. Welcome to EdgeLog.");
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-lg py-6">
      <Card>
        <CardHeader>
          <CardTitle>{en.onboarding.title}</CardTitle>
          <CardDescription>{en.onboarding.subtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="displayName">{en.onboarding.displayNameLabel}</Label>
              <Input id="displayName" placeholder="Alex" {...register("displayName")} />
              {errors.displayName && <p className="text-xs text-loss">{errors.displayName.message}</p>}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="baseCurrency">{en.onboarding.currencyLabel}</Label>
                <select id="baseCurrency" {...register("baseCurrency")} className="block h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm leading-normal text-text-primary">
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="startingBalance">{en.onboarding.startingBalanceLabel}</Label>
                <Input id="startingBalance" type="number" inputMode="decimal" step="0.01" className="font-mono tabular-nums" {...register("startingBalance")} />
                {errors.startingBalance && <p className="text-xs text-loss">{errors.startingBalance.message}</p>}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="timezone">{en.onboarding.timezoneLabel}</Label>
              <Input id="timezone" list="timezone-options" {...register("timezone")} />
              <datalist id="timezone-options">
                {COMMON_TIMEZONES.map((tz) => <option key={tz} value={tz} />)}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="customStrategyTag">{en.onboarding.customTagLabel}</Label>
              <Input id="customStrategyTag" placeholder={en.onboarding.customTagPlaceholder} {...register("customStrategyTag")} />
              <p className="text-xs text-text-secondary">Default strategy, emotion, and mistake tags are already seeded for your account.</p>
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? en.onboarding.saving : en.onboarding.submitButton}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
