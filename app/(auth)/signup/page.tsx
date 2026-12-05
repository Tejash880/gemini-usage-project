"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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

const signupSchema = z
  .object({
    email: z.string().email("Enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
type SignupValues = z.infer<typeof signupSchema>;

export default function SignupPage() {
  const [emailSent, setEmailSent] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [isElectron, setIsElectron] = useState(false);

  useEffect(() => {
    setIsElectron(/Electron/i.test(navigator.userAgent));
  }, []);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
  });

  async function onSubmit(values: SignupValues) {
    const supabase = createClient();
    const { error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setEmailSent(true);
  }

  async function handleGoogleSignup() {
    setGoogleLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      toast.error(error.message);
      setGoogleLoading(false);
    }
  }

  if (emailSent) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{en.auth.checkEmailTitle}</CardTitle>
          <CardDescription>{en.auth.checkEmailBody}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="secondary" className="w-full">
            <Link href="/login">Back to sign in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{en.auth.signupTitle}</CardTitle>
        <CardDescription>{en.auth.signupSubtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isElectron && (
          <>
            <Button type="button" variant="secondary" className="w-full" onClick={handleGoogleSignup} disabled={googleLoading || isSubmitting}>
              {googleLoading ? "Redirecting..." : en.auth.continueWithGoogle}
            </Button>
            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-border" />
              <span className="mx-3 text-xs text-text-secondary">{en.auth.orContinueWithEmail}</span>
              <div className="flex-grow border-t border-border" />
            </div>
          </>
        )}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="email">{en.auth.emailLabel}</Label>
            <Input id="email" type="email" autoComplete="email" placeholder="trader@example.com" {...register("email")} />
            {errors.email && <p className="text-xs text-loss">{errors.email.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">{en.auth.passwordLabel}</Label>
            <Input id="password" type="password" autoComplete="new-password" {...register("password")} />
            {errors.password && <p className="text-xs text-loss">{errors.password.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">{en.auth.confirmPasswordLabel}</Label>
            <Input id="confirmPassword" type="password" autoComplete="new-password" {...register("confirmPassword")} />
            {errors.confirmPassword && <p className="text-xs text-loss">{errors.confirmPassword.message}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Creating account..." : en.auth.signUpButton}
          </Button>
        </form>
        <p className="text-center text-xs text-text-secondary">
          {en.auth.hasAccount}{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">{en.auth.signInButton}</Link>
        </p>
      </CardContent>
    </Card>
  );
}
