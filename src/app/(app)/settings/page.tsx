import { AppWindow, BookUser, CircleArrowUp, DatabaseBackup, Mail, MessageSquareText, Search, SearchX, Sparkles, Timer } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyNote, PageHeader, PageLoading, Panel } from "@/components/bits";
import { slicePage } from "@/lib/pages";
import { askedPage, askedSort } from "@/lib/pages-server";
import { sorted, type SortList } from "@/lib/sort";
import { FilterBar } from "@/components/job-actions";
import { AnswersEditor } from "@/components/settings-forms";
import { SpendingForm } from "@/components/ai-settings";
import { SortButton } from "@/components/sort-head";
import { Pager } from "@/components/pager";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReplayTourButton } from "@/components/tour/replay-button";
import { UrlTabs } from "@/components/url-tabs";
import { getDb } from "@/db/client";
import { findAnswers, listAnswers, type Answer } from "@/db/drafts";
import { AUTO_TASKS, autoOn, getSetting } from "@/db/settings";
import { AiPanels, AutoPanel, BrowserPanel, DataPanels, GmailPanel, PlacesPanel, ProfilePanel, SearchPanels, SendingPanel, UpdatePanel } from "@/components/settings-panels";

const TABS = ["automatic", "ai", "search", "answers", "profile", "gmail", "browser", "data", "updates"] as const;
const ANSWER_SORT: SortList = { list: "answers", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { created: "desc", question: "asc" }, fallback: "created" };
const ANSWER_BY = { created: (a: Answer) => a.id, question: (a: Answer) => a.question };

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <Suspense fallback={<PageLoading title="Settings" />}>
      <Settings searchParams={searchParams} />
    </Suspense>
  );
}

async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const isDesktop = process.env.JOB_HUNT_DESKTOP === "1";
  const tab = TABS.find((t) => t === params.tab && (t !== "updates" || isDesktop)) ?? "automatic";
  const answers = listAnswers(db);
  const answerQ = (Array.isArray(params.q) ? params.q[0] : params.q)?.trim() ?? "";
  const answerSort = await askedSort(params, ANSWER_SORT);
  const answersPage = slicePage(sorted(findAnswers(answers, answerQ), answerSort, ANSWER_BY), await askedPage(params, { list: "answers", pageParam: "page", perParam: "per" }));

  return (
    <>
      <PageHeader title="Settings" description="Changes count from the next request or collect." actions={<ReplayTourButton />} />
      <UrlTabs key={tab} value={tab} className="animate-rise gap-4">
        <TabsList className="flex-wrap p-1 group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="automatic" className="h-9 px-3.5">
            <Timer aria-hidden="true" />
            Automatic <span className="text-muted-foreground tabular-nums">{AUTO_TASKS.filter((t) => autoOn(db, t)).length}</span>
          </TabsTrigger>
          <TabsTrigger value="ai" className="h-9 px-3.5">
            <Sparkles aria-hidden="true" />
            AI
          </TabsTrigger>
          <TabsTrigger value="search" className="h-9 px-3.5">
            <Search aria-hidden="true" />
            Search
          </TabsTrigger>
          <TabsTrigger value="answers" className="h-9 px-3.5">
            <MessageSquareText aria-hidden="true" />
            Answers <span className="text-muted-foreground tabular-nums">{answers.length}</span>
          </TabsTrigger>
          <TabsTrigger value="profile" className="h-9 px-3.5">
            <BookUser aria-hidden="true" />
            Profile
          </TabsTrigger>
          <TabsTrigger value="gmail" className="h-9 px-3.5">
            <Mail aria-hidden="true" />
            Email
          </TabsTrigger>
          <TabsTrigger value="browser" className="h-9 px-3.5">
            <AppWindow aria-hidden="true" />
            Apply browser
          </TabsTrigger>
          <TabsTrigger value="data" className="h-9 px-3.5">
            <DatabaseBackup aria-hidden="true" />
            Your data
          </TabsTrigger>
          {isDesktop && (
            <TabsTrigger value="updates" className="h-9 px-3.5">
              <CircleArrowUp aria-hidden="true" />
              Updates
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="automatic">
          <AutoPanel />
        </TabsContent>

        <TabsContent value="ai" className="grid gap-5">
          <AiPanels />
          <Panel title="Spending" description="The daily cap and the automatic drafts.">
            <SpendingForm initial={{ dailyCapUsd: getSetting(db, "dailyCapUsd"), draftMinScore: getSetting(db, "draftMinScore"), draftsPerDay: getSetting(db, "draftsPerDay") }} />
          </Panel>
        </TabsContent>

        <TabsContent value="search" className="grid gap-5">
          <PlacesPanel />
          <SearchPanels />
        </TabsContent>

        <TabsContent value="answers">
          <Panel title="Saved answers" description="Answers to the questions forms ask again and again. Drafts don't write answers for these questions.">
            <div className="grid gap-4">
              <AnswersEditor
                answers={answersPage.rows}
                controls={
                  <div className="grid gap-2.5">
                    <FilterBar path="/settings" q={answerQ} keep={["tab", "per", "sort", "dir"]} searching="answers" />
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium">
                      <span className="text-muted-foreground">Sort by</span>
                      <SortButton sort={answerSort} column="created">
                        Created
                      </SortButton>
                      <SortButton sort={answerSort} column="question">
                        Question
                      </SortButton>
                    </p>
                    {answerQ && !answersPage.rows.length && (
                      <EmptyNote title="No answer matches this search" icon={SearchX}>
                        Try other words.
                      </EmptyNote>
                    )}
                  </div>
                }
              />
              <Pager info={answersPage.info} />
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="profile">
          <ProfilePanel />
        </TabsContent>

        <TabsContent value="gmail" className="grid gap-5">
          <SendingPanel />
          <GmailPanel />
        </TabsContent>

        <TabsContent value="browser">
          <BrowserPanel />
        </TabsContent>

        <TabsContent value="data" className="grid gap-5">
          <DataPanels />
        </TabsContent>

        {isDesktop && (
          <TabsContent value="updates">
            <UpdatePanel />
          </TabsContent>
        )}
      </UrlTabs>
    </>
  );
}
