import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { supabase } from '@/lib/supabase';
import {
  SUPPORTED_STATES,
  getLocalitiesForState,
  getStateForLocality,
  getStateShortName,
} from '@/lib/locations';
import { getVideoPosterUrl, isVideoMedia } from '@/lib/mediaUpload';

export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 24;

// Lean column projection for listing cards (excludes heavy description, gallery_urls, features)
export const PROPERTY_CARD_COLUMNS =
  'id, title, slug, district, state, price_ngn, bedrooms, size_sqm, transaction_type, property_type, status, photo, video_url, verified, created_at';

// Core fallback projection if optional columns are missing in older schemas
const PROPERTY_CARD_CORE_COLUMNS =
  'id, title, slug, district, price_ngn, bedrooms, size_sqm, transaction_type, property_type, status, photo, created_at';

// Full detail projection for single property pages
export const PROPERTY_DETAIL_COLUMNS =
  'id, title, slug, description, district, state, price_ngn, bedrooms, size_sqm, transaction_type, property_type, status, photo, features, structure_type, title_document, gallery_urls, video_url, verified, created_at';

function resolveCoverImage(photo, videoUrl) {
  if (photo && !isVideoMedia(photo)) {
    return photo;
  }
  const posterFromPhoto = isVideoMedia(photo) ? getVideoPosterUrl(photo, 640) : null;
  if (posterFromPhoto) return posterFromPhoto;
  const posterFromVideo = videoUrl ? getVideoPosterUrl(videoUrl, 640) : null;
  if (posterFromVideo) return posterFromVideo;
  return photo || null;
}

export function normalizePropertyCard(item) {
  const area = item.district || item.location_area || 'Abuja';
  const inferredState = getStateForLocality(area);
  const state =
    item.state && item.state !== 'Abuja' && item.state !== 'Abuja (FCT)'
      ? item.state
      : inferredState;
  const city = item.location_city || getStateShortName(state);
  const hasVideo = Boolean(item.video_url) || isVideoMedia(item.photo);
  const coverUrl = resolveCoverImage(item.photo || item.cover_image_url, item.video_url);

  return {
    id: item.id,
    title: item.title,
    slug: item.slug,
    district: area,
    location_area: area,
    location_state: state,
    location_city: city,
    price_ngn: item.price_ngn || 0,
    priceNgn: item.price_ngn || 0,
    bedrooms: item.bedrooms ?? null,
    size_sqm: item.size_sqm || 0,
    sizeSqm: item.size_sqm || 0,
    transaction_type: item.transaction_type || 'sale',
    transactionType: item.transaction_type || 'sale',
    property_type: item.property_type || 'residential',
    propertyType: item.property_type || 'residential',
    status: item.status || 'available',
    photo: coverUrl,
    cover_image_url: coverUrl,
    has_video: hasVideo,
    verified: item.verified !== false,
    created_at: item.created_at || null,
  };
}

export function normalizePropertyDetail(data) {
  if (!data) return null;
  const area = data.district || data.location_area || 'Abuja';
  const inferredState = getStateForLocality(area);
  const state =
    data.state && data.state !== 'Abuja' && data.state !== 'Abuja (FCT)'
      ? data.state
      : inferredState;
  const city = data.location_city || getStateShortName(state);

  return {
    ...data,
    district: area,
    price_ngn: data.price_ngn || 0,
    priceNgn: data.price_ngn || 0,
    transaction_type: data.transaction_type || 'sale',
    transactionType: data.transaction_type || 'sale',
    property_type: data.property_type || 'residential',
    propertyType: data.property_type || 'residential',
    size_sqm: data.size_sqm || 0,
    sizeSqm: data.size_sqm || 0,
    cover_image_url: data.photo || null,
    location_area: area,
    location_state: state,
    location_city: city,
    structure_type: data.structure_type || null,
    structureType: data.structure_type || null,
    title_document: data.title_document || null,
    titleDocument: data.title_document || null,
  };
}

function sanitizeSearchTerm(raw) {
  return String(raw || '')
    .trim()
    .replace(/[%_,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function applyPropertyFilters(query, params) {
  let q = query.neq('status', 'pending');

  if (params.ids && params.ids.length > 0) {
    q = q.in('id', params.ids);
  }

  if (params.transactionType && params.transactionType !== 'all') {
    q = q.eq('transaction_type', params.transactionType);
  }

  if (params.propertyType && params.propertyType !== 'all') {
    q = q.eq('property_type', params.propertyType);
  }

  if (
    params.district &&
    params.district !== 'all' &&
    params.district !== 'All Localities' &&
    params.district !== 'All Districts'
  ) {
    q = q.ilike('district', `%${sanitizeSearchTerm(params.district)}%`);
  } else if (params.state && params.state !== 'all') {
    const localities = getLocalitiesForState(params.state);
    const stateObj = SUPPORTED_STATES.find(
      (s) =>
        s.name.toLowerCase() === params.state.toLowerCase() ||
        s.shortName.toLowerCase() === params.state.toLowerCase() ||
        s.id.toLowerCase() === params.state.toLowerCase()
    );
    const matchValues = stateObj
      ? [...localities, stateObj.name, stateObj.shortName]
      : localities;
    if (matchValues.length > 0) {
      q = q.in('district', matchValues);
    }
  }

  if (params.search) {
    const term = sanitizeSearchTerm(params.search);
    if (term) {
      q = q.or(`title.ilike.%${term}%,district.ilike.%${term}%,description.ilike.%${term}%`);
    }
  }

  switch (params.sortBy) {
    case 'price-asc':
    case 'price-low':
      q = q.order('price_ngn', { ascending: true, nullsFirst: false });
      break;
    case 'price-desc':
    case 'price-high':
      q = q.order('price_ngn', { ascending: false, nullsFirst: false });
      break;
    case 'rooms-desc':
      q = q.order('bedrooms', { ascending: false, nullsFirst: false });
      break;
    case 'size-desc':
      q = q.order('size_sqm', { ascending: false, nullsFirst: false });
      break;
    case 'location-asc':
      q = q.order('district', { ascending: true, nullsFirst: false });
      break;
    case 'type-asc':
      q = q.order('property_type', { ascending: true, nullsFirst: false });
      break;
    default:
      q = q.order('created_at', { ascending: false });
      break;
  }

  return q;
}

async function queryPropertiesPageFromDB(params) {
  const offset = Math.max(0, Number(params.offset) || 0);
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(params.limit) || DEFAULT_PAGE_SIZE));

  let query = applyPropertyFilters(
    supabase.from('properties').select(PROPERTY_CARD_COLUMNS, { count: 'exact' }),
    params
  ).range(offset, offset + limit - 1);

  let { data, count, error } = await query;

  // Fallback if optional columns (e.g., state, video_url, verified) aren't migrated yet
  if (error && error.code === '42703') {
    const fallbackQuery = applyPropertyFilters(
      supabase.from('properties').select(PROPERTY_CARD_CORE_COLUMNS, { count: 'exact' }),
      params
    ).range(offset, offset + limit - 1);
    const fallbackRes = await fallbackQuery;
    data = fallbackRes.data;
    count = fallbackRes.count;
    error = fallbackRes.error;
  }

  if (error) {
    throw new Error(error.message || 'Failed to query properties');
  }

  const items = (data || []).map(normalizePropertyCard);
  const totalCount = typeof count === 'number' ? count : offset + items.length;
  const hasMore = offset + items.length < totalCount;

  return { items, totalCount, hasMore };
}

const fetchCachedPropertiesPage = unstable_cache(
  async (serializedKey) => {
    const params = JSON.parse(serializedKey);
    return queryPropertiesPageFromDB(params);
  },
  ['properties-page'],
  {
    tags: ['properties'],
    revalidate: 3600, // 1 hour ISR cache; immediately invalidated on admin edits
  }
);

/**
 * Fetches a paginated, filtered, column-trimmed slice of public properties.
 * Cached across requests via Next.js Data Cache (tag: 'properties').
 */
export async function getCachedPropertiesPage(rawParams = {}) {
  const normalizedIds = Array.isArray(rawParams.ids)
    ? [...new Set(rawParams.ids.filter(Boolean).map(String))].sort().slice(0, 100)
    : [];

  const params = {
    offset: Math.max(0, Number(rawParams.offset) || 0),
    limit: Math.min(MAX_PAGE_SIZE, Math.max(1, Number(rawParams.limit) || DEFAULT_PAGE_SIZE)),
    transactionType: (rawParams.transactionType || 'all').toLowerCase(),
    propertyType: (rawParams.propertyType || 'all').toLowerCase(),
    state: rawParams.state || 'all',
    district: rawParams.district || 'all',
    search: (rawParams.search || '').trim().toLowerCase(),
    sortBy: rawParams.sortBy || 'newest',
    ids: normalizedIds,
  };

  try {
    return await fetchCachedPropertiesPage(JSON.stringify(params));
  } catch (err) {
    console.error('Error fetching cached properties page:', err);
    return { items: [], totalCount: 0, hasMore: false };
  }
}

async function resolvePropertyMedia(rawProperty) {
  if (!rawProperty) return [];

  if (
    rawProperty.gallery_urls &&
    Array.isArray(rawProperty.gallery_urls) &&
    rawProperty.gallery_urls.length > 0
  ) {
    const urls = [...rawProperty.gallery_urls];
    if (rawProperty.video_url && !urls.includes(rawProperty.video_url)) {
      urls.push(rawProperty.video_url);
    }
    return urls.map((url, idx) => ({
      id: `media-${idx}`,
      property_id: rawProperty.id,
      url,
      is_video: isVideoMedia(url),
      display_order: idx,
    }));
  }

  if (rawProperty.id) {
    try {
      const { data, error } = await supabase
        .from('property_media')
        .select('id, url, is_video, display_order')
        .eq('property_id', rawProperty.id)
        .order('display_order', { ascending: true });

      if (data && !error) {
        return data;
      }
    } catch (err) {
      console.warn('Could not load legacy property_media fallback:', err);
    }
  }

  return [];
}

/**
 * Fetches a single property and its media by slug.
 * Deduplicated per render (generateMetadata + Page) via React.cache and
 * cached across requests via unstable_cache.
 */
export const getCachedPropertyBySlug = cache(async (slug) => {
  if (!slug) return { property: null, media: [] };

  const fetcher = unstable_cache(
    async () => {
      const { data, error } = await supabase
        .from('properties')
        .select(PROPERTY_DETAIL_COLUMNS)
        .eq('slug', slug)
        .maybeSingle();

      if (error) {
        throw new Error(error.message || 'Failed to fetch property');
      }

      if (!data || data.status === 'pending') {
        return { property: null, media: [] };
      }

      const property = normalizePropertyDetail(data);
      const media = await resolvePropertyMedia(data);
      return { property, media };
    },
    ['property-by-slug', slug],
    {
      tags: ['properties', `property:${slug}`],
      revalidate: 3600,
    }
  );

  try {
    return await fetcher();
  } catch (err) {
    console.error(`Error loading property detail for slug "${slug}":`, err);
    return { property: null, media: [] };
  }
});

/**
 * Fetches a single property and its media by legacy /abuja/[...slug] pattern.
 * Deduplicated per render via React.cache and cached via unstable_cache.
 */
export const getCachedPropertyByAbujaSlug = cache(async (cleanSlug, fullSlug) => {
  if (!cleanSlug) return { property: null, media: [] };

  const fetcher = unstable_cache(
    async () => {
      const safeClean = cleanSlug.replace(/[,()]/g, '');
      const safeFull = fullSlug.replace(/[,()]/g, '');

      const { data, error } = await supabase
        .from('properties')
        .select(PROPERTY_DETAIL_COLUMNS)
        .or(`slug.eq.${safeClean},slug.eq.${safeFull}`)
        .maybeSingle();

      if (error) {
        throw new Error(error.message || 'Failed to fetch Abuja property');
      }

      if (!data || data.status === 'pending') {
        return { property: null, media: [] };
      }

      const property = normalizePropertyDetail(data);
      const media = await resolvePropertyMedia(data);
      return { property, media };
    },
    ['property-by-abuja-slug', cleanSlug, fullSlug],
    {
      tags: ['properties', `property:${cleanSlug}`],
      revalidate: 3600,
    }
  );

  try {
    return await fetcher();
  } catch (err) {
    console.error(`Error loading /abuja property detail for "${cleanSlug}":`, err);
    return { property: null, media: [] };
  }
});

const fetchCachedHowItWorks = unstable_cache(
  async () => {
    const [stepsRes, trustRes] = await Promise.all([
      supabase
        .from('how_it_works_steps')
        .select('number, icon, title, description, detail')
        .order('number', { ascending: true }),
      supabase
        .from('trust_points')
        .select('id, icon, title, description')
        .order('id', { ascending: true }),
    ]);

    if (stepsRes.error && trustRes.error) {
      throw new Error('Failed to load how-it-works data');
    }

    return {
      steps: stepsRes.data || [],
      trustPoints: trustRes.data || [],
    };
  },
  ['how-it-works-content'],
  {
    tags: ['how-it-works'],
    revalidate: 86400, // 24 hours — static marketing content
  }
);

export async function getCachedHowItWorksData() {
  try {
    return await fetchCachedHowItWorks();
  } catch (err) {
    console.error('Error fetching how-it-works data:', err);
    return { steps: [], trustPoints: [] };
  }
}
