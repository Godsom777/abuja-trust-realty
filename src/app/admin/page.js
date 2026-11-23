"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { formatConvertedPrice } from '@/lib/currency';
import { uploadMediaFile, isVideoMedia, getOptimizedImageUrl, getVideoPosterUrl, shouldOptimizeWithNextImage } from '@/lib/mediaUpload';
import Badge from '@/components/ui/Badge/Badge';
import slugify from 'slugify';
import styles from './page.module.css';
import {
  SUPPORTED_STATES,
  DEFAULT_STATE,
  getStateForLocality,
  getLocalitiesForState,
  getStateShortName,
  ALL_LOCALITIES
} from '@/lib/locations';

const DEFAULT_DISTRICTS = ALL_LOCALITIES;

// Presets of stunning architectural houses to seed testing easily!
const COVER_IMAGE_PRESETS = [
  { label: "Modern Abuja Mansion", url: "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=1200" },
  { label: "Minimalist Villa", url: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&q=80&w=1200" },
  { label: "Glass Front Duplex", url: "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&q=80&w=1200" },
  { label: "Premium Apartment", url: "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&q=80&w=1200" }
];

const ADMIN_LISTINGS_PAGE_SIZE = 30;
const ADMIN_ENQUIRIES_PAGE_SIZE = 50;
const ADMIN_LISTING_COLUMNS =
  'id, title, slug, district, state, price_ngn, bedrooms, size_sqm, transaction_type, property_type, status, photo, structure_type, title_document, created_at';

// Trigger on-demand ISR cache revalidation after admin mutations
function triggerRevalidate(slug) {
  fetch('/api/revalidate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(slug ? { slug } : {}),
  }).catch((err) => {
    console.warn('Background cache revalidation skipped:', err);
  });
}

export default function AdminPortal() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [activeTab, setActiveTab] = useState('listings'); // 'listings' | 'create' | 'enquiries'

  // Listings data (paginated & column-trimmed to minimize egress)
  const [listings, setListings] = useState([]);
  const [listingsTotal, setListingsTotal] = useState(0);
  const [listingsHasMore, setListingsHasMore] = useState(false);
  const [loadingListings, setLoadingListings] = useState(false);
  const [loadingMoreListings, setLoadingMoreListings] = useState(false);
  const [listingsLoaded, setListingsLoaded] = useState(false);
  const [listingsError, setListingsError] = useState('');
  const [deleteId, setDeleteId] = useState(null);

  // Enquiries data (lazy-loaded only when tab is opened, with head-only count for stats)
  const [enquiries, setEnquiries] = useState([]);
  const [enquiriesTotal, setEnquiriesTotal] = useState(0);
  const [enquiriesHasMore, setEnquiriesHasMore] = useState(false);
  const [loadingEnquiries, setLoadingEnquiries] = useState(false);
  const [loadingMoreEnquiries, setLoadingMoreEnquiries] = useState(false);
  const [enquiriesLoaded, setEnquiriesLoaded] = useState(false);

  // Upload States
  const [coverLoading, setCoverLoading] = useState(false);
  const [galleryUrls, setGalleryUrls] = useState([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);

  // Form State for creating a property
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    location_state: 'Abuja (FCT)',
    location_area: 'Maitama',
    location_city: 'Abuja',
    price_ngn: '',
    bedrooms: '',
    size_sqm: '',
    size_hectares: '',
    transaction_type: 'sale',
    property_type: 'residential',
    status: 'available',
    cover_image_url: COVER_IMAGE_PRESETS[0].url,
    features: '',
    structure_type: '',
    custom_structure_type: '',
    title_document: ''
  });
  const [formSubmitLoading, setFormSubmitLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formSuccessMessage, setFormSuccessMessage] = useState('');
  const [formErrorMessage, setFormErrorMessage] = useState('');

  // Handle Cover Image Upload from Device (Cloudinary Direct with auto-optimization & Supabase fallback)
  const handleCoverUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setCoverLoading(true);
    setUploadProgress({ percent: 0, text: 'Uploading cover image...' });

    try {
      const result = await uploadMediaFile(file, {
        folder: 'emanon/covers',
        onProgress: ({ percent }) => {
          setUploadProgress({ percent, text: `Uploading cover image: ${percent}%` });
        }
      });

      setFormData(prev => ({
        ...prev,
        cover_image_url: result.url
      }));
    } catch (err) {
      console.error("Cover upload error:", err);
      alert("Failed to upload cover image: " + err.message);
    } finally {
      setCoverLoading(false);
      setUploadProgress(null);
    }
  };

  // Handle Additional Media Uploads (Images & Videos) from Device
  const handleGalleryUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    setGalleryLoading(true);
    const uploadedUrls = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgress({
          percent: 0,
          text: `Uploading file ${i + 1} of ${files.length}...`
        });

        const result = await uploadMediaFile(file, {
          folder: 'emanon/gallery',
          onProgress: ({ percent }) => {
            setUploadProgress({
              percent,
              text: `Uploading file ${i + 1} of ${files.length}: ${percent}%`
            });
          }
        });

        uploadedUrls.push(result.url);
      }

      setGalleryUrls(prev => [...prev, ...uploadedUrls]);
    } catch (err) {
      console.error("Gallery upload error:", err);
      alert("Failed to upload media files: " + err.message);
    } finally {
      setGalleryLoading(false);
      setUploadProgress(null);
    }
  };

  // Auto passcode validation
  const handleLogin = (e) => {
    e.preventDefault();
    const inputPass = (passcode || '').trim();
    console.log("Passcode attempt in emanon Admin:", inputPass);

    if (inputPass === '7890' || inputPass === 'admin7890') {
      setIsAuthenticated(true);
      setAuthError('');
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('emanon_admin_session', 'active');
        } catch (err) {
          console.warn("Local storage write blocked by browser settings/sandbox:", err);
        }
      }
    } else {
      setAuthError(`Incorrect administrative passcode.`);
      setPasscode('');
    }
  };

  // Restore session asynchronously to avoid synchronous setState in effect
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active || typeof window === 'undefined') return;
      try {
        const session = localStorage.getItem('emanon_admin_session') || localStorage.getItem('abujatrust_admin_session');
        if (session === 'active') {
          setIsAuthenticated(true);
        }
      } catch (err) {
        console.warn("Local storage read blocked by browser settings/sandbox:", err);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSignOut = () => {
    setIsAuthenticated(false);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('emanon_admin_session');
        localStorage.removeItem('abujatrust_admin_session');
      } catch (err) {
        console.warn("Local storage clear blocked by browser settings/sandbox:", err);
      }
    }
  };

  const listingsLengthRef = useRef(0);
  const enquiriesLengthRef = useRef(0);

  const mapAdminListingRow = useCallback((item) => {
    const area = item.district || item.location_area || 'Abuja';
    const inferredState = getStateForLocality(area);
    const state =
      item.state && item.state !== 'Abuja' && item.state !== 'Abuja (FCT)'
        ? item.state
        : inferredState;
    return {
      ...item,
      cover_image_url: item.photo || item.cover_image_url || null,
      location_area: area,
      location_state: state,
      location_city: item.location_city || getStateShortName(state),
    };
  }, []);

  // Fetch Listings (paginated & column-trimmed — skips heavy description/gallery_urls)
  const fetchListings = useCallback(async (append = false) => {
    const offset = append ? listingsLengthRef.current : 0;
    if (append) {
      setLoadingMoreListings(true);
    } else {
      setLoadingListings(true);
      setListingsError('');
    }
    try {
      const { data, count, error } = await supabase
        .from('properties')
        .select(ADMIN_LISTING_COLUMNS, { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + ADMIN_LISTINGS_PAGE_SIZE - 1);

      if (error) {
        console.error("fetchListings error:", error);
        setListingsError(error.message || 'Failed to fetch properties from database.');
      } else if (data) {
        const mapped = data.map(mapAdminListingRow);
        const total = typeof count === 'number' ? count : offset + mapped.length;
        setListings((prev) => {
          const next = !append
            ? mapped
            : [...prev, ...mapped.filter((row) => !prev.some((existing) => existing.id === row.id))];
          listingsLengthRef.current = next.length;
          return next;
        });
        setListingsTotal(total);
        setListingsHasMore(offset + mapped.length < total);
        setListingsLoaded(true);
      }
    } catch (err) {
      console.error(err);
      setListingsError(err.message || 'An unexpected error occurred while fetching properties.');
    }
    setLoadingListings(false);
    setLoadingMoreListings(false);
  }, [mapAdminListingRow]);

  // Lightweight HEAD-only count for enquiry stat card (transfers 0 rows)
  const fetchEnquiriesCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('enquiry_log')
        .select('id', { count: 'exact', head: true });
      if (!error && typeof count === 'number') {
        setEnquiriesTotal(count);
      }
    } catch (err) {
      console.warn('Could not fetch enquiry count:', err);
    }
  }, []);

  // Fetch Enquiries lazily (paginated, lean columns only)
  const fetchEnquiries = useCallback(async (append = false) => {
    const offset = append ? enquiriesLengthRef.current : 0;
    if (append) {
      setLoadingMoreEnquiries(true);
    } else {
      setLoadingEnquiries(true);
    }
    try {
      const { data, count, error } = await supabase
        .from('enquiry_log')
        .select('id, property_title, property_location, currency_shown, clicked_at', { count: 'exact' })
        .order('clicked_at', { ascending: false })
        .range(offset, offset + ADMIN_ENQUIRIES_PAGE_SIZE - 1);

      if (data && !error) {
        const total = typeof count === 'number' ? count : offset + data.length;
        setEnquiries((prev) => {
          const next = !append
            ? data
            : [...prev, ...data.filter((row) => !prev.some((existing) => existing.id === row.id))];
          enquiriesLengthRef.current = next.length;
          return next;
        });
        setEnquiriesTotal(total);
        setEnquiriesHasMore(offset + data.length < total);
        setEnquiriesLoaded(true);
      }
    } catch (err) {
      console.error(err);
    }
    setLoadingEnquiries(false);
    setLoadingMoreEnquiries(false);
  }, []);

  // Load initial listings page + head-only enquiry count once on authentication
  useEffect(() => {
    if (!isAuthenticated || listingsLoaded) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      fetchListings(false);
      fetchEnquiriesCount();
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, listingsLoaded, fetchListings, fetchEnquiriesCount]);

  // Lazily fetch enquiry rows ONLY the first time the admin opens the Enquiries tab
  useEffect(() => {
    if (!isAuthenticated || activeTab !== 'enquiries' || enquiriesLoaded) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      fetchEnquiries(false);
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, activeTab, enquiriesLoaded, fetchEnquiries]);

  // Form input changes
  const handleInputChange = (e) => {
    const { name, value } = e.target;

    if (name === 'location_state') {
      const locs = getLocalitiesForState(value);
      setFormData(prev => ({
        ...prev,
        location_state: value,
        location_area: locs[0] || '',
        location_city: getStateShortName(value)
      }));
    } else if (name === 'location_area') {
      const detectedState = getStateForLocality(value);
      setFormData(prev => ({
        ...prev,
        location_area: value,
        location_state: detectedState,
        location_city: getStateShortName(detectedState)
      }));
    } else if (name === 'size_sqm') {
      const parsed = parseFloat(value);
      const hectaresVal = !isNaN(parsed) && parsed > 0 ? (parsed / 10000).toString() : '';
      setFormData(prev => ({
        ...prev,
        size_sqm: value,
        size_hectares: hectaresVal
      }));
    } else if (name === 'size_hectares') {
      const parsed = parseFloat(value);
      const sqmVal = !isNaN(parsed) && parsed > 0 ? Math.round(parsed * 10000).toString() : '';
      setFormData(prev => ({
        ...prev,
        size_hectares: value,
        size_sqm: sqmVal
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  // Status toggle from the listing grid/row
  const toggleStatus = async (id, currentStatus, slug) => {
    const statusMap = {
      'available': 'reserved',
      'reserved': 'sold',
      'sold': 'available',
      'pending': 'available'
    };
    const nextStatus = statusMap[currentStatus] || 'available';

    try {
      const { error } = await supabase
        .from('properties')
        .update({ status: nextStatus })
        .eq('id', id);

      if (!error) {
        setListings(prev => prev.map(item => item.id === id ? { ...item, status: nextStatus } : item));
        triggerRevalidate(slug);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Delete action
  const deleteListing = async (id, slug) => {
    try {
      const { error } = await supabase
        .from('properties')
        .delete()
        .eq('id', id);

      if (!error) {
        setListings(prev => prev.filter(item => item.id !== id));
        setListingsTotal(prev => Math.max(0, prev - 1));
        setDeleteId(null);
        triggerRevalidate(slug);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Handle Edit Trigger — lazily fetches heavy detail columns only for the edited row
  const handleEditClick = async (item) => {
    setEditingId(item.id);
    setActiveTab('create'); // Switch to the form tab

    // Check if the structure_type is one of the dropdown values
    const standardTypes = [
      "Detached Duplex", "Semi-Detached Duplex", "Terrace Duplex",
      "Detached Bungalow", "Semi-Detached Bungalow", "Detached House",
      "Semi-Detached House", "Terrace House", "Bungalow", "Duplex",
      "Terrace", "Penthouse", "Apartment", "Mansion"
    ];

    const isStandard = !item.structure_type || standardTypes.includes(item.structure_type);

    const area = item.district || item.location_area || 'Maitama';
    const state = item.location_state || getStateForLocality(area);
    const city = item.location_city || getStateShortName(state);

    // Populate known fields immediately for instant UI responsiveness
    setFormData({
      title: item.title || '',
      description: item.description || '',
      location_state: state,
      location_area: area,
      location_city: city,
      price_ngn: item.price_ngn || '',
      bedrooms: item.bedrooms || '',
      size_sqm: item.size_sqm || '',
      size_hectares: item.size_sqm ? (item.size_sqm / 10000).toString() : '',
      transaction_type: item.transaction_type || 'sale',
      property_type: item.property_type || 'residential',
      status: item.status || 'available',
      cover_image_url: item.photo || item.cover_image_url || COVER_IMAGE_PRESETS[0].url,
      features: Array.isArray(item.features) ? item.features.join(', ') : '',
      structure_type: item.structure_type ? (isStandard ? item.structure_type : 'Other') : '',
      custom_structure_type: item.structure_type ? (isStandard ? '' : item.structure_type) : '',
      title_document: item.title_document || ''
    });

    // Lazily load description, features, and gallery media only for this single listing
    setGalleryLoading(true);
    try {
      const { data: detailRow, error: detailErr } = await supabase
        .from('properties')
        .select('description, features, gallery_urls, video_url')
        .eq('id', item.id)
        .maybeSingle();

      if (detailRow && !detailErr) {
        setFormData(prev => ({
          ...prev,
          description: detailRow.description || '',
          features: Array.isArray(detailRow.features) ? detailRow.features.join(', ') : ''
        }));

        if (Array.isArray(detailRow.gallery_urls) && detailRow.gallery_urls.length > 0) {
          const urls = [...detailRow.gallery_urls];
          if (detailRow.video_url && !urls.includes(detailRow.video_url)) {
            urls.push(detailRow.video_url);
          }
          setGalleryUrls(urls);
          return;
        }
      }

      // Fallback for legacy rows still in property_media table
      const { data: legacyMedia, error: legacyErr } = await supabase
        .from('property_media')
        .select('url')
        .eq('property_id', item.id)
        .order('display_order', { ascending: true });

      if (legacyMedia && !legacyErr && legacyMedia.length > 0) {
        setGalleryUrls(legacyMedia.map(m => m.url));
      } else {
        setGalleryUrls([]);
      }
    } catch (err) {
      console.error("Failed to load details for edit:", err);
      setGalleryUrls([]);
    } finally {
      setGalleryLoading(false);
    }
  };

  // Reset form and cancel edit
  const resetForm = () => {
    setEditingId(null);
    setFormData({
      title: '',
      description: '',
      location_state: 'Abuja (FCT)',
      location_area: 'Maitama',
      location_city: 'Abuja',
      price_ngn: '',
      bedrooms: '',
      size_sqm: '',
      size_hectares: '',
      transaction_type: 'sale',
      property_type: 'residential',
      status: 'available',
      cover_image_url: COVER_IMAGE_PRESETS[0].url,
      features: '',
      structure_type: '',
      custom_structure_type: '',
      title_document: ''
    });
    setGalleryUrls([]);
    setFormSuccessMessage('');
    setFormErrorMessage('');
  };

  // Combined Form Submission (Create & Edit)
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormSubmitLoading(true);
    setFormSuccessMessage('');
    setFormErrorMessage('');

    const price = parseFloat(formData.price_ngn);
    if (isNaN(price) || price <= 0) {
      setFormErrorMessage("Please enter a valid price in Naira.");
      setFormSubmitLoading(false);
      return;
    }

    // Format features array
    const featuresArray = formData.features
      ? formData.features.split(',').map(f => f.trim()).filter(Boolean)
      : [];

    // Fallback cover photo to first gallery media if cover is still the default preset
    let finalCoverUrl = formData.cover_image_url.trim();
    if (finalCoverUrl === COVER_IMAGE_PRESETS[0].url && galleryUrls.length > 0) {
      finalCoverUrl = galleryUrls[0];
    }

    const cleanTitle = formData.title.trim();

    let structureTypeVal = formData.structure_type;
    if (structureTypeVal === 'Other' && formData.custom_structure_type) {
      structureTypeVal = formData.custom_structure_type.trim();
    }

    // Separate primary video from image gallery if present
    const detectedVideoUrl = galleryUrls.find(url => isVideoMedia(url)) || null;

    const dbPayload = {
      title: cleanTitle,
      description: formData.description.trim(),
      district: formData.location_area,
      price_ngn: price,
      bedrooms: formData.bedrooms ? parseInt(formData.bedrooms) : null,
      bathrooms: null,
      size_sqm: formData.size_sqm ? parseFloat(formData.size_sqm) : null,
      transaction_type: formData.transaction_type,
      property_type: formData.property_type,
      status: formData.status,
      photo: finalCoverUrl,
      features: featuresArray,
      structure_type: structureTypeVal || null,
      title_document: formData.title_document || null,
      gallery_urls: galleryUrls,
      video_url: detectedVideoUrl
    };

    try {
      if (editingId) {
        // UPDATE existing listing in properties table (single source of truth)
        const { data: updatedRow, error } = await supabase
          .from('properties')
          .update(dbPayload)
          .eq('id', editingId)
          .select('slug')
          .maybeSingle();

        if (error) throw error;

        triggerRevalidate(updatedRow?.slug);
        setFormSuccessMessage(`Property Listing successfully updated!`);
        resetForm();
        fetchListings(false); // Refresh registry
      } else {
        // CREATE new listing
        // 1. Generate SEO Slug
        const bedPart = formData.bedrooms ? `${formData.bedrooms}-bedroom-` : '';
        const typePart = slugify(formData.property_type.toLowerCase());
        const areaPart = slugify(formData.location_area.toLowerCase());

        let baseSlug = `${bedPart}${typePart}-${areaPart}`;
        if (!baseSlug) baseSlug = slugify(cleanTitle.toLowerCase());

        const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
        const finalSlug = `${baseSlug}-${suffix}`;

        const insertPayload = {
          ...dbPayload,
          slug: finalSlug,
          created_at: new Date().toISOString()
        };

        const { error } = await supabase
          .from('properties')
          .insert([insertPayload]);

        if (error) throw error;

        triggerRevalidate(finalSlug);
        setFormSuccessMessage(`Property Listing successfully published! Slug: ${finalSlug}`);
        resetForm();
        fetchListings(false);
      }
    } catch (err) {
      setFormErrorMessage(err.message || `Failed to ${editingId ? 'update' : 'publish'} listing to Supabase.`);
    }
    setFormSubmitLoading(false);
  };

  // Authenticate UI lock
  if (!isAuthenticated) {
    return (
      <div className={styles.authGate}>
        <div className={styles.authCard}>
          <div className={styles.authLogoWrap}>
            <Image
              src="/images/emanon.png"
              alt="emanon. logo"
              width={70}
              height={70}
              className={styles.authLogoImg}
              priority
            />
          </div>
          <h1 className={styles.authTitle}>Administrative Panel</h1>
          <p className={styles.authSubtitle}>Enter the administrator security code to access control metrics.</p>

          <form onSubmit={handleLogin} className={styles.authForm}>
            <input
              type="text"
              autoComplete="off"
              style={{ WebkitTextSecurity: 'disc' }}
              placeholder="Enter passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className={styles.authInput}
              autoFocus
            />
            {authError && <p className={styles.authError}>{authError}</p>}

            <button type="submit" className={styles.authBtn}>
              Unlock Control Dashboard
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.adminLayout}>
      {/* Left Sidebar on Desktop */}
      <aside className={styles.sidebar}>
        <div className={styles.sidebarTop}>
          <div className={styles.logoGroup}>
            <Image
              src="/images/emanon.png"
              alt="emanon. logo"
              width={36}
              height={36}
              className={styles.sidebarLogoImg}
              priority
            />
            <span className={styles.logoText}>
              emanon<span className={styles.logoDot}>.</span>
            </span>
          </div>
          <span className={styles.adminBadge}>ADMIN PORTAL</span>
        </div>

        <nav className={styles.sidebarNav}>
          <button
            onClick={() => setActiveTab('listings')}
            className={`${styles.navBtn} ${activeTab === 'listings' ? styles.navActive : ''}`}
          >
            <i className="fa-solid fa-list-check"></i>
            <span>Manage Listings</span>
          </button>
          <button
            onClick={() => setActiveTab('create')}
            className={`${styles.navBtn} ${activeTab === 'create' ? styles.navActive : ''}`}
          >
            <i className="fa-solid fa-circle-plus"></i>
            <span>Add Property</span>
          </button>
          <button
            onClick={() => setActiveTab('enquiries')}
            className={`${styles.navBtn} ${activeTab === 'enquiries' ? styles.navActive : ''}`}
          >
            <i className="fa-solid fa-chart-line"></i>
            <span>Enquiry Logs</span>
          </button>
        </nav>

        <div className={styles.sidebarBottom}>
          <div className={styles.adminProfile}>
            <div className={styles.avatar}><i className="fa-solid fa-user-shield"></i></div>
            <div className={styles.profileInfo}>
              <span className={styles.profileName}>Administrator</span>
              <span className={styles.profileStatus}>Session Active</span>
            </div>
          </div>
          <button onClick={handleSignOut} className={styles.sidebarSignOutBtn}>
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main dashboard content area */}
      <div className={styles.mainContainer}>
        {/* Mobile Header (only visible on mobile screens) */}
        <header className={styles.mobileHeader}>
          <div className={styles.mobileHeaderLeft}>
            <Image
              src="/images/emanon.png"
              alt="emanon. logo"
              width={30}
              height={30}
              className={styles.mobileLogoImg}
            />
            <span className={styles.logoText}>emanon<span className={styles.logoDot}>.</span></span>
            <span className={styles.adminBadge}>ADMIN</span>
          </div>
          <button onClick={handleSignOut} className={styles.mobileSignOutBtn} title="Sign Out">
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
          </button>
        </header>

        {/* Mobile navigation row (only visible on mobile screens) */}
        <div className={styles.mobileNavRow}>
          <button
            onClick={() => setActiveTab('listings')}
            className={`${styles.mobileNavBtn} ${activeTab === 'listings' ? styles.mobileNavActive : ''}`}
          >
            <i className="fa-solid fa-list-check"></i>
            <span>Listings</span>
          </button>
          <button
            onClick={() => setActiveTab('create')}
            className={`${styles.mobileNavBtn} ${activeTab === 'create' ? styles.mobileNavActive : ''}`}
          >
            <i className="fa-solid fa-circle-plus"></i>
            <span>Add Vetted</span>
          </button>
          <button
            onClick={() => setActiveTab('enquiries')}
            className={`${styles.mobileNavBtn} ${activeTab === 'enquiries' ? styles.mobileNavActive : ''}`}
          >
            <i className="fa-solid fa-chart-line"></i>
            <span>Logs</span>
          </button>
        </div>

        {/* Shared Dashboard Stats Summary Grid */}
        <section className={styles.statsSection}>
          <div className={styles.statsGrid}>
            <div className={styles.statCard}>
              <div className={styles.statIcon} style={{ background: '#f5f0e8', color: '#1a1512' }}>
                <i className="fa-solid fa-building"></i>
              </div>
              <div className={styles.statInfo}>
                <span className={styles.statLabel}>Total Listings</span>
                <span className={styles.statValue}>{listingsTotal || listings.length}</span>
              </div>
            </div>

            <div className={styles.statCard}>
              <div className={styles.statIcon} style={{ background: '#E8F5EE', color: '#2D7D52' }}>
                <i className="fa-solid fa-circle-check"></i>
              </div>
              <div className={styles.statInfo}>
                <span className={styles.statLabel}>Available</span>
                <span className={styles.statValue}>{listings.filter(item => item.status === 'available').length}</span>
              </div>
            </div>

            <div className={styles.statCard}>
              <div className={styles.statIcon} style={{ background: '#E0F2FE', color: '#0284C7' }}>
                <i className="fa-solid fa-clock-rotate-left"></i>
              </div>
              <div className={styles.statInfo}>
                <span className={styles.statLabel}>Pending</span>
                <span className={styles.statValue}>{listings.filter(item => item.status === 'pending').length}</span>
              </div>
            </div>

            <div className={styles.statCard}>
              <div className={styles.statIcon} style={{ background: '#FEF3EC', color: '#C07D4A' }}>
                <i className="fa-solid fa-hourglass-half"></i>
              </div>
              <div className={styles.statInfo}>
                <span className={styles.statLabel}>Reserved/Sold</span>
                <span className={styles.statValue}>{listings.filter(item => item.status === 'reserved' || item.status === 'sold').length}</span>
              </div>
            </div>

            <div className={styles.statCard}>
              <div className={styles.statIcon} style={{ background: '#eef2ff', color: '#4f46e5' }}>
                <i className="fa-brands fa-whatsapp"></i>
              </div>
              <div className={styles.statInfo}>
                <span className={styles.statLabel}>Enquiry Clicks</span>
                <span className={styles.statValue}>{enquiriesTotal}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Dynamic Content Panel */}
        <main className={styles.contentArea}>

          {/* Manage Listings TAB */}
          {activeTab === 'listings' && (
            <div className={styles.tabContent}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Property Registry</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span className={styles.counter}>
                    Showing {listings.length} of {listingsTotal || listings.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchListings(false)}
                    disabled={loadingListings}
                    className={styles.presetBtn}
                    title="Refresh listings"
                  >
                    <i className={`fa-solid fa-rotate ${loadingListings ? 'fa-spin' : ''}`}></i> Refresh
                  </button>
                </div>
              </div>

              {listingsError && (
                <div style={{
                  background: '#FEF2F2',
                  border: '1px solid #FCA5A5',
                  color: '#991B1B',
                  padding: '16px 20px',
                  borderRadius: '10px',
                  marginBottom: '20px',
                  fontSize: '0.92rem',
                  lineHeight: '1.5'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '700', marginBottom: '6px' }}>
                    <i className="fa-solid fa-triangle-exclamation"></i>
                    <span>Database Connection Alert:</span>
                  </div>
                  <p style={{ margin: '0 0 8px 0' }}>{listingsError}</p>
                  {listingsError.includes('egress') && (
                    <div style={{ background: '#fff', padding: '10px 14px', borderRadius: '6px', border: '1px solid #FECACA' }}>
                      <strong>How to restore:</strong> Go to your <a href="https://supabase.com/dashboard/project/zhhzyomdckpqnlzdqvmq/settings/billing/usage" target="_blank" rel="noopener noreferrer" style={{ color: '#DC2626', textDecoration: 'underline', fontWeight: 'bold' }}>Supabase Billing & Usage Dashboard</a> to lift the spend cap restriction.
                    </div>
                  )}
                </div>
              )}

              {loadingListings ? (
                <div className={styles.loader}>
                  <i className="fa-solid fa-spinner fa-spin"></i> Loading registry...
                </div>
              ) : listings.length === 0 ? (
                <div className={styles.empty}>
                  <p>No listings exist in the registry. Head to the &apos;Add Property&apos; tab to seed listings.</p>
                </div>
              ) : (
                <div className={styles.list}>
                  {listings.map((item) => {
                    const thumbUrl = item.cover_image_url || COVER_IMAGE_PRESETS[0].url;
                    const isVideo = isVideoMedia(thumbUrl);
                    const posterThumb = isVideo ? getVideoPosterUrl(thumbUrl, 160) : null;
                    const optimizedThumb = !isVideo
                      ? getOptimizedImageUrl(thumbUrl, { width: 160, height: 120, crop: 'fill' })
                      : posterThumb;
                    return (
                      <div key={item.id} className={styles.listingRow}>
                        {optimizedThumb ? (
                          <Image
                            src={optimizedThumb}
                            alt={item.title || 'Property thumbnail'}
                            width={80}
                            height={60}
                            quality={60}
                            loading="lazy"
                            unoptimized={!shouldOptimizeWithNextImage(optimizedThumb)}
                            className={item.cover_image_url ? styles.rowThumb : `${styles.rowThumb} ${styles.thumbFallback}`}
                          />
                        ) : (
                          <div
                            className={styles.rowThumb}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: '#1a1512',
                              color: '#fff',
                            }}
                            title="Video listing"
                          >
                            <i className="fa-solid fa-film"></i>
                          </div>
                        )}

                        <div className={styles.rowInfo}>
                          <h4 className={styles.rowTitle}>{item.title}</h4>
                          <p className={styles.rowSpecs}>
                            {item.location_area}, {item.location_state || getStateForLocality(item.location_area)} · {formatConvertedPrice(item.price_ngn, 'ngn')} · {item.bedrooms || 0} Bed{item.structure_type ? ` · ${item.structure_type}` : ''}
                          </p>
                        </div>

                        <div className={styles.rowActions}>
                          {/* Status Toggle Trigger */}
                          <button
                            onClick={() => toggleStatus(item.id, item.status, item.slug)}
                            className={styles.statusToggleBtn}
                            title="Click to cycle status"
                          >
                            <Badge status={item.status} />
                          </button>

                          {/* Quick Approve Action */}
                          {item.status === 'pending' && (
                            <button
                              onClick={() => toggleStatus(item.id, 'pending', item.slug)}
                              className={styles.approveRowBtn}
                              title="Approve and Publish Listing"
                            >
                              <i className="fa-solid fa-circle-check"></i> Approve
                            </button>
                          )}

                          {/* Edit Action Button */}
                          <button
                            onClick={() => handleEditClick(item)}
                            className={styles.editRowBtn}
                            title="Edit Listing"
                          >
                            <i className="fa-solid fa-pen-to-square"></i>
                          </button>

                          {/* Delete Trigger */}
                          {deleteId === item.id ? (
                            <div className={styles.confirmDelete}>
                              <button onClick={() => deleteListing(item.id, item.slug)} className={styles.confirmBtn}>Confirm</button>
                              <button onClick={() => setDeleteId(null)} className={styles.cancelBtn}>Cancel</button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setDeleteId(item.id)}
                              className={styles.deleteBtn}
                              title="Delete Listing"
                            >
                              <i className="fa-solid fa-trash-can"></i>
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}

                  {listingsHasMore && (
                    <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '14px' }}>
                      <button
                        type="button"
                        onClick={() => fetchListings(true)}
                        disabled={loadingMoreListings}
                        className={styles.presetBtn}
                        style={{ padding: '10px 20px' }}
                      >
                        {loadingMoreListings ? (
                          <>
                            <i className="fa-solid fa-spinner fa-spin"></i> Loading more...
                          </>
                        ) : (
                          <>Load More Listings ({Math.max(0, listingsTotal - listings.length)} remaining)</>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Add Vetted Property TAB */}
          {activeTab === 'create' && (
            <div className={styles.tabContent}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>
                  {editingId ? 'Edit Vetted Listing' : 'Publish Vetted Listing'}
                </h2>
                {editingId && (
                  <span className={styles.editingBadge}>
                    <i className="fa-solid fa-pen-to-square"></i> Editing Mode
                  </span>
                )}
              </div>

              <form onSubmit={handleSubmit} className={styles.form}>
                {formSuccessMessage && <div className={styles.successMessage}><i className="fa-solid fa-circle-check"></i> {formSuccessMessage}</div>}
                {formErrorMessage && <div className={styles.errorMessage}><i className="fa-solid fa-circle-exclamation"></i> {formErrorMessage}</div>}

                {/* Section 1: Core Details */}
                <div className={styles.formCard}>
                  <h3 className={styles.formCardTitle}>
                    <i className="fa-solid fa-circle-info"></i> Core Details
                  </h3>
                  <div className={styles.formCardBody}>
                    <div className={styles.formGroup}>
                      <label className={styles.label}>Listing Title</label>
                      <input
                        type="text"
                        name="title"
                        required
                        placeholder="e.g. Elegant 5 Bedroom Detached Duplex"
                        value={formData.title}
                        onChange={handleInputChange}
                        className={styles.input}
                      />
                    </div>

                    <div className={styles.formRow}>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Price in Naira (NGN)</label>
                        <input
                          type="number"
                          name="price_ngn"
                          required
                          placeholder="e.g. 150000000"
                          value={formData.price_ngn}
                          onChange={handleInputChange}
                          className={styles.input}
                        />
                        <small className={styles.inputHelper}>Calculates to: {formData.price_ngn ? formatConvertedPrice(formData.price_ngn, 'usd') : '$0'} USD / {formData.price_ngn ? formatConvertedPrice(formData.price_ngn, 'gbp') : '£0'} GBP</small>
                      </div>
                    </div>

                    <div className={styles.formRow}>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>State</label>
                        <select
                          name="location_state"
                          value={formData.location_state}
                          onChange={handleInputChange}
                          className={styles.select}
                        >
                          {SUPPORTED_STATES.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                        </select>
                      </div>

                      <div className={styles.formGroup}>
                        <label className={styles.label}>Locality / District</label>
                        <select
                          name="location_area"
                          value={formData.location_area}
                          onChange={handleInputChange}
                          className={styles.select}
                        >
                          {getLocalitiesForState(formData.location_state).map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: Mode & Classification */}
                <div className={styles.formCard}>
                  <h3 className={styles.formCardTitle}>
                    <i className="fa-solid fa-sliders"></i> Mode & Classification
                  </h3>
                  <div className={styles.formCardBody}>
                    <div className={styles.formRow}>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Transaction Mode</label>
                        <select
                          name="transaction_type"
                          value={formData.transaction_type}
                          onChange={handleInputChange}
                          className={styles.select}
                        >
                          <option value="sale">For Sale</option>
                          <option value="rent">For Rent</option>
                          <option value="off-plan">Off-Plan</option>
                        </select>
                      </div>

                      <div className={styles.formGroup}>
                        <label className={styles.label}>Category Type</label>
                        <select
                          name="property_type"
                          value={formData.property_type}
                          onChange={handleInputChange}
                          className={styles.select}
                        >
                          <option value="residential">Residential</option>
                          <option value="commercial">Commercial</option>
                          <option value="multi-purpose">Multi-purpose</option>
                          <option value="land">Land Block</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 3: Structural Specs */}
                <div className={styles.formCard}>
                  <h3 className={styles.formCardTitle}>
                    <i className="fa-solid fa-ruler-combined"></i> Structural Specifications
                  </h3>
                  <div className={styles.formCardBody}>
                    <div className={styles.formRow}>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Bedrooms</label>
                        <input
                          type="number"
                          name="bedrooms"
                          placeholder="e.g. 4"
                          value={formData.bedrooms}
                          onChange={handleInputChange}
                          className={styles.input}
                        />
                      </div>

                      <div className={styles.formGroup}>
                        <label className={styles.label}>Size (sqm)</label>
                        <input
                          type="number"
                          name="size_sqm"
                          placeholder="e.g. 650"
                          value={formData.size_sqm}
                          onChange={handleInputChange}
                          className={styles.input}
                        />
                      </div>

                      <div className={styles.formGroup}>
                        <label className={styles.label}>Size (hectares)</label>
                        <input
                          type="number"
                          step="any"
                          name="size_hectares"
                          placeholder="e.g. 1.5"
                          value={formData.size_hectares}
                          onChange={handleInputChange}
                          className={styles.input}
                        />
                      </div>
                    </div>

                    <div className={styles.formRow} style={{ marginTop: '10px' }}>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Building Design / Structure Type</label>
                        <select
                          name="structure_type"
                          value={formData.structure_type}
                          onChange={handleInputChange}
                          className={styles.select}
                        >
                          <option value="">Select Design (Optional)</option>
                          <option value="Detached Duplex">Detached Duplex</option>
                          <option value="Semi-Detached Duplex">Semi-Detached Duplex</option>
                          <option value="Terrace Duplex">Terrace Duplex</option>
                          <option value="Detached Bungalow">Detached Bungalow</option>
                          <option value="Semi-Detached Bungalow">Semi-Detached Bungalow</option>
                          <option value="Detached House">Detached House</option>
                          <option value="Semi-Detached House">Semi-Detached House</option>
                          <option value="Terrace House">Terrace House</option>
                          <option value="Bungalow">Bungalow</option>
                          <option value="Duplex">Duplex</option>
                          <option value="Terrace">Terrace</option>
                          <option value="Penthouse">Penthouse</option>
                          <option value="Apartment">Apartment</option>
                          <option value="Mansion">Mansion</option>
                          <option value="Other">Other (Custom)</option>
                        </select>
                      </div>

                      {formData.structure_type === 'Other' && (
                        <div className={styles.formGroup}>
                          <label className={styles.label}>Custom Structure Type</label>
                          <input
                            type="text"
                            name="custom_structure_type"
                            placeholder="e.g. Maisonette, Loft..."
                            value={formData.custom_structure_type || ''}
                            onChange={handleInputChange}
                            className={styles.input}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 4: Media & Narrative */}
                <div className={styles.formCard}>
                  <h3 className={styles.formCardTitle}>
                    <i className="fa-solid fa-photo-film"></i> Media & Narrative
                  </h3>
                  <div className={styles.formCardBody}>
                    {/* Cover Image Selector */}
                    <div className={styles.formGroup}>
                      <label className={styles.label}>Visual Cover Image</label>
                      <div className={styles.uploadContainer}>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleCoverUpload}
                          className={styles.fileInput}
                          id="cover-upload"
                        />
                        <label htmlFor="cover-upload" className={styles.uploadLabel}>
                          <i className="fa-solid fa-cloud-arrow-up"></i>
                          {coverLoading ? (uploadProgress?.text || 'Uploading image...') : 'Choose Cover Image from Device'}
                        </label>
                      </div>

                      <div className={styles.inputSpacing}>
                        <span className={styles.orSpan}>— OR paste image URL —</span>
                        <input
                          type="text"
                          name="cover_image_url"
                          required
                          placeholder="Paste Unsplash/Cloudinary link"
                          value={formData.cover_image_url}
                          onChange={handleInputChange}
                          className={styles.input}
                        />
                      </div>

                      {/* Visual presets row */}
                      <div className={styles.presetsRow}>
                        {COVER_IMAGE_PRESETS.map((preset, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, cover_image_url: preset.url }))}
                            className={`${styles.presetBtn} ${formData.cover_image_url === preset.url ? styles.presetActive : ''}`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Additional Property Media Upload */}
                    <div className={styles.formGroup} style={{ marginTop: '10px' }}>
                      <label className={styles.label}>Additional Media (Photos & Videos)</label>
                      <div className={styles.uploadContainer}>
                        <input
                          type="file"
                          accept="image/*,video/*"
                          multiple
                          onChange={handleGalleryUpload}
                          className={styles.fileInput}
                          id="gallery-upload"
                          disabled={galleryLoading}
                        />
                        <label htmlFor="gallery-upload" className={styles.uploadLabel}>
                          <i className="fa-solid fa-photo-film"></i>
                          {galleryLoading ? (uploadProgress?.text || 'Uploading media...') : 'Upload Photos & Videos from Device'}
                        </label>
                      </div>
                      {galleryUrls.length > 0 && (
                        <div className={styles.mediaPreviewList}>
                          {galleryUrls.map((mediaItem, idx) => {
                            const isVideo = isVideoMedia(mediaItem);
                            return (
                              <div key={idx} className={styles.mediaPreviewItem}>
                                {isVideo ? (
                                  <video
                                    src={mediaItem}
                                    poster={getVideoPosterUrl(mediaItem, 240) || undefined}
                                    preload="none"
                                    className={styles.previewMedia}
                                    muted
                                  />
                                ) : (
                                  <Image
                                    src={getOptimizedImageUrl(mediaItem, { width: 240, height: 180, crop: 'fill' })}
                                    alt={`Uploaded ${idx + 1}`}
                                    width={120}
                                    height={90}
                                    quality={60}
                                    loading="lazy"
                                    unoptimized={!shouldOptimizeWithNextImage(mediaItem)}
                                    className={styles.previewMedia}
                                  />
                                )}
                                <button
                                  type="button"
                                  className={styles.removeMediaBtn}
                                  onClick={() => setGalleryUrls(prev => prev.filter((_, i) => i !== idx))}
                                >
                                  <i className="fa-solid fa-circle-xmark"></i>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Description */}
                    <div className={styles.formGroup} style={{ marginTop: '10px' }}>
                      <label className={styles.label}>Property Narrative Description</label>
                      <textarea
                        name="description"
                        required
                        placeholder="Enter deep description details, structural benefits, proximity rules..."
                        value={formData.description}
                        onChange={handleInputChange}
                        className={styles.textarea}
                      ></textarea>
                    </div>

                    {/* Vetted features list */}
                    <div className={styles.formGroup} style={{ marginTop: '10px' }}>
                      <label className={styles.label}>Vetted Amenities (Comma-separated)</label>
                      <input
                        type="text"
                        name="features"
                        placeholder="e.g. 24/7 Power, Fitted Kitchen, Swimming Pool, C of O"
                        value={formData.features}
                        onChange={handleInputChange}
                        className={styles.input}
                      />
                      <small className={styles.inputHelper}>Separate each custom vetted feature tag with a comma.</small>
                    </div>

                    {/* Title Document Dropdown */}
                    <div className={styles.formGroup} style={{ marginTop: '10px' }}>
                      <label className={styles.label}>Title Document</label>
                      <select
                        name="title_document"
                        value={formData.title_document}
                        onChange={handleInputChange}
                        className={styles.select}
                      >
                        <option value="">None / Select Title Document</option>
                        <option value="Certificate of Occupancy (cofo)">Certificate of Occupancy (cofo)</option>
                        <option value="Right of Occupancy (RofO)">Right of Occupancy (RofO)</option>
                        <option value="FCDA Allocation/Approval">FCDA Allocation/Approval</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className={styles.formActionsRow}>
                  <button
                    type="submit"
                    disabled={formSubmitLoading}
                    className={styles.submitBtn}
                  >
                    {formSubmitLoading ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i> {editingId ? 'Saving Changes...' : 'Publishing Vetted Listing...'}
                      </>
                    ) : (
                      <>
                        <i className={editingId ? 'fa-solid fa-floppy-disk' : 'fa-solid fa-cloud-arrow-up'}></i> {editingId ? 'Save Changes' : 'Publish Vetted Listing'}
                      </>
                    )}
                  </button>

                  {editingId && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className={styles.cancelEditBtn}
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* Enquiry Logs TAB */}
          {activeTab === 'enquiries' && (
            <div className={styles.tabContent}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Enquiry Logs Metrics</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span className={styles.counter}>{enquiriesTotal} Inquiries Clicked</span>
                  <button
                    type="button"
                    onClick={() => fetchEnquiries(false)}
                    disabled={loadingEnquiries}
                    className={styles.presetBtn}
                    title="Refresh logs"
                  >
                    <i className={`fa-solid fa-rotate ${loadingEnquiries ? 'fa-spin' : ''}`}></i> Refresh
                  </button>
                </div>
              </div>

              {loadingEnquiries ? (
                <div className={styles.loader}>
                  <i className="fa-solid fa-spinner fa-spin"></i> Loading logs...
                </div>
              ) : enquiries.length === 0 ? (
                <div className={styles.empty}>
                  <p>No user inquiry clicks have occurred yet. Logs are written whenever visitors click WhatsApp CTAs.</p>
                </div>
              ) : (
                <div className={styles.logsTable}>
                  <div className={styles.tableHeader}>
                    <div className={styles.colTitle}>Property & Location</div>
                    <div className={styles.colCurr}>Currency</div>
                    <div className={styles.colTime}>Timestamp</div>
                  </div>

                  <div className={styles.tableBody}>
                    {enquiries.map((enq) => {
                      const date = enq.clicked_at
                        ? new Date(enq.clicked_at).toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })
                        : 'Just now';

                      return (
                        <div key={enq.id} className={styles.logRow}>
                          <div className={styles.colTitle}>
                            <strong>{enq.property_title || 'General Enquiry'}</strong>
                            <span className={styles.logLoc}>{enq.property_location || 'General Landing'}</span>
                          </div>
                          <div className={styles.colCurr}>
                            <span className={styles.currTag}>{enq.currency_shown || 'NGN'}</span>
                          </div>
                          <div className={styles.colTime}>{date}</div>
                        </div>
                      );
                    })}
                  </div>
                  {enquiriesHasMore && (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '14px' }}>
                      <button
                        type="button"
                        onClick={() => fetchEnquiries(true)}
                        disabled={loadingMoreEnquiries}
                        className={styles.presetBtn}
                        style={{ padding: '10px 20px' }}
                      >
                        {loadingMoreEnquiries ? (
                          <>
                            <i className="fa-solid fa-spinner fa-spin"></i> Loading more...
                          </>
                        ) : (
                          <>Load More Logs ({Math.max(0, enquiriesTotal - enquiries.length)} remaining)</>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        </main>
      </div>
    </div>
  );
}
