import { NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';

/**
 * On-demand cache revalidation triggered by Admin actions (create, edit, status change, delete).
 * Keeps public pages cached at the CDN/ISR layer while ensuring admin edits go live immediately.
 */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { slug } = body || {};

    revalidateTag('properties', 'max');
    revalidatePath('/');
    revalidatePath('/abuja');

    if (slug && typeof slug === 'string') {
      const cleanSlug = slug.replace(/^\/+/, '');
      revalidateTag(`property:${cleanSlug}`, 'max');
      revalidatePath(`/property/${cleanSlug}`);
    }

    return NextResponse.json({
      revalidated: true,
      now: Date.now(),
    });
  } catch (err) {
    console.error('Cache revalidation error:', err);
    return NextResponse.json(
      { revalidated: false, error: 'Revalidation failed' },
      { status: 500 }
    );
  }
}
