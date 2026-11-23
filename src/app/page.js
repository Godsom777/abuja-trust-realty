import { Suspense } from "react";
import HomeClient from "@/components/home/HomeClient";
import { DEFAULT_PAGE_SIZE, getCachedPropertiesPage } from "@/lib/properties";

// ISR: cache rendered page for 1 hour; admin edits trigger instant on-demand revalidation
export const revalidate = 3600;

export default async function HomePage() {
  const { items, totalCount, hasMore } = await getCachedPropertiesPage({
    offset: 0,
    limit: DEFAULT_PAGE_SIZE,
  });

  return (
    <Suspense fallback={null}>
      <HomeClient
        initialListings={items}
        initialTotalCount={totalCount}
        initialHasMore={hasMore}
      />
    </Suspense>
  );
}
