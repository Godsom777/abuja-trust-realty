import { NextResponse } from 'next/server';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  getCachedPropertiesPage,
} from '@/lib/properties';

export async function GET(request) {
  const { searchParams } = new URL(request.url);

  const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);
  const requestedLimit = parseInt(searchParams.get('limit') || String(DEFAULT_PAGE_SIZE), 10) || DEFAULT_PAGE_SIZE;
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, requestedLimit));

  const transactionType = searchParams.get('transactionType') || 'all';
  const propertyType = searchParams.get('propertyType') || 'all';
  const state = searchParams.get('state') || 'all';
  const district = searchParams.get('district') || 'all';
  const search = searchParams.get('search') || '';
  const sortBy = searchParams.get('sortBy') || 'newest';
  const idsParam = searchParams.get('ids');
  const ids = idsParam
    ? idsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    : [];

  const result = await getCachedPropertiesPage({
    offset,
    limit,
    transactionType,
    propertyType,
    state,
    district,
    search,
    sortBy,
    ids,
  });

  // Saved-ID queries are user-specific; public listing queries can be CDN-cached aggressively
  const cacheHeader =
    ids.length > 0
      ? 'private, max-age=60'
      : 'public, s-maxage=300, stale-while-revalidate=3600';

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': cacheHeader,
    },
  });
}
