"use client";

import { FileText, ScrollText, UserRound } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CvMode } from "@/db/settings";
import type { ProfileDoc } from "@/profile/sections";
import { CvEditor } from "./cv-editor";
import type { CvForm } from "@/profile/cv-form";
import { DetailedResume } from "./detailed-resume";
import { ProfileEditor } from "./profile-editor";

export interface ProfileTabsProps {
  profile: ProfileDoc;
  cv: CvForm;
  /** Your detailed resume, or null while you have none. */
  detailed: CvForm | null;
  mode: CvMode;
  /** What the files hold, when the rest is an imported resume's draft that isn't saved yet. */
  saved?: { profile: ProfileDoc; cv: CvForm; detailed: CvForm | null };
  start?: "profile" | "cv" | "detailed";
}

const TABS = [
  { value: "profile", label: "Profile", icon: UserRound },
  { value: "cv", label: "CV", icon: FileText },
  { value: "detailed", label: "Detailed resume", icon: ScrollText },
] as const;

/** Your profile, your CV and your detailed resume, one at a time. All stay open when you switch, so unsaved changes aren't lost. */
export function ProfileTabs({ profile, cv, detailed, mode, saved, start = "profile" }: ProfileTabsProps) {
  return (
    <Tabs defaultValue={start} className="gap-4">
      <TabsList className="w-fit p-1 group-data-horizontal/tabs:h-auto">
        {TABS.map(({ value, label, icon: Icon }) => (
          <TabsTrigger key={value} value={value} className="h-9 px-3.5">
            <Icon aria-hidden="true" />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="profile" keepMounted className="data-hidden:hidden">
        <ProfileEditor initial={profile} saved={saved?.profile} />
      </TabsContent>
      <TabsContent value="cv" keepMounted className="data-hidden:hidden">
        <CvEditor initial={cv} saved={saved?.cv} />
      </TabsContent>
      <TabsContent value="detailed" keepMounted className="data-hidden:hidden">
        <DetailedResume cv={cv} detailed={detailed} inFile={saved ? saved.detailed : detailed} mode={mode} />
      </TabsContent>
    </Tabs>
  );
}
