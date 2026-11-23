"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback, useSyncExternalStore, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAppStore } from '@/store/useAppStore';
import {
  SUPPORTED_STATES,
  ALL_LOCALITIES,
  getLocalitiesForState
} from '@/lib/locations';
import PropertyGrid from '../property/PropertyGrid/PropertyGrid';
import WhatsAppFAB from '../property/WhatsAppFAB/WhatsAppFAB';
import RequestPropertyCTA from '../property/RequestPropertyCTA/RequestPropertyCTA';
import styles from './HomeClient.module.css';

const PAGE_SIZE = 12;
const emptySubscribe = () => () => { };

function SearchParamsHandler({ onFilterChange }) {
  const searchParams = useSearchParams();
  const filter = searchParams ? searchParams.get('filter') : null;

  useEffect(() => {
    onFilterChange(filter);
  }, [filter, onFilterChange]);

  return null;
}

// Districts and prime localities to scroll in the marquee strip across all states
const MARQUEE_DISTRICTS = [
  // Abuja
  'Maitama (Abuja)', 'Asokoro (Abuja)', 'Wuse 2 (Abuja)', 'Gwarinpa (Abuja)', 'Jabi (Abuja)', 'Guzape (Abuja)',
  // Lagos
  'Lekki Phase 1 (Lagos)', 'Ikoyi (Lagos)', 'Victoria Island (Lagos)', 'Ikeja GRA (Lagos)', 'Banana Island (Lagos)', 'Magodo (Lagos)', 'Ajah (Lagos)',
  // Imo
  'New Owerri (Imo)', 'Ikenegbu (Imo)', 'World Bank Estate (Imo)', 'Orji (Imo)', 'Works Layout (Imo)', 'Orlu (Imo)',
  // Enugu
  'Independence Layout (Enugu)', 'GRA (Enugu)', 'New Haven (Enugu)', 'Trans-Ekulu (Enugu)', 'Golf Estate (Enugu)', 'Nsukka (Enugu)'
];

// Animated counter hook — counts up when the ref enters the viewport
function useCountUp(target, duration = 1600, startOnVisible = true) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);
  const started = useRef(false);

  useEffect(() => {
    if (!startOnVisible) return;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !started.current) {
          started.current = true;
          const startTime = performance.now();
          const tick = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            // Ease out cubic
            const eased = 1 - Math.pow(1 - progress, 3);
            setCount(Math.round(eased * target));
            if (progress < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [target, duration, startOnVisible]);

  return { count, ref };
}

export default function HomeClient({
  initialListings = [],
  initialTotalCount,
  initialHasMore = false,
}) {
  const router = useRouter();
  const { savedProperties, viewMode, setViewMode } = useAppStore();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedType, setSelectedType] = useState('all');
  const [selectedState, setSelectedState] = useState('all');
  const [selectedDistrict, setSelectedDistrict] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [filter, setFilter] = useState(null);

  const initialTotal =
    typeof initialTotalCount === 'number' ? initialTotalCount : initialListings.length;

  // Track the default SSR feed (extended when user clicks Load More in default view)
  const [defaultFeed, setDefaultFeed] = useState({
    items: initialListings,
    totalCount: initialTotal,
    hasMore: initialHasMore,
  });

  // Track filtered/search/saved feed keyed by its query string (avoids sync setState in effect)
  const [filteredFeed, setFilteredFeed] = useState({
    queryKey: '',
    items: [],
    totalCount: 0,
    hasMore: false,
  });

  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const sentinelRef = useRef(null);

  // Animated counters
  const { count: propCount, ref: propRef } = useCountUp(120);
  const { count: respCount, ref: respRef } = useCountUp(48);
  const { count: verCount, ref: verRef } = useCountUp(100);

  // Safe client-side store rehydration
  useEffect(() => {
    useAppStore.persist.rehydrate();
  }, []);

  // Debounce search text to avoid firing a query on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const currentViewMode = mounted ? viewMode : 'list';

  const filterTypes = [
    { key: 'all', label: 'All Listings' },
    { key: 'sale', label: 'For Sale' },
    { key: 'rent', label: 'For Rent' },
    { key: 'off-plan', label: 'Off-Plan' }
  ];

  const availableLocalities = useMemo(() => {
    if (selectedState === 'all') {
      return ALL_LOCALITIES;
    }
    return getLocalitiesForState(selectedState);
  }, [selectedState]);

  const isDefaultView =
    filter !== 'saved' &&
    selectedType === 'all' &&
    selectedState === 'all' &&
    selectedDistrict === 'all' &&
    debouncedSearch === '' &&
    sortBy === 'newest';

  const buildQueryParams = useCallback(
    (offset) => {
      const params = new URLSearchParams();
      params.set('offset', String(offset));
      params.set('limit', String(PAGE_SIZE));
      if (selectedType !== 'all') params.set('transactionType', selectedType);
      if (selectedState !== 'all') params.set('state', selectedState);
      if (selectedDistrict !== 'all') params.set('district', selectedDistrict);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (sortBy !== 'newest') params.set('sortBy', sortBy);
      if (filter === 'saved' && savedProperties.length > 0) {
        params.set('ids', savedProperties.join(','));
      }
      return params.toString();
    },
    [selectedType, selectedState, selectedDistrict, debouncedSearch, sortBy, filter, savedProperties]
  );

  const isSavedEmpty = filter === 'saved' && mounted && savedProperties.length === 0;
  const activeQueryKey = isDefaultView || isSavedEmpty ? '' : buildQueryParams(0);

  // Fetch page 0 whenever non-default filters, sort, debounced search, or saved IDs change
  useEffect(() => {
    if (!activeQueryKey) return;
    if (filter === 'saved' && !mounted) return;

    const controller = new AbortController();

    fetch(`/api/properties?${activeQueryKey}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Fetch failed'))))
      .then((data) => {
        setFilteredFeed({
          queryKey: activeQueryKey,
          items: data.items || [],
          totalCount:
            typeof data.totalCount === 'number' ? data.totalCount : (data.items || []).length,
          hasMore: Boolean(data.hasMore),
        });
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          console.error('Failed to filter properties:', err);
          setFilteredFeed({
            queryKey: activeQueryKey,
            items: [],
            totalCount: 0,
            hasMore: false,
          });
        }
      });

    return () => controller.abort();
  }, [activeQueryKey, filter, mounted]);

  const isFiltering = Boolean(activeQueryKey) && filteredFeed.queryKey !== activeQueryKey;

  const currentFeed = isDefaultView
    ? defaultFeed
    : isSavedEmpty
      ? { items: [], totalCount: 0, hasMore: false }
      : filteredFeed;

  const listings = currentFeed.items;
  const totalCount = currentFeed.totalCount;
  const hasMore = currentFeed.hasMore;

  // Lazy-load next page on scroll or button click
  const loadMore = useCallback(async () => {
    if (isLoadingMore || isFiltering || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(`/api/properties?${buildQueryParams(listings.length)}`);
      if (!res.ok) throw new Error('Failed to load more');
      const data = await res.json();
      const nextItems = data.items || [];
      const nextTotal = typeof data.totalCount === 'number' ? data.totalCount : totalCount;
      const nextHasMore = Boolean(data.hasMore);

      if (isDefaultView) {
        setDefaultFeed((prev) => {
          const seen = new Set(prev.items.map((item) => item.id));
          return {
            items: [...prev.items, ...nextItems.filter((item) => !seen.has(item.id))],
            totalCount: nextTotal,
            hasMore: nextHasMore,
          };
        });
      } else {
        setFilteredFeed((prev) => {
          const seen = new Set(prev.items.map((item) => item.id));
          return {
            ...prev,
            items: [...prev.items, ...nextItems.filter((item) => !seen.has(item.id))],
            totalCount: nextTotal,
            hasMore: nextHasMore,
          };
        });
      }
    } catch (err) {
      console.error('Failed to load more properties:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, isFiltering, hasMore, buildQueryParams, listings.length, totalCount, isDefaultView]);

  // Automatic IntersectionObserver lazy loading when user scrolls near bottom
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || isFiltering) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isFiltering, loadMore]);

  // Ensure saved view reflects immediate un-saving locally without an extra DB roundtrip
  const visibleListings = useMemo(() => {
    if (filter === 'saved' && mounted) {
      return listings.filter((item) => savedProperties.includes(item.id));
    }
    return listings;
  }, [listings, filter, mounted, savedProperties]);

  return (
    <div className={styles.container}>
      <Suspense fallback={null}>
        <SearchParamsHandler onFilterChange={setFilter} />
      </Suspense>

      {/* ── Editorial Hero Block with staggered entry animations ── */}
      <section className={styles.hero}>
        <div className={styles.tagLineBlock}>
          <span
            className={`${styles.subtitle} animate-fade-up`}
            style={{ '--delay': '60ms' }}
          >
            Curated Real Estate
          </span>
          <h1
            className={`${styles.headline} animate-fade-up`}
            style={{ '--delay': '140ms' }}
          >
            Find your home,<br />from anywhere.
          </h1>
          <p
            className={`${styles.description} animate-fade-up`}
            style={{ '--delay': '220ms' }}
          >
            Vetted individual owners across Abuja, Lagos, Imo, and Enugu. Zero agent friction. Secure WhatsApp handoffs.
            Trusted by buyers locally and across the globe.
          </p>
        </div>

        {/* Scrolling District Marquee Strip */}
        <div
          className={`${styles.marqueeStrip} animate-fade-up`}
          style={{ '--delay': '290ms' }}
          aria-hidden="true"
        >
          <div className={styles.marqueeTrack}>
            {/* Duplicated for seamless looping */}
            {[...MARQUEE_DISTRICTS, ...MARQUEE_DISTRICTS].map((d, i) => (
              <span key={i} className={styles.marqueeItem}>
                <i className="fa-solid fa-location-dot"></i>
                {d}
              </span>
            ))}
          </div>
        </div>

        {/* Instantly Responsive Search Input */}
        <div
          className={`${styles.searchWrap} animate-fade-up`}
          style={{ '--delay': '360ms' }}
        >
          <i className="fa-solid fa-magnifying-glass"></i>
          <input
            type="text"
            placeholder="Search Lagos, Abuja, Owerri, Enugu, duplex, size..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={styles.searchInput}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className={styles.clearBtn}>
              <i className="fa-solid fa-xmark"></i>
            </button>
          )}
        </div>
      </section>

      {/* ── Filter Controls Row ── */}
      <section className={styles.filtersSection}>
        {/* Category Horizontal Chips */}
        <div className={styles.chipsRow}>
          {filterTypes.map((type) => {
            const isActive = selectedType === type.key;
            return (
              <button
                key={type.key}
                onClick={() => setSelectedType(type.key)}
                className={`${styles.chip} ${isActive ? styles.chipActive : ''}`}
              >
                {type.label}
              </button>
            );
          })}
        </div>

        {/* State Select */}
        <div className={styles.selectWrap}>
          <label htmlFor="state-select" className={styles.selectLabel}>State</label>
          <select
            id="state-select"
            value={selectedState}
            onChange={(e) => {
              setSelectedState(e.target.value);
              setSelectedDistrict('all');
            }}
            className={styles.select}
          >
            <option value="all">All States</option>
            {SUPPORTED_STATES.map((st) => (
              <option key={st.id} value={st.name}>{st.name}</option>
            ))}
          </select>
        </div>

        {/* Locality Select */}
        <div className={styles.selectWrap}>
          <label htmlFor="district-select" className={styles.selectLabel}>Locality</label>
          <select
            id="district-select"
            value={selectedDistrict}
            onChange={(e) => setSelectedDistrict(e.target.value)}
            className={styles.select}
          >
            <option value="all">
              {selectedState === "all" ? "All Localities" : `All in ${selectedState}`}
            </option>
            {availableLocalities.map((dist) => (
              <option key={dist} value={dist}>{dist}</option>
            ))}
          </select>
        </div>

        {/* Sort Select */}
        <div className={styles.selectWrap}>
          <label htmlFor="sort-select" className={styles.selectLabel}>Sort By</label>
          <select
            id="sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className={styles.select}
          >
            <option value="newest">Newest Listed</option>
            <option value="price-asc">Price: Low → High</option>
            <option value="price-desc">Price: High → Low</option>
            <option value="rooms-desc">Rooms: Most First</option>
            <option value="size-desc">Size: Largest First</option>
            <option value="location-asc">Location: A → Z</option>
            <option value="type-asc">Type: A → Z</option>
          </select>
        </div>
      </section>

      {/* ── Vetted listings grid ── */}
      <section className={styles.gridSection}>
        <div className={styles.gridHeader}>
          <div className={styles.gridTitleBlock}>
            <h2 className={styles.gridTitle}>
              {filter === 'saved' ? 'Saved Properties' : 'Vetted Properties'}
            </h2>
            <span className={styles.count}>
              {filter === 'saved' ? visibleListings.length : totalCount} found
            </span>
          </div>

          {/* Segmented layout mode toggle */}
          <div className={styles.toggleContainer}>
            <button
              onClick={() => setViewMode('list')}
              className={`${styles.toggleBtn} ${currentViewMode === 'list' ? styles.toggleBtnActive : ''}`}
              aria-label="List View"
              title="List View"
            >
              <i className="fa-solid fa-bars"></i>
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`${styles.toggleBtn} ${currentViewMode === 'grid' ? styles.toggleBtnActive : ''}`}
              aria-label="Grid View"
              title="Grid View"
            >
              <i className="fa-solid fa-table-cells-large"></i>
            </button>
          </div>
        </div>

        {filter === 'saved' && mounted && savedProperties.length === 0 ? (
          <div className={styles.savedEmptyState}>
            <div className={styles.savedEmptyIcon}>
              <i className="fa-regular fa-heart"></i>
            </div>
            <h3 className={styles.savedEmptyTitle}>Your Saved Collection is Empty</h3>
            <p className={styles.savedEmptyText}>
              Keep track of properties you&apos;re interested in. Tap the heart icon on any property card to save it here.
            </p>
            <button
              onClick={() => router.push('/')}
              className={`btn btn-primary ${styles.exploreBtn}`}
            >
              <i className="fa-solid fa-magnifying-glass"></i>
              Explore Listings
            </button>
          </div>
        ) : (
          <>
            <PropertyGrid
              properties={visibleListings}
              loading={isFiltering || (filter === 'saved' && !mounted)}
              viewMode={currentViewMode}
              emptyMessage={
                searchQuery || selectedType !== 'all' || selectedDistrict !== 'all' || selectedState !== 'all'
                  ? "No properties match your current filters. Try resetting search or request a property directly below."
                  : "No properties listed yet. Check back soon!"
              }
            />

            {/* Infinite scroll sentinel & Load More fallback */}
            {hasMore && !isFiltering && (
              <div ref={sentinelRef} className={styles.loadMoreWrap}>
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={isLoadingMore}
                  className={styles.loadMoreBtn}
                >
                  {isLoadingMore ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      Loading more properties...
                    </>
                  ) : (
                    <>
                      Load More Properties ({Math.max(0, totalCount - visibleListings.length)} remaining)
                    </>
                  )}
                </button>
              </div>
            )}

            {/* At the end of search results: Request A Property Button & Form */}
            {!(filter === 'saved' && !mounted) && (
              <RequestPropertyCTA
                searchContext={{
                  state: selectedState,
                  district: selectedDistrict,
                  transactionType: selectedType !== 'all' ? selectedType : '',
                  searchQuery: searchQuery
                }}
              />
            )}
          </>
        )}
      </section>

      {/* ── Elevated Trust Section: Icon Trio + Animated Counters ── */}
      <section className={styles.trustSection}>

        {/* Part 1: Icon Trio Strip */}
        <div className={styles.trustIconStrip}>
          <div className={styles.trustIconCard}>
            <div className={styles.trustIconCircle}>
              <i className="fa-solid fa-shield-halved"></i>
            </div>
            <span className={styles.trustIconLabel}>Title Verified</span>
          </div>
          <div className={styles.trustIconCard}>
            <div className={styles.trustIconCircle}>
              <i className="fa-solid fa-user-slash"></i>
            </div>
            <span className={styles.trustIconLabel}>Zero Agents</span>
          </div>
          <div className={styles.trustIconCard}>
            <div className={styles.trustIconCircle}>
              <i className="fa-brands fa-whatsapp"></i>
            </div>
            <span className={styles.trustIconLabel}>Direct WhatsApp</span>
          </div>
        </div>

        {/* Part 2: Animated Counters */}
        <div className={styles.trustCounterRow}>
          <div className={styles.trustCounter} ref={propRef}>
            <span className={styles.counterNum}>{propCount}+</span>
            <span className={styles.counterLabel}>Properties Vetted</span>
          </div>
          <div className={styles.trustCounterDivider} />
          <div className={styles.trustCounter} ref={respRef}>
            <span className={styles.counterNum}>{respCount}h</span>
            <span className={styles.counterLabel}>Avg. Response</span>
          </div>
          <div className={styles.trustCounterDivider} />
          <div className={styles.trustCounter} ref={verRef}>
            <span className={styles.counterNum}>{verCount}%</span>
            <span className={styles.counterLabel}>Owner Verified</span>
          </div>
        </div>

      </section>

      {/* WhatsApp General Floating CTA */}
      <WhatsAppFAB />
    </div>
  );
}
