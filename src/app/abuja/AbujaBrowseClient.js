"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import PropertyCard from "@/components/PropertyCard/PropertyCard";
import {
  SUPPORTED_STATES,
  ALL_LOCALITIES,
  getLocalitiesForState
} from "@/lib/locations";
import RequestPropertyCTA from "@/components/property/RequestPropertyCTA/RequestPropertyCTA";
import styles from "./page.module.css";

const PAGE_SIZE = 12;

const TRANSACTION_TYPES = [
  { value: "all", label: "All Types" },
  { value: "sale", label: "For Sale" },
  { value: "rent", label: "For Rent" },
  { value: "off-plan", label: "Off-Plan" },
];

const PROPERTY_TYPES = [
  { value: "all", label: "All Properties" },
  { value: "residential", label: "Residential" },
  { value: "commercial", label: "Commercial" },
  { value: "multi-purpose", label: "Multi-purpose" },
  { value: "land", label: "Land" },
];

export default function AbujaBrowseClient({
  initialListings = [],
  initialTotalCount,
  initialHasMore = false,
}) {
  const [listings, setListings] = useState(initialListings);
  const [totalCount, setTotalCount] = useState(
    typeof initialTotalCount === "number" ? initialTotalCount : initialListings.length
  );
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const [selectedState, setSelectedState] = useState("all");
  const [district, setDistrict] = useState("All Localities");
  const [transactionType, setTransactionType] = useState("all");
  const [propertyType, setPropertyType] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const initialSnapshotRef = useRef({
    items: initialListings,
    totalCount: typeof initialTotalCount === "number" ? initialTotalCount : initialListings.length,
    hasMore: initialHasMore,
  });
  const abortControllerRef = useRef(null);
  const sentinelRef = useRef(null);
  const isFirstRunRef = useRef(true);

  const activeFilterCount = [
    selectedState !== "all",
    district !== "All Localities" && district !== "All Districts",
    transactionType !== "all",
    propertyType !== "all",
  ].filter(Boolean).length;

  const isDefaultView = activeFilterCount === 0 && sortBy === "newest";

  const availableLocalities = useMemo(() => {
    if (selectedState === 'all') {
      return ["All Localities", ...ALL_LOCALITIES];
    }
    return ["All Localities", ...getLocalitiesForState(selectedState)];
  }, [selectedState]);

  const buildQueryParams = useCallback(
    (offset) => {
      const params = new URLSearchParams();
      params.set("offset", String(offset));
      params.set("limit", String(PAGE_SIZE));
      if (selectedState !== "all") params.set("state", selectedState);
      if (district !== "All Localities" && district !== "All Districts") {
        params.set("district", district);
      }
      if (transactionType !== "all") params.set("transactionType", transactionType);
      if (propertyType !== "all") params.set("propertyType", propertyType);
      if (sortBy !== "newest") params.set("sortBy", sortBy);
      return params.toString();
    },
    [selectedState, district, transactionType, propertyType, sortBy]
  );

  // Fetch filtered page 0 from cached /api/properties endpoint when filters change
  useEffect(() => {
    if (isFirstRunRef.current) {
      isFirstRunRef.current = false;
      if (isDefaultView) return;
    }

    if (isDefaultView) {
      setListings(initialSnapshotRef.current.items);
      setTotalCount(initialSnapshotRef.current.totalCount);
      setHasMore(initialSnapshotRef.current.hasMore);
      setIsLoading(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    fetch(`/api/properties?${buildQueryParams(0)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Fetch failed"))))
      .then((data) => {
        setListings(data.items || []);
        setTotalCount(typeof data.totalCount === "number" ? data.totalCount : (data.items || []).length);
        setHasMore(Boolean(data.hasMore));
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Error filtering /abuja listings:", err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [isDefaultView, buildQueryParams]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || isLoading || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(`/api/properties?${buildQueryParams(listings.length)}`);
      if (!res.ok) throw new Error("Failed to load more");
      const data = await res.json();
      const nextItems = data.items || [];
      setListings((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const unique = nextItems.filter((item) => !seen.has(item.id));
        return [...prev, ...unique];
      });
      if (typeof data.totalCount === "number") {
        setTotalCount(data.totalCount);
      }
      setHasMore(Boolean(data.hasMore));
    } catch (err) {
      console.error("Failed to load more /abuja listings:", err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, isLoading, hasMore, buildQueryParams, listings.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || isLoading) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: "300px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoading, loadMore]);

  const resetFilters = () => {
    setSelectedState("all");
    setDistrict("All Localities");
    setTransactionType("all");
    setPropertyType("all");
    setSortBy("newest");
  };

  const filterControlsMarkup = (
    <div className={styles.filters}>
      <div className={styles.filterGroup}>
        <label className={styles.filterLabel}>State</label>
        <select
          value={selectedState}
          onChange={(e) => {
            setSelectedState(e.target.value);
            setDistrict("All Localities");
          }}
          className={styles.filterSelect}
        >
          <option value="all">All States</option>
          {SUPPORTED_STATES.map((st) => (
            <option key={st.id} value={st.name}>{st.name}</option>
          ))}
        </select>
      </div>
      <div className={styles.filterGroup}>
        <label className={styles.filterLabel}>Locality / District</label>
        <select
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
          className={styles.filterSelect}
        >
          {availableLocalities.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>
      <div className={styles.filterGroup}>
        <label className={styles.filterLabel}>Transaction</label>
        <select value={transactionType} onChange={(e) => setTransactionType(e.target.value)}
          className={styles.filterSelect}>
          {TRANSACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div className={styles.filterGroup}>
        <label className={styles.filterLabel}>Property Type</label>
        <select value={propertyType} onChange={(e) => setPropertyType(e.target.value)}
          className={styles.filterSelect}>
          {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div className={styles.filterGroup}>
        <label className={styles.filterLabel}>Sort By</label>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}
          className={styles.filterSelect}>
          <option value="newest">Newest First</option>
          <option value="price-low">Price: Low → High</option>
          <option value="price-high">Price: High → Low</option>
        </select>
      </div>
    </div>
  );

  return (
    <div className={styles.searchPageContainer}>
      {/* Header */}
      <section className={styles.header}>
        <div className="container">
          <h1>Search</h1>
          <p className={styles.headerSub}>Find your dream property</p>
        </div>
      </section>

      {/* Mobile Filter Bar */}
      <div className={styles.mobileFilterBar}>
        <div className={styles.mobileFilterRow}>
          <button
            className={styles.mobileFilterToggle}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <i className="fa-solid fa-sliders"></i>
            Filters
            {activeFilterCount > 0 && (
              <span className={styles.filterBadge}>{activeFilterCount}</span>
            )}
            <i className={`fa-solid fa-chevron-${filtersOpen ? "up" : "down"} ${styles.chevron}`}></i>
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className={styles.mobileSortSelect}
          >
            <option value="newest">Newest</option>
            <option value="price-low">Price ↑</option>
            <option value="price-high">Price ↓</option>
          </select>
        </div>

        {filtersOpen && (
          <div className={styles.mobileFilterPanel}>
            <div className={styles.mobileFilterGrid}>
              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>District</label>
                <select value={district} onChange={(e) => setDistrict(e.target.value)} className={styles.filterSelect}>
                  {availableLocalities.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>Transaction</label>
                <select value={transactionType} onChange={(e) => setTransactionType(e.target.value)} className={styles.filterSelect}>
                  {TRANSACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>Property Type</label>
                <select value={propertyType} onChange={(e) => setPropertyType(e.target.value)} className={styles.filterSelect}>
                  {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
            </div>
            {activeFilterCount > 0 && (
              <button className={styles.clearFiltersBtn} onClick={resetFilters}>
                <i className="fa-solid fa-xmark"></i>
                Clear {activeFilterCount} filter{activeFilterCount > 1 ? "s" : ""}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Desktop Filters */}
      <section className={styles.filtersSection}>
        <div className="container">
          {filterControlsMarkup}
        </div>
      </section>

      {/* Results */}
      <section className={styles.resultsSection}>
        <div className="container">
          <div className={styles.resultsMeta}>
            <span>{totalCount} properties found</span>
          </div>

          {isLoading ? (
            <div className={styles.empty}>
              <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: "24px", marginBottom: "12px" }}></i>
              <p>Loading properties...</p>
            </div>
          ) : listings.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIconWrap}>
                <i className="fa-solid fa-house-circle-xmark"></i>
              </div>
              <h3>No listings match your filters</h3>
              <button className="btn btn-primary" onClick={resetFilters}>
                Reset Filters
              </button>
            </div>
          ) : (
            <>
              <div className={styles.grid}>
                {listings.map((listing) => (
                  <PropertyCard key={listing.id} {...listing} />
                ))}
              </div>

              {hasMore && (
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
                      <>Load More Properties ({Math.max(0, totalCount - listings.length)} remaining)</>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
          {/* At the end of search results: Request A Property */}
          <RequestPropertyCTA
            searchContext={{
              state: selectedState,
              district: district !== "All Localities" ? district : '',
              transactionType: transactionType !== "all" ? transactionType : '',
              propertyType: propertyType !== "all" ? propertyType : ''
            }}
          />
        </div>
      </section>

      {/* Spacer for bottom nav */}
      <div style={{ height: '80px' }}></div>
    </div>
  );
}
