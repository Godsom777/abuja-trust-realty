import AbujaBrowseClient from "./AbujaBrowseClient";
import { DEFAULT_PAGE_SIZE, getCachedPropertiesPage } from "@/lib/properties";

// ISR: cache rendered page for 1 hour; admin edits trigger instant on-demand revalidation
export const revalidate = 3600;

export const metadata = {
  title: "Search Properties — Verified Listings in Abuja, Lagos, Imo & Enugu | emanon",
  description: "Browse verified residential and commercial properties, land, and off-plan investments across Abuja, Lagos, Imo, and Enugu.",
};

export default async function BrowseListingsPage() {
  const { items, totalCount, hasMore } = await getCachedPropertiesPage({
    offset: 0,
    limit: DEFAULT_PAGE_SIZE,
  });

  return (
    <AbujaBrowseClient
      initialListings={items}
      initialTotalCount={totalCount}
      initialHasMore={hasMore}
    />
  );
}
