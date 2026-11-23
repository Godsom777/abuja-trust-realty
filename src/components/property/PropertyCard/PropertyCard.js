"use client";

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { formatConvertedPrice } from '@/lib/currency';
import { useAppStore } from '@/store/useAppStore';
import { getStateShortName } from '@/lib/locations';
import {
  getOptimizedImageUrl,
  getVideoPosterUrl,
  isVideoMedia,
  shouldOptimizeWithNextImage,
} from '@/lib/mediaUpload';
import styles from './PropertyCard.module.css';

const emptySubscribe = () => () => { };

const TRANSACTION_LABELS = {
  sale: 'For Sale',
  rent: 'For Rent',
  'off-plan': 'Off-Plan',
};

const STATUS_COLORS = {
  available: styles.statusAvailable,
  reserved: styles.statusReserved,
  sold: styles.statusSold,
};

export default function PropertyCard({ property, viewMode = 'list' }) {
  const { currency, toggleSaveProperty, savedProperties } = useAppStore();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  if (!property) return null;

  const {
    id,
    title,
    slug,
    location_area,
    location_city,
    price_ngn,
    bedrooms,
    size_sqm,
    status = 'available',
    transaction_type = 'sale',
    cover_image_url,
    photo,
    features = []
  } = property;

  const isSaved = mounted && savedProperties.includes(id);

  // Detect video walkthrough listings
  const isVideoCover = isVideoMedia(cover_image_url);
  const hasVideo = Boolean(property.has_video) || isVideoCover || (
    Array.isArray(features) && features.some(f => typeof f === 'string' && f.toLowerCase().includes('video'))
  );

  // Egress Saver: Never stream video files in listing cards. Use poster/photo cover with video badge.
  const fallbackCover = 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=800';
  const rawImage = isVideoCover
    ? (getVideoPosterUrl(cover_image_url, 640) || (photo && !isVideoMedia(photo) ? photo : fallbackCover))
    : (cover_image_url || photo || fallbackCover);
  const displayImage = getOptimizedImageUrl(rawImage, { width: 640 });
  const useNextOptimizer = shouldOptimizeWithNextImage(displayImage);

  const formattedPrice = price_ngn
    ? formatConvertedPrice(price_ngn, currency, true)
    : 'Enquire';

  const typeLabel = TRANSACTION_LABELS[transaction_type] || 'For Sale';

  // Compact size display
  const sizeDisplay = size_sqm && size_sqm > 0
    ? (size_sqm >= 10000
      ? `${(size_sqm / 10000).toFixed(2)}ha`
      : `${size_sqm.toLocaleString()}sqm`)
    : null;

  const handleSaveClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSaveProperty(id);
  };

  const area = location_area || property.district || 'Abuja';
  const stateLabel = property.location_state ? getStateShortName(property.location_state) : getStateShortName(area);

  return (
    <Link
      href={`/property/${slug}`}
      className={`${styles.card} ${viewMode === 'grid' ? styles.cardGrid : ''}`}
    >
      {/* ── Full-bleed Media ── */}
      <div className={styles.mediaWrap}>
        <Image
          src={displayImage}
          alt={title || 'Property listing'}
          fill
          sizes={viewMode === 'grid' ? '(max-width: 768px) 50vw, 320px' : '(max-width: 768px) 100vw, 600px'}
          quality={75}
          loading="lazy"
          unoptimized={!useNextOptimizer}
          className={styles.media}
        />

        {/* Rich gradient overlay */}
        <div className={styles.overlay} />

        {/* Top badges */}
        <div className={styles.topBadges}>
          <span className={`${styles.typeBadge} ${styles[`type_${transaction_type?.replace('-', '_')}`]}`}>
            {typeLabel}
          </span>
          {hasVideo && (
            <span className={styles.videoBadge}>
              <i className="fa-solid fa-play"></i>
              Video Tour
            </span>
          )}
          {status === 'available' && (
            <span className={styles.statusPill}>
              <span className={styles.statusDot} />
              Available
            </span>
          )}
          {status === 'reserved' && (
            <span className={`${styles.statusPill} ${styles.statusPillReserved}`}>
              <span className={styles.statusDot} />
              Reserved
            </span>
          )}
        </div>

        {/* Save button */}
        <button
          onClick={handleSaveClick}
          className={`${styles.saveBtn} ${isSaved ? styles.saved : ''}`}
          aria-label={isSaved ? 'Remove from saved' : 'Save property'}
        >
          <i className={`${isSaved ? 'fa-solid' : 'fa-regular'} fa-heart`}></i>
        </button>

        {/* ── Text overlay at bottom ── */}
        <div className={styles.textOverlay}>
          {/* Price in Clash Display */}
          <div className={styles.price}>{formattedPrice}</div>

          <h3 className={styles.title}>{title}</h3>

          <div className={styles.metaRow}>
            <span className={styles.location}>
              <i className="fa-solid fa-location-dot"></i>
              {area ? `${area}, ${stateLabel}` : stateLabel}
            </span>
            <div className={styles.specs}>
              {bedrooms != null && (
                <span className={styles.spec}>
                  <i className="fa-solid fa-bed"></i>
                  {bedrooms}
                </span>
              )}
              {sizeDisplay && (
                <span className={styles.spec}>
                  <i className="fa-solid fa-ruler-combined"></i>
                  {sizeDisplay}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}
