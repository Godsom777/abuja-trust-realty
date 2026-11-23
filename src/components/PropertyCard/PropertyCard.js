"use client";

import Link from "next/link";
import Image from "next/image";
import { useAppStore } from "@/store/useAppStore";
import { getStateShortName } from "@/lib/locations";
import {
  getOptimizedImageUrl,
  getVideoPosterUrl,
  isVideoMedia,
  shouldOptimizeWithNextImage,
} from "@/lib/mediaUpload";
import styles from "./PropertyCard.module.css";

const formatPrice = (price) => {
  if (!price) return "₦0";
  if (price >= 1_000_000_000) return `₦${(price / 1_000_000_000).toFixed(1)}B`;
  if (price >= 1_000_000) return `₦${(price / 1_000_000).toFixed(0)}M`;
  if (price >= 1_000) return `₦${(price / 1_000).toFixed(0)}K`;
  return `₦${price.toLocaleString()}`;
};

const TRANSACTION_LABELS = {
  sale: "For Sale",
  rent: "For Rent",
  "off-plan": "Off-Plan",
};

export default function PropertyCard({
  id,
  title,
  slug = "#",
  district,
  transactionType = "sale",
  priceNgn,
  bedrooms,
  sizeSqm,
  photo,
  has_video = false,
  verified = true,
}) {
  const { savedProperties, toggleSaveProperty } = useAppStore();
  const isSaved = savedProperties.includes(id);

  const transLabel = TRANSACTION_LABELS[transactionType] || transactionType;
  const stateLabel = getStateShortName(district);
  const detailUrl = slug.startsWith("/") ? slug : `/property/${slug}`;
  const isVideo = isVideoMedia(photo);
  const showVideoBadge = Boolean(has_video) || isVideo;

  const handleSave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (id) toggleSaveProperty(id);
  };

  const fallbackImage = 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=600';
  const rawImage = isVideo
    ? (getVideoPosterUrl(photo, 640) || fallbackImage)
    : (photo || fallbackImage);
  const displayImage = getOptimizedImageUrl(rawImage, { width: 640 });
  const useNextOptimizer = shouldOptimizeWithNextImage(displayImage);

  return (
    <Link href={detailUrl} className={styles.card}>
      {/* Full-bleed Media — Lazy-loaded & CDN-cached via next/image to minimize Supabase Storage egress */}
      <Image
        src={displayImage}
        alt={title || "Property listing"}
        fill
        sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
        quality={75}
        loading="lazy"
        unoptimized={!useNextOptimizer}
        className={styles.media}
      />

      {/* Gradient overlay — darkens from transparent to rich bottom */}
      <div className={styles.overlay} />

      {/* Top badges row */}
      <div className={styles.topRow}>
        <span
          className={`${styles.badge} ${
            transactionType === "sale"
              ? styles.badgeSale
              : transactionType === "rent"
              ? styles.badgeRent
              : styles.badgeOffPlan
          }`}
        >
          {transLabel}
        </span>
        {showVideoBadge && (
          <span className={styles.badgeVideo}>
            <i className="fa-solid fa-play"></i>
            Video Tour
          </span>
        )}
        {verified && (
          <span className={styles.badgeVerified}>
            <i className="fa-solid fa-circle-check"></i>
          </span>
        )}
      </div>

      {/* Save (heart) button */}
      <button
        className={`${styles.saveBtn} ${isSaved ? styles.saveBtnActive : ""}`}
        onClick={handleSave}
        aria-label={isSaved ? "Remove from saved" : "Save property"}
      >
        <i className={`${isSaved ? "fa-solid" : "fa-regular"} fa-heart`}></i>
      </button>

      {/* Text overlay block at the bottom */}
      <div className={styles.textOverlay}>
        {/* Price in Clash Display */}
        <div className={styles.price}>{formatPrice(priceNgn)}</div>

        <h3 className={styles.title}>{title}</h3>

        <div className={styles.metaRow}>
          <span className={styles.location}>
            <i className="fa-solid fa-location-dot"></i>
            {district ? `${district}, ${stateLabel}` : stateLabel}
          </span>

          {/* Specs inline */}
          <div className={styles.specs}>
            {bedrooms != null && (
              <span className={styles.spec}>
                <i className="fa-solid fa-bed"></i>
                {bedrooms}
              </span>
            )}
            {sizeSqm != null && sizeSqm > 0 && (
              <span className={styles.spec}>
                <i className="fa-solid fa-ruler-combined"></i>
                {sizeSqm >= 10000
                  ? `${(sizeSqm / 10000).toFixed(2)}ha`
                  : `${sizeSqm.toLocaleString()}sqm`}
              </span>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
