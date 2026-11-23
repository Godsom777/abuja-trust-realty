import PropertyDetailClient from "@/components/property/PropertyDetailClient";
import { formatConvertedPrice } from "@/lib/currency";
import { getCachedPropertyBySlug } from "@/lib/properties";

// ISR: cache rendered property detail for 1 hour; invalidated on admin edits
export const revalidate = 3600;

// Dynamic SEO Metadata Generation (deduplicated with page render via React.cache + unstable_cache)
export async function generateMetadata({ params }) {
  const resolvedParams = await params;
  const { slug } = resolvedParams;

  const { property } = await getCachedPropertyBySlug(slug);

  if (property) {
    const area = property.location_area || property.district || "Abuja";
    const state = property.location_state || "Abuja (FCT)";
    const title = `${property.title} — Verified Property in ${area}, ${state}`;
    const priceStr = property.price_ngn
      ? formatConvertedPrice(property.price_ngn, "ngn", false)
      : "Price on Enquiry";
    const desc = property.description
      ? property.description.substring(0, 150) + "..."
      : `Verified property in ${area}, ${state}. Price: ${priceStr}. Direct owner contact verified.`;
    const coverUrl = property.cover_image_url || property.photo || null;

    return {
      title,
      description: desc,
      openGraph: {
        title,
        description: desc,
        images: coverUrl ? [{ url: coverUrl }] : [],
      },
    };
  }

  return {
    title: "Verified Listing — emanon",
    description: "Verified direct-to-owner property showcase in Nigeria.",
  };
}

export default async function PropertyDetailPage({ params }) {
  const resolvedParams = await params;
  const { slug } = resolvedParams;

  const { property, media } = await getCachedPropertyBySlug(slug);

  return <PropertyDetailClient property={property} media={media} />;
}
