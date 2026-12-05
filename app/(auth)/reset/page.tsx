"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { en } from "@/lib/i18n/en";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const requestResetSchema = z.object({ email: z.string().email("Enter a valid email address") });
const updatePasswordSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

function ResetContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isUpdateMode = searchParams.get("mode") === "update";
  const [sent, setSent] = useState(false);

  const requestForm = useForm<z.infer<typeof requestResetSchema>>({ resolver: zodResolver(requestResetSchema) });
  const updateForm = useForm<z.infer<typeof updatePasswordSchema>>({ resolver: zodResolver(updatePasswordSchema) });

  async function onRequestReset(values: z.infer<typeof requestResetSchema>) {
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(values.email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset?mode=update`,
    });
    if (error) { toast.error(error.message); return; }
    setSent(true);
    toast.success(en.auth.resetSentMessage);
  }

  async function onUpdatePassword(values: z.infer<typeof updatePasswordSchema>) {
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: values.password });
    if (error) { toast.error(error.message); return; }
    toast.success("Password updated.");
    router.push("/dashboard");
    router.refresh();
  }

  if (isUpdateMode) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{en.auth.updatePasswordTitle}</CardTitle>
          <CardDescription>{en.auth.updatePasswordSubtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={updateForm.handleSubmit(onUpdatePassword)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password">{en.auth.passwordLabel}</Label>
              <Input id="password" type="password" {...updateForm.register("password")} />
              {updateForm.formState.errors.password && <p className="text-xs text-loss">{updateForm.formState.errors.password.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword">{en.auth.confirmPasswordLabel}</Label>
              <Input id="confirmPassword" type="password" {...updateForm.register("confirmPassword")} />
              {updateForm.formState.errors.confirmPassword && <p className="text-xs text-loss">{updateForm.formState.errors.confirmPassword.message}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={updateForm.formState.isSubmitting}>
              {updateForm.formState.isSubmitting ? "Updating..." : en.auth.updatePasswordButton}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{en.auth.resetTitle}</CardTitle>
        <CardDescription>{en.auth.resetSubtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sent ? (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">{en.auth.resetSentMessage}</p>
            <Button asChild variant="secondary" className="w-full"><Link href="/login">Back to sign in</Link></Button>
          </div>
        ) : (
          <form onSubmit={requestForm.handleSubmit(onRequestReset)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{en.auth.emailLabel}</Label>
              <Input id="email" type="email" placeholder="trader@example.com" {...requestForm.register("email")} />
              {requestForm.formState.errors.email && <p className="text-xs text-loss">{requestForm.formState.errors.email.message}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={requestForm.formState.isSubmitting}>
              {requestForm.formState.isSubmitting ? "Sending..." : en.auth.sendResetButton}
            </Button>
            <p className="text-center text-xs text-text-secondary">
              <Link href="/login" className="font-medium text-accent hover:underline">Back to sign in</Link>
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<Card><CardContent className="p-6 text-sm text-text-secondary">Loading...</CardContent></Card>}>
      <ResetContent />
    </Suspense>
  );
}
