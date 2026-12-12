"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { editProfileAction } from "@/lib/actions/moderation";

export function EditProfileForm({ target, displayName, description }: { target: string; displayName: string; description: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await editProfileAction(data);
          setMessage(result.ok ? { ok: true, text: "Profile updated and audited." } : { ok: false, text: result.fields ? Object.values(result.fields).flat().join(" ") : result.error });
        });
      }}
    >
      <input type="hidden" name="target" value={target} />
      <div className="space-y-1">
        <Label htmlFor="display_name">Display name</Label>
        <Input id="display_name" name="display_name" defaultValue={displayName} maxLength={80} required />
      </div>
      <div className="space-y-1">
        <Label htmlFor="description">Description</Label>
        <Textarea id="description" name="description" defaultValue={description} maxLength={500} required={false} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="reason">Reason</Label>
        <Input id="reason" name="reason" minLength={4} maxLength={500} placeholder="e.g. fixing an offensive display name" required />
      </div>
      {message && (
        <p role="status" className={message.ok ? "text-sm text-[color:var(--success)]" : "text-sm text-[color:var(--destructive)]"}>
          {message.text}
        </p>
      )}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}
