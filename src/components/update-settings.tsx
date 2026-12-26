"use client";

import { useState, useTransition } from "react";
import { saveUpdateCheck } from "@/app/data-actions";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/** Whether the desktop program looks for a new version by itself. */
export function UpdateSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-3">
      <Switch
        id="update-check"
        checked={on}
        disabled={pending}
        onCheckedChange={(next) => {
          setOn(next);
          start(async () => {
            await saveUpdateCheck(next).catch(() => setOn(!next));
          });
        }}
      />
      <Label htmlFor="update-check">Look for a new version once a day</Label>
    </div>
  );
}
