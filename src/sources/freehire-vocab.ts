/**
 * freehire's fixed vocabularies, from its public spec (freehire.me/openapi.yaml, read 2026-12-24): the job
 * categories, the seniority levels and the regions. A value outside them makes freehire match nothing.
 */
export const FREEHIRE_CATEGORIES = [
  "software_engineering", "backend", "frontend", "fullstack", "mobile", "devops", "sre", "network_engineering", "system_administration", "telecommunications_engineering",
  "it_support", "data_engineering", "data_science", "data_analytics", "ml_ai", "ai_engineering", "qa", "security", "hardware", "embedded", "blockchain", "architecture",
  "design", "creative", "engineering_design", "industrial_engineering", "occupational_safety", "product", "project_management", "healthcare", "skilled_trades", "retail",
  "hospitality", "logistics", "education", "personal_services", "administration", "social_services", "science", "manufacturing", "public_safety", "marketing", "sales",
  "support", "business_analysis", "solutions_engineering", "developer_relations", "technical_writing", "recruiting", "hr", "finance", "legal", "operations",
  "customer_success", "learning_development", "instructional_design", "digital_learning", "learning_strategy", "other", "management",
] as const;
export type FreehireCategory = (typeof FREEHIRE_CATEGORIES)[number];

export const SENIORITIES = ["intern", "junior", "middle", "senior", "lead", "staff", "principal", "c_level"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const FREEHIRE_REGIONS = ["global", "north_america", "latam", "eu", "uk", "mena", "africa", "apac", "cis", "none"] as const;

/** The same levels in a word each, for buttons and one-line summaries. */
export const LEVEL_NAMES: Record<Seniority, string> = { intern: "Intern", junior: "Junior", middle: "Mid-level", senior: "Senior", lead: "Lead", staff: "Staff", principal: "Principal", c_level: "Executive" };

export const SENIORITY_LABELS: Record<Seniority, string> = {
  intern: "Internship",
  junior: "Entry level / junior",
  middle: "Mid-level",
  senior: "Senior",
  lead: "Lead",
  staff: "Staff",
  principal: "Principal",
  c_level: "Executive",
};

const SPECIAL: Partial<Record<FreehireCategory, string>> = { ml_ai: "ML / AI", qa: "QA and testing", sre: "SRE", hr: "HR", it_support: "IT support", ai_engineering: "AI engineering", fullstack: "Full-stack" };

/** "data_analytics" → "Data analytics". */
export const categoryLabel = (c: FreehireCategory) => SPECIAL[c] ?? `${c[0].toUpperCase()}${c.slice(1).replace(/_/g, " ")}`;
