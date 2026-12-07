export type CategorySlug = "dry-fruits" | "fresh-fruit-cups" | "parfaits" | "drinks";

export interface PlaceholderCategory {
  slug: CategorySlug;
  name: string;
  description: string;
  accentToken: string;
}

export interface PlaceholderCatalogItem {
  id: string;
  slug: string;
  categorySlug: CategorySlug;
  name: string;
  summary: string;
  sellingUnitLabel: string;
  isSeasonal: boolean;
  isPartyEligible: boolean;
  /** Always true in Phase 1; prices, stock, ingredients, and nutrition are entered by Admin. */
  isPlaceholder: true;
  pricePaise: null;
  nutritionStatus: "NOT_SUPPLIED";
}

export const CONFIRMED_CATEGORIES: readonly PlaceholderCategory[] = [
  {
    slug: "dry-fruits",
    name: "Dry Fruits",
    description: "Weight/pack-based dry fruit selections (catalog details configured in Admin).",
    accentToken: "var(--fruit-mango)",
  },
  {
    slug: "fresh-fruit-cups",
    name: "Fresh Fruit Cups",
    description: "Freshly cut fruit cups and seasonal fruit bowls (catalog details configured in Admin).",
    accentToken: "var(--fruit-kiwi)",
  },
  {
    slug: "parfaits",
    name: "Parfaits",
    description: "Layered fruit parfaits as a dedicated category alongside dry fruits and cups.",
    accentToken: "var(--fruit-berry)",
  },
  {
    slug: "drinks",
    name: "Drinks",
    description: "Fresh fruit beverages and blends (catalog details configured in Admin).",
    accentToken: "var(--brand-green-700)",
  },
];

export const PHASE1_PLACEHOLDER_ITEMS: readonly PlaceholderCatalogItem[] = [
  {
    id: "placeholder-dry-fruits-1",
    slug: "placeholder-dry-fruits-pack",
    categorySlug: "dry-fruits",
    name: "Sample Dry Fruits Pack (Placeholder)",
    summary: "Placeholder slot for real dry-fruit SKUs, pack weights, and pricing.",
    sellingUnitLabel: "Pack unit TBD",
    isSeasonal: false,
    isPartyEligible: true,
    isPlaceholder: true,
    pricePaise: null,
    nutritionStatus: "NOT_SUPPLIED",
  },
  {
    id: "placeholder-fruit-cup-1",
    slug: "placeholder-fresh-fruit-cup",
    categorySlug: "fresh-fruit-cups",
    name: "Sample Fresh Fruit Cup (Placeholder)",
    summary: "Placeholder slot for fresh cut-fruit cups, sizes, and seasonal mixes.",
    sellingUnitLabel: "Cup size TBD",
    isSeasonal: true,
    isPartyEligible: true,
    isPlaceholder: true,
    pricePaise: null,
    nutritionStatus: "NOT_SUPPLIED",
  },
  {
    id: "placeholder-parfait-1",
    slug: "placeholder-fruit-parfait",
    categorySlug: "parfaits",
    name: "Sample Fruit Parfait (Placeholder)",
    summary: "Placeholder slot for fruit parfait varieties and customization options.",
    sellingUnitLabel: "Serving size TBD",
    isSeasonal: false,
    isPartyEligible: false,
    isPlaceholder: true,
    pricePaise: null,
    nutritionStatus: "NOT_SUPPLIED",
  },
  {
    id: "placeholder-drink-1",
    slug: "placeholder-fruit-drink",
    categorySlug: "drinks",
    name: "Sample Fruit Drink (Placeholder)",
    summary: "Placeholder slot for fresh juices or fruit drinks configured by Admin.",
    sellingUnitLabel: "Bottle/cup size TBD",
    isSeasonal: true,
    isPartyEligible: false,
    isPlaceholder: true,
    pricePaise: null,
    nutritionStatus: "NOT_SUPPLIED",
  },
];
