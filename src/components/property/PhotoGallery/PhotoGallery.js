"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import {
  getOptimizedImageUrl,
  getVideoPosterUrl,
  isVideoMedia,
  shouldOptimizeWithNextImage,
} from '@/lib/mediaUpload';
import styles from './PhotoGallery.module.css';

/**
 * Premium Photo Gallery Component with hand-built lightbox and egress-safe lazy video playback.
 * Videos are NOT fetched until explicitly clicked, and thumbnails use small lazy-loaded variants.
 * @param {Array} images - Array of image/video URL strings
 */
export default function PhotoGallery({ images = [] }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  // Track which video indices the user explicitly clicked to play (0 video bytes downloaded beforehand)
  const [activatedVideos, setActivatedVideos] = useState({});

  const galleryImages = images.length > 0
    ? images
    : ['https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=1200'];

  const handlePrev = (e) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev === 0 ? galleryImages.length - 1 : prev - 1));
  };

  const handleNext = (e) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev === galleryImages.length - 1 ? 0 : prev + 1));
  };

  const activateVideo = (e, index) => {
    e.stopPropagation();
    setActivatedVideos((prev) => ({ ...prev, [index]: true }));
  };

  const currentItem = galleryImages[currentIndex];
  const currentIsVideo = isVideoMedia(currentItem);
  const currentVideoPoster = currentIsVideo ? getVideoPosterUrl(currentItem, 960) : null;
  const mainImageUrl = !currentIsVideo ? getOptimizedImageUrl(currentItem, { width: 1200 }) : null;
  const useNextOptimizerForMain = mainImageUrl ? shouldOptimizeWithNextImage(mainImageUrl) : false;

  return (
    <div className={styles.gallery}>
      {/* Main Image/Video Viewport */}
      <div
        className={styles.viewport}
        onClick={() => {
          if (!currentIsVideo) {
            setLightboxOpen(true);
          }
        }}
        style={{ cursor: currentIsVideo ? 'default' : 'zoom-in' }}
      >
        {currentIsVideo ? (
          activatedVideos[currentIndex] ? (
            <video
              src={currentItem}
              poster={currentVideoPoster || undefined}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className={styles.mainVideo}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              type="button"
              className={styles.videoFacade}
              onClick={(e) => activateVideo(e, currentIndex)}
              aria-label="Play property video tour"
            >
              {currentVideoPoster ? (
                <Image
                  src={currentVideoPoster}
                  alt="Property video tour preview"
                  fill
                  sizes="(max-width: 768px) 100vw, 800px"
                  unoptimized
                  className={styles.mainImage}
                />
              ) : (
                <div className={styles.videoFacadePlaceholder} />
              )}
              <span className={styles.videoFacadeOverlay}>
                <span className={styles.videoFacadePlayBtn}>
                  <i className="fa-solid fa-play"></i>
                </span>
                <span className={styles.videoFacadeLabel}>Tap to Play Video Tour</span>
              </span>
            </button>
          )
        ) : (
          <Image
            src={mainImageUrl}
            alt={`View ${currentIndex + 1}`}
            fill
            sizes="(max-width: 768px) 100vw, 900px"
            quality={80}
            priority={currentIndex === 0}
            unoptimized={!useNextOptimizerForMain}
            className={styles.mainImage}
          />
        )}
        <div className={styles.overlay} />

        {/* Floating Indicator */}
        <div className={styles.counter}>
          <i className="fa-regular fa-images"></i>
          {currentIndex + 1} / {galleryImages.length}
        </div>

        {/* Navigation Arrows (Only show if multiple items) */}
        {galleryImages.length > 1 && (
          <>
            <button className={`${styles.navBtn} ${styles.prevBtn}`} onClick={handlePrev} aria-label="Previous">
              <i className="fa-solid fa-chevron-left"></i>
            </button>
            <button className={`${styles.navBtn} ${styles.nextBtn}`} onClick={handleNext} aria-label="Next">
              <i className="fa-solid fa-chevron-right"></i>
            </button>
          </>
        )}
      </div>

      {/* Horizontal Thumbnail Stripe — Small, lazy-loaded thumbnails (never <video> tags) */}
      {galleryImages.length > 1 && (
        <div className={styles.thumbnails}>
          {galleryImages.map((img, idx) => {
            const isActive = idx === currentIndex;
            const itemIsVideo = isVideoMedia(img);
            const videoPoster = itemIsVideo ? getVideoPosterUrl(img, 160) : null;
            const thumbUrl = !itemIsVideo
              ? getOptimizedImageUrl(img, { width: 160, height: 120, crop: 'fill' })
              : null;
            const useNextOptThumb = thumbUrl ? shouldOptimizeWithNextImage(thumbUrl) : false;

            return (
              <button
                key={idx}
                type="button"
                className={`${styles.thumbBtn} ${isActive ? styles.thumbActive : ''}`}
                onClick={() => setCurrentIndex(idx)}
              >
                {itemIsVideo ? (
                  <div className={styles.thumbVideoWrapper}>
                    {videoPoster ? (
                      <Image
                        src={videoPoster}
                        alt={`Video thumb ${idx + 1}`}
                        width={140}
                        height={105}
                        loading="lazy"
                        unoptimized
                        className={styles.thumbImage}
                      />
                    ) : (
                      <div className={styles.thumbVideoFallback} />
                    )}
                    <div className={styles.playOverlay}>
                      <i className="fa-solid fa-circle-play"></i>
                    </div>
                  </div>
                ) : (
                  <Image
                    src={thumbUrl}
                    alt={`Thumb ${idx + 1}`}
                    width={140}
                    height={105}
                    quality={60}
                    loading="lazy"
                    unoptimized={!useNextOptThumb}
                    className={styles.thumbImage}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Fullscreen Lightbox Modal */}
      {lightboxOpen && (
        <div className={styles.lightbox} onClick={() => setLightboxOpen(false)}>
          <button className={styles.closeBtn} onClick={() => setLightboxOpen(false)} aria-label="Close Lightbox">
            <i className="fa-solid fa-xmark"></i>
          </button>

          <div className={styles.lightboxViewport} onClick={(e) => e.stopPropagation()}>
            {currentIsVideo ? (
              <video
                src={currentItem}
                poster={currentVideoPoster || undefined}
                controls
                autoPlay
                playsInline
                preload="metadata"
                className={styles.lightboxVideo}
              />
            ) : (
              <Image
                src={getOptimizedImageUrl(currentItem, { width: 1600 })}
                alt={`Fullscreen view ${currentIndex + 1}`}
                width={1600}
                height={1067}
                sizes="90vw"
                quality={85}
                unoptimized={!shouldOptimizeWithNextImage(currentItem)}
                className={styles.lightboxImage}
              />
            )}

            {galleryImages.length > 1 && (
              <>
                <button className={`${styles.lightboxNav} ${styles.lightboxPrev}`} onClick={handlePrev} aria-label="Previous">
                  <i className="fa-solid fa-chevron-left"></i>
                </button>
                <button className={`${styles.lightboxNav} ${styles.lightboxNext}`} onClick={handleNext} aria-label="Next">
                  <i className="fa-solid fa-chevron-right"></i>
                </button>
              </>
            )}

            <div className={styles.lightboxCounter}>
              {currentIndex + 1} / {galleryImages.length}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
