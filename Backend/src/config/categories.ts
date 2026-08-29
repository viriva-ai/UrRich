export const CATEGORY_DEFINITIONS = [
  { name: "AI & Agents", slug: "ai-agents" },
  { name: "Developer Tools", slug: "developer-tools" },
  { name: "SaaS", slug: "saas" },
  { name: "Marketing & Growth", slug: "marketing-growth" },
  { name: "Design & Creative", slug: "design-creative" },
  { name: "Productivity", slug: "productivity" },
  { name: "Commerce", slug: "commerce" },
  { name: "Education", slug: "education" },
  { name: "Finance", slug: "finance" },
  { name: "Other", slug: "other" },
] as const;

export const CATEGORY_NAMES = CATEGORY_DEFINITIONS.map(({ name }) => name);

export type CategoryName = (typeof CATEGORY_DEFINITIONS)[number]["name"];
export type CategorySlug = (typeof CATEGORY_DEFINITIONS)[number]["slug"];

export function isCategoryName(value: string): value is CategoryName {
  return CATEGORY_NAMES.some((category) => category === value);
}

export function getCategoryBySlug(slug: string) {
  return CATEGORY_DEFINITIONS.find((category) => category.slug === slug);
}