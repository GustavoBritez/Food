'use client';

import { useState } from 'react';
import { ArrowRight, Loader2, Store as StoreIcon, Truck } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { readStoredAttribution } from '@/lib/marketing/attribution';
import { trackEvent } from '@/lib/marketing/track';
import { createClient } from '@/lib/supabase/client';
import type { BusinessType, Category, Store } from '@/lib/types';
import { cn, isReservedSlug, normalizeWhatsapp, SLUG_REGEX, slugify } from '@/lib/utils';

type Props = {
  userId: string;
  onCreated: (newStore: Store, initialCategories: Category[]) => void;
};

export function OnboardingStore({ userId, onCreated }: Props) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('local');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function handleNameChange(val: string) {
    setName(val);
    setSlug(slugify(val));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanWp = normalizeWhatsapp(whatsapp);

    if (!cleanName) {
      setError('Ingresá el nombre de tu negocio.');
      return;
    }
    if (!SLUG_REGEX.test(cleanSlug)) {
      setError('Usá solo minúsculas, números y guiones.');
      return;
    }
    if (isReservedSlug(cleanSlug)) {
      setError(`"/p/${cleanSlug}" está reservado. Elegí otro.`);
      return;
    }
    if (!cleanWp || cleanWp.length < 8) {
      setError('WhatsApp inválido.');
      return;
    }

    try {
      setLoading(true);
      setError('');

      const supabase = createClient();
      const attr = readStoredAttribution();

      // 1. Crear el 1er negocio (nace en Plan Free activo por defecto en PostgreSQL + atribución UTM)
      const { data: newStore, error: storeErr } = await supabase
        .from('stores')
        .insert({
          name: cleanName,
          slug: cleanSlug,
          whatsapp: cleanWp,
          business_type: businessType,
          category_tag: businessType === 'food_truck' ? 'Food Trucks' : 'Restaurante',
          created_by: userId,
          acquisition_campaign: attr?.utm_campaign ?? null,
          acquisition_source: attr?.utm_source ?? null,
          acquisition_medium: attr?.utm_medium ?? null,
        })
        .select()
        .single();

      if (storeErr) {
        if (storeErr.code === '23505') {
          throw new Error(`"/p/${cleanSlug}" ya está en uso.`);
        }
        throw new Error(storeErr.message);
      }

      trackEvent({
        eventName: 'store_created_free',
        audience: 'b2b',
        storeId: newStore.id,
        path: '/admin',
      });

      // 2. Crear categorías iniciales con sus UUIDs reales de PostgreSQL
      const { data: insertedCats } = await supabase
        .from('categories')
        .insert([
          { store_id: newStore.id, name: 'Platos', order: 0 },
          { store_id: newStore.id, name: 'Bebidas', order: 1 },
        ])
        .select();

      onCreated(newStore as Store, (insertedCats ?? []) as Category[]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el negocio.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas px-4 py-8 sm:px-6">
      <header className="mx-auto flex h-14 w-full max-w-md items-center justify-between">
        <Logo />
        <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700">
          1er negocio gratis
        </span>
      </header>

      <div className="flex flex-1 items-center justify-center">
        <div className="card w-full max-w-md p-7 sm:p-8 animate-fade-in">
          <h1 className="text-2xl font-bold tracking-tight text-ink">Tu negocio</h1>
          <p className="mt-1 text-sm text-muted">Gratis, sin comisiones.</p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <span className="label">Tipo de negocio</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBusinessType('local')}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition',
                    businessType === 'local'
                      ? 'border-ink bg-ink text-white shadow-sm'
                      : 'border-black/10 bg-canvas text-ink hover:bg-black/5'
                  )}
                >
                  <StoreIcon className="h-4 w-4" /> Local físico
                </button>
                <button
                  type="button"
                  onClick={() => setBusinessType('food_truck')}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition',
                    businessType === 'food_truck'
                      ? 'border-ink bg-ink text-white shadow-sm'
                      : 'border-black/10 bg-canvas text-ink hover:bg-black/5'
                  )}
                >
                  <Truck className="h-4 w-4" /> Food Truck
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="ob-name" className="label">
                Nombre
              </label>
              <input
                id="ob-name"
                type="text"
                required
                autoFocus
                placeholder="Ej: Café Botánico"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label htmlFor="ob-slug" className="label">
                Enlace
              </label>
              <div className="flex items-center rounded-xl border border-black/10 bg-canvas px-3.5 focus-within:border-ink/40 focus-within:bg-white focus-within:ring-4 focus-within:ring-black/5">
                <span className="text-[13px] font-mono text-subtle">/p/</span>
                <input
                  id="ob-slug"
                  type="text"
                  required
                  placeholder="cafe-botanico"
                  value={slug}
                  onChange={(e) => setSlug(slugify(e.target.value))}
                  className="h-11 w-full bg-transparent px-1 text-[14px] font-mono text-ink outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ob-wp" className="label">
                WhatsApp
              </label>
              <input
                id="ob-wp"
                type="tel"
                required
                placeholder="11 2345 6789"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className="input"
              />
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="pt-2">
              <button type="submit" className="btn-primary h-12 w-full" disabled={loading}>
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    Crear carta <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
