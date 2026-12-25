/**
 * Checks your private/profile.md and private/cv.json after you edit them (npm run profile:check):
 * either what is wrong and where, or a short summary and roughly how many tokens each costs.
 */
import { loadCv, loadProfile, ProfileError } from "@/profile/load";

// About 4 characters per token for English text: close enough to compare sizes.
const tokens = (text: string) => Math.round(text.length / 4);

try {
  const profile = loadProfile();
  const cv = loadCv();
  const lines = [...cv.experience, ...cv.projects];
  console.log(`private/profile.md is fine: about ${tokens(profile)} tokens, sent with every fit check and draft.`);
  console.log(`private/cv.json is fine: about ${tokens(JSON.stringify(cv))} tokens, sent with drafts only.`);
  console.log(`  summaries: ${Object.keys(cv.summaries).join(", ")}`);
  console.log(`  skill groups: ${cv.skills.length}`);
  for (const e of lines) console.log(`  ${e.id}: shows ${e.show} of ${e.lines.length} lines`);
} catch (err) {
  if (!(err instanceof ProfileError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
}
