'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  Film,
  List,
  Loader2,
  MapPin,
  Moon,
  Palette,
  RotateCcw,
  Store as StoreIcon,
  Sun,
  Trash2,
  Truck,
} from 'lucide-react';
import { ClocheIcon } from '@/components/ClocheIcon';
import {
  cleanupUnusedMediaClient,
  uploadImage,
  uploadLogoImage,
} from '@/lib/storage';

const StoreMapEventsPanel = dynamic(
  () => import('@/components/admin/StoreMapEventsPanel').then((m) => m.StoreMapEventsPanel),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center py-10 text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    ),
  }
);
import { createClient } from '@/lib/supabase/client';
import { THEME_PRESETS, type ThemePreset } from '@/lib/theme-presets';
import type {
  BgPattern,
  BusinessType,
  ButtonStyle,
  FontPair,
  MenuLayout,
  MenuTheme,
  PriceFormat,
  Store,
  ThemeConfig,
} from '@/lib/types';
import {
  cn,
  DEFAULT_ACCENT,
  isReservedSlug,
  normalizeWhatsapp,
  SLUG_REGEX,
  slugify,
} from '@/lib/utils';

type Props = {
  store: Store;
  userId: string;
  onUpdate: (updated: Store, prevSlug?: string) => void;
  onPreviewDraft?: (draft: Partial<Store>) => void;
  onDeleteBranch?: (branchId: string) => void;
};

const COLOR_PRESETS = [
  { name: 'Verde', hex: '#22c55e' },
  { name: 'Rojo', hex: '#ef4444' },
  { name: 'Naranja', hex: '#f97316' },
  { name: 'Dorado', hex: '#eab308' },
  { name: 'Violeta', hex: '#8b5cf6' },
  { name: 'Azul', hex: '#3b82f6' },
  { name: 'Rosa', hex: '#ec4899' },
  { name: 'Negro', hex: '#0f172a' },
];

const BG_DARK_PRESETS = [
  { name: 'Carbón', hex: '#0a0a0a' },
  { name: 'Grafito', hex: '#18181b' },
  { name: 'Noche', hex: '#0b132b' },
  { name: 'Espresso', hex: '#1c140e' },
  { name: 'Bosque', hex: '#061a12' },
];

const BG_LIGHT_PRESETS = [
  { name: 'Blanco', hex: '#ffffff' },
  { name: 'Crema', hex: '#fbf8f2' },
  { name: 'Papel', hex: '#f4f4f5' },
  { name: 'Almendra', hex: '#f7f2ea' },
  { name: 'Menta', hex: '#f0fdf4' },
];

/**
 * Configuración compacta y Mobile-First del negocio ("Datos del Local").
 * Dividida en dos pestañas rápidas (Datos | Diseño) sin carruseles anchos que desarmen el PWA.
 */
export function StoreSettings({
  store,
  userId,
  onUpdate,
  onPreviewDraft,
  onDeleteBranch,
}: Props) {
  const [sectionTab, setSectionTab] = useState<'info' | 'design' | 'map'>('info');

  const [name, setName] = useState(store.name);
  const [tagline, setTagline] = useState(store.tagline ?? '');
  const [location, setLocation] = useState(store.location ?? '');
  const [categoryTag, setCategoryTag] = useState(store.category_tag ?? 'Restaurante');
  const [businessType, setBusinessType] = useState<BusinessType>(
    store.business_type ||
      ((store.category_tag || '').toLowerCase().includes('truck') ? 'food_truck' : 'local')
  );
  const [slug, setSlug] = useState(store.slug);
  const [whatsapp, setWhatsapp] = useState(store.whatsapp);
  const [logoUrl, setLogoUrl] = useState<string | null>(store.logo_url);
  const [coverUrl, setCoverUrl] = useState<string | null>(store.cover_url ?? null);
  const [accentColor, setAccentColor] = useState(store.accent_color || DEFAULT_ACCENT);
  const [layout, setLayout] = useState<MenuLayout>(store.layout || 'feed');
  const [theme, setTheme] = useState<MenuTheme>(store.theme || 'dark');
  const [bgColor, setBgColor] = useState<string>(
    store.bg_color || (store.theme === 'light' ? '#ffffff' : '#0a0a0a')
  );
  const [buttonStyle, setButtonStyle] = useState<ButtonStyle>(store.button_style || 'accent');
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(
    store.theme_config || {
      presetId: 'urban_reels',
      fontPair: 'modern',
      bgPattern: 'none',
      priceFormat: 'badge',
      showNetPrice: false,
      showWatermark: false,
    }
  );

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const tempUploadsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const refSet = tempUploadsRef.current;
    return () => {
      if (refSet.size > 0) {
        cleanupUnusedMediaClient(Array.from(refSet));
        refSet.clear();
      }
    };
  }, [store.id]);

  const applyPreset = (preset: ThemePreset) => {
    setLayout(preset.layout);
    setTheme(preset.theme);
    setBgColor(preset.bg_color);
    setAccentColor(preset.accent_color);
    setButtonStyle(preset.button_style);
    setThemeConfig(preset.theme_config);
  };

  useEffect(() => {
    setName(store.name);
    setTagline(store.tagline ?? '');
    setLocation(store.location ?? '');
    setCategoryTag(store.category_tag ?? 'Restaurante');
    setBusinessType(
      store.business_type ||
        ((store.category_tag || '').toLowerCase().includes('truck') ? 'food_truck' : 'local')
    );
    setSlug(store.slug);
    setWhatsapp(store.whatsapp);
    setLogoUrl(store.logo_url);
    setCoverUrl(store.cover_url ?? null);
    setAccentColor(store.accent_color || DEFAULT_ACCENT);
    setLayout(store.layout || 'feed');
    setTheme(store.theme || 'dark');
    setBgColor(store.bg_color || (store.theme === 'light' ? '#ffffff' : '#0a0a0a'));
    setButtonStyle(store.button_style || 'accent');
    if (store.theme_config) setThemeConfig(store.theme_config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.id]);

  // Debounce de 120ms para que escribir en inputs no re-renderice el árbol completo en cada tecla
  useEffect(() => {
    if (!onPreviewDraft) return;
    const timer = window.setTimeout(() => {
      onPreviewDraft({
        name,
        tagline: tagline.trim() || null,
        location: location.trim() || null,
        category_tag: categoryTag || null,
        business_type: businessType,
        slug,
        whatsapp,
        logo_url: logoUrl,
        cover_url: coverUrl,
        accent_color: accentColor,
        layout,
        theme,
        bg_color: bgColor,
        button_style: buttonStyle,
        theme_config: themeConfig,
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [
    name,
    tagline,
    location,
    categoryTag,
    businessType,
    slug,
    whatsapp,
    logoUrl,
    coverUrl,
    accentColor,
    layout,
    theme,
    bgColor,
    buttonStyle,
    themeConfig,
    onPreviewDraft,
  ]);

  function handleThemeChange(newTheme: MenuTheme) {
    setTheme(newTheme);
    if (
      newTheme === 'light' &&
      (bgColor === '#0a0a0a' || bgColor === '#000000' || bgColor === '#18181b')
    ) {
      setBgColor('#ffffff');
    } else if (
      newTheme === 'dark' &&
      (bgColor === '#ffffff' || bgColor === '#fbf8f2' || bgColor === '#f4f4f5')
    ) {
      setBgColor('#0a0a0a');
    }
  }

  function handleNameChange(val: string) {
    setName(val);
    if (!slug || slug === slugify(store.name)) {
      setSlug(slugify(val));
    }
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingLogo(true);
      setError('');
      const supabase = createClient();
      const prevLogo = logoUrl;
      // Sube en PNG <=512px para compatibilidad total con íconos PWA White-Label (next/og Satori)
      const url = await uploadLogoImage(supabase, userId, file);
      tempUploadsRef.current.add(url);
      if (prevLogo && prevLogo !== store.logo_url) {
        tempUploadsRef.current.delete(prevLogo);
        cleanupUnusedMediaClient([prevLogo]);
      }
      setLogoUrl(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el logo.');
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingCover(true);
      setError('');
      const supabase = createClient();
      const prevCover = coverUrl;
      const url = await uploadImage(supabase, userId, file);
      tempUploadsRef.current.add(url);
      if (prevCover && prevCover !== store.cover_url) {
        tempUploadsRef.current.delete(prevCover);
        cleanupUnusedMediaClient([prevCover]);
      }
      setCoverUrl(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la portada.');
    } finally {
      setUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanWp = normalizeWhatsapp(whatsapp);

    if (!cleanName) {
      setError('El nombre es obligatorio.');
      return;
    }
    if (!SLUG_REGEX.test(cleanSlug)) {
      setError('El enlace solo admite minúsculas, números y guiones.');
      return;
    }
    if (store.id !== 'demo-store' && store.id !== 'demo-truck' && isReservedSlug(cleanSlug)) {
      setError(`"/p/${cleanSlug}" está reservado. Elegí otro.`);
      return;
    }
    if (!cleanWp || cleanWp.length < 8) {
      setError('WhatsApp inválido.');
      return;
    }

    try {
      setSaving(true);
      setError('');

      if (store.id === 'demo-store' || userId === 'demo-user') {
        const updatedStore: Store = {
          ...store,
          name: cleanName,
          tagline: tagline.trim() || null,
          location: location.trim() || null,
          category_tag: categoryTag || null,
          business_type: businessType,
          slug: cleanSlug,
          whatsapp: cleanWp,
          logo_url: logoUrl,
          cover_url: coverUrl,
          accent_color: accentColor,
          layout,
          theme,
          bg_color: bgColor,
          button_style: buttonStyle,
          theme_config: themeConfig,
        };
        onUpdate(updatedStore, store.slug !== cleanSlug ? store.slug : undefined);
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        return;
      }

      const supabase = createClient();
      const payload: Record<string, unknown> = {
        name: cleanName,
        tagline: tagline.trim() || null,
        location: location.trim() || null,
        category_tag: categoryTag || null,
        business_type: businessType,
        slug: cleanSlug,
        whatsapp: cleanWp,
        logo_url: logoUrl,
        cover_url: coverUrl,
        accent_color: accentColor,
        layout,
        theme,
        bg_color: bgColor,
        button_style: buttonStyle,
        theme_config: themeConfig,
      };

      const { data, error: updateError } = await supabase
        .from('stores')
        .update(payload)
        .eq('id', store.id)
        .select()
        .single();

      if (updateError) {
        if (updateError.code === '23505') {
          throw new Error(`"/p/${cleanSlug}" ya está ocupado.`);
        }
        throw new Error(updateError.message);
      }

      if (logoUrl) tempUploadsRef.current.delete(logoUrl);
      if (coverUrl) tempUploadsRef.current.delete(coverUrl);

      const replaced: Array<string | null | undefined> = [];
      if (store.logo_url && store.logo_url !== logoUrl) {
        replaced.push(store.logo_url);
      }
      if (store.cover_url && store.cover_url !== coverUrl) {
        replaced.push(store.cover_url);
      }
      if (tempUploadsRef.current.size > 0) {
        replaced.push(...Array.from(tempUploadsRef.current));
        tempUploadsRef.current.clear();
      }
      if (replaced.length > 0) {
        cleanupUnusedMediaClient(replaced);
      }

      onUpdate(data as Store, store.slug !== cleanSlug ? store.slug : undefined);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card w-full min-w-0 overflow-hidden p-4 sm:p-6 animate-fade-in">
      {/* Selector centrado compacto: Datos | Diseño | Mapa y Eventos */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-canvas p-1">
        <button
          type="button"
          onClick={() => setSectionTab('info')}
          className={cn(
            'btn h-9 rounded-xl px-2 text-xs font-semibold',
            sectionTab === 'info'
              ? 'bg-white text-ink shadow-sm'
              : 'text-muted hover:text-ink'
          )}
        >
          <StoreIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Datos</span>
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('design')}
          className={cn(
            'btn h-9 rounded-xl px-2 text-xs font-semibold',
            sectionTab === 'design'
              ? 'bg-white text-ink shadow-sm'
              : 'text-muted hover:text-ink'
          )}
        >
          <Palette className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Diseño</span>
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('map')}
          className={cn(
            'btn h-9 rounded-xl px-2 text-xs font-semibold',
            sectionTab === 'map'
              ? 'bg-white text-ink shadow-sm'
              : 'text-muted hover:text-ink'
          )}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Mapa</span>
        </button>
      </div>

      {sectionTab === 'map' ? (
        <div className="mt-5">
          <StoreMapEventsPanel
            store={{ ...store, business_type: businessType, category_tag: categoryTag }}
            isDemo={store.id === 'demo-store' || userId === 'demo-user'}
          />
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        {/* =====================================================================
            PESTAÑA 1: DATOS DEL LOCAL (COMPACTA Y CENTRADA PARA MÓVIL / PWA)
           ===================================================================== */}
        {sectionTab === 'info' && (
          <div className="space-y-4 animate-fade-in">
            {/* Logo + Portada compactos en una sola fila */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-canvas/60 p-3">
                <div className="relative h-13 w-13 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-neutral-900 text-white">
                  {logoUrl ? (
                    <Image src={logoUrl} alt="Logo" fill sizes="52px" className="object-cover" />
                  ) : (
                    <div className="grid h-12 w-12 place-items-center">
                      <ClocheIcon className="h-6 w-6 text-white" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink">Logo</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <label className="btn-secondary h-7 cursor-pointer px-2.5 text-[11px] font-semibold">
                      {uploadingLogo ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <>
                          <Camera className="h-3 w-3" /> {logoUrl ? 'Cambiar' : 'Subir'}
                        </>
                      )}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        disabled={uploadingLogo}
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                    </label>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl(null)}
                        className="icon-btn h-7 w-7 text-red-600"
                        title="Quitar logo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-canvas/60 p-3">
                <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white">
                  {coverUrl ? (
                    <Image
                      src={coverUrl}
                      alt="Portada"
                      fill
                      sizes="64px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-subtle">
                      <Camera className="h-4 w-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink">Portada</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <label className="btn-secondary h-7 cursor-pointer px-2.5 text-[11px] font-semibold">
                      {uploadingCover ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <>
                          <Camera className="h-3 w-3" /> {coverUrl ? 'Cambiar' : 'Subir'}
                        </>
                      )}
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept="image/*"
                        disabled={uploadingCover}
                        onChange={handleCoverUpload}
                        className="hidden"
                      />
                    </label>
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => setCoverUrl(null)}
                        className="icon-btn h-7 w-7 text-red-600"
                        title="Quitar portada"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Modalidad del negocio: Local Físico vs Food Truck */}
            <div>
              <span className="label">Modalidad del negocio</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBusinessType('local')}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition',
                    businessType === 'local'
                      ? 'border-ink bg-ink text-white shadow-sm'
                      : 'border-black/10 bg-canvas/70 text-ink hover:bg-canvas'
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
                      : 'border-black/10 bg-canvas/70 text-ink hover:bg-canvas'
                  )}
                >
                  <Truck className="h-4 w-4" /> Food Truck
                </button>
              </div>
            </div>

            {/* Nombre y Rubro */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="store-name" className="label">
                  Nombre del negocio
                </label>
                <input
                  id="store-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="input h-10 text-sm"
                />
              </div>

              <div>
                <label htmlFor="store-category-tag" className="label">
                  Rubro
                </label>
                <select
                  id="store-category-tag"
                  value={categoryTag}
                  onChange={(e) => setCategoryTag(e.target.value)}
                  className="input h-10 text-sm font-medium"
                >
                  <option value="Restaurante">🍽️ Restaurante</option>
                  <option value="Hamburguesas">🍔 Hamburguesas</option>
                  <option value="Pizzas">🍕 Pizzas</option>
                  <option value="Cervecerías">🍺 Cervecería / Bar</option>
                  <option value="Food Trucks">🚚 Food Truck</option>
                  <option value="Cafeterías">☕ Cafetería / Brunch</option>
                  <option value="Postres">🍰 Postres / Heladería</option>
                  <option value="Saludable">🥗 Saludable</option>
                </select>
              </div>
            </div>

            {/* Enlace y WhatsApp */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="store-slug" className="label">
                  Enlace público
                </label>
                <div className="flex h-10 items-center rounded-xl border border-black/10 bg-canvas px-3 focus-within:border-ink/40 focus-within:bg-white">
                  <span className="text-xs font-mono text-subtle">/p/</span>
                  <input
                    id="store-slug"
                    type="text"
                    required
                    maxLength={40}
                    value={slug}
                    onChange={(e) => setSlug(slugify(e.target.value))}
                    className="h-full min-w-0 flex-1 bg-transparent px-1 text-sm font-mono text-ink outline-none"
                  />
                </div>
                {slug !== store.slug && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    Si cambiás el link deberás reimprimir tus QR físicos.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="store-wp" className="label">
                  WhatsApp de pedidos
                </label>
                <input
                  id="store-wp"
                  type="tel"
                  required
                  placeholder="11 2345 6789"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="input h-10 text-sm"
                />
              </div>
            </div>

            {/* Ubicación y Eslogan */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="store-location" className="label">
                  Zona / Barrio (opcional)
                </label>
                <input
                  id="store-location"
                  type="text"
                  maxLength={80}
                  placeholder="Ej: Palermo, CABA"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="input h-10 text-sm"
                />
              </div>

              <div>
                <label htmlFor="store-tagline" className="label">
                  Descripción breve (opcional)
                </label>
                <input
                  id="store-tagline"
                  type="text"
                  maxLength={120}
                  placeholder="Ej: Café de especialidad y pastelería"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="input h-10 text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 2: DISEÑO DE CARTA (100% CONTENIDA EN GRILLA, CERO OVERFLOW)
           ===================================================================== */}
        {sectionTab === 'design' && (
          <div className="space-y-5 animate-fade-in">
            {/* Plantillas en grilla 2 columnas (no desborda en móvil) */}
            <div>
              <span className="label">Plantillas rápidas (todas incluidas)</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {THEME_PRESETS.map((preset) => {
                  const isActive = themeConfig.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={cn(
                        'flex min-w-0 flex-col justify-between rounded-2xl border p-3 text-left transition active:scale-[0.98]',
                        isActive
                          ? 'border-ink bg-ink/[0.04] ring-1 ring-ink'
                          : 'border-black/10 bg-white hover:bg-canvas'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-bold text-ink">
                          {preset.name}
                        </span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-ink" />}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: preset.bg_color }}
                        />
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: preset.accent_color }}
                        />
                        <span className="truncate text-[10px] uppercase text-muted">
                          {preset.layout}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Formato del menú: 3 botones compactos */}
            <div>
              <span className="label">Formato de visualización</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'feed' as MenuLayout, label: 'Reels / Catálogo', icon: Film },
                  { id: 'list' as MenuLayout, label: 'Lista', icon: List },
                  { id: 'editorial' as MenuLayout, label: 'Editorial', icon: BookOpen },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = layout === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLayout(opt.id)}
                      className={cn(
                        'flex flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2.5 text-center text-xs font-semibold transition',
                        active
                          ? 'border-ink bg-ink text-white shadow-sm'
                          : 'border-black/10 bg-canvas/60 text-ink hover:bg-canvas'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="truncate max-w-full">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opciones extra cuando elige Editorial */}
            {layout === 'editorial' && (
              <div className="space-y-3 rounded-2xl border border-black/10 bg-canvas/50 p-3.5">
                <div>
                  <span className="label">Tipografía</span>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {[
                      { id: 'modern', label: 'Moderna' },
                      { id: 'serif', label: 'Serif' },
                      { id: 'script', label: 'Autor' },
                      { id: 'mono', label: 'Mono' },
                    ].map((f) => {
                      const active = (themeConfig.fontPair || 'modern') === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setThemeConfig((prev) => ({ ...prev, fontPair: f.id as FontPair }))
                          }
                          className={cn(
                            'rounded-xl border px-2.5 py-2 text-xs font-semibold transition',
                            active
                              ? 'border-ink bg-white text-ink ring-1 ring-ink'
                              : 'border-black/10 bg-white/70 text-muted'
                          )}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="label">Textura</span>
                    <select
                      value={themeConfig.bgPattern || 'none'}
                      onChange={(e) =>
                        setThemeConfig((prev) => ({
                          ...prev,
                          bgPattern: e.target.value as BgPattern,
                        }))
                      }
                      className="input h-9 text-xs"
                    >
                      <option value="none">Liso</option>
                      <option value="waves">Ondas</option>
                      <option value="paper">Papel</option>
                      <option value="dots">Puntos</option>
                    </select>
                  </div>

                  <div>
                    <span className="label">Precio</span>
                    <select
                      value={themeConfig.priceFormat || 'badge'}
                      onChange={(e) =>
                        setThemeConfig((prev) => ({
                          ...prev,
                          priceFormat: e.target.value as PriceFormat,
                        }))
                      }
                      className="input h-9 text-xs"
                    >
                      <option value="badge">Insignia</option>
                      <option value="inline-dot">Punto guía</option>
                      <option value="minimal">Minimalista</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Tema: Oscuro / Claro */}
            <div>
              <span className="label">Tema</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleThemeChange('dark')}
                  className={cn(
                    'btn h-10 rounded-2xl border text-xs font-semibold',
                    theme === 'dark'
                      ? 'border-ink bg-neutral-900 text-white'
                      : 'border-black/10 bg-white text-ink'
                  )}
                >
                  <Moon className="h-3.5 w-3.5" /> Oscuro
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChange('light')}
                  className={cn(
                    'btn h-10 rounded-2xl border text-xs font-semibold',
                    theme === 'light'
                      ? 'border-ink bg-amber-50 text-ink ring-1 ring-ink'
                      : 'border-black/10 bg-white text-ink'
                  )}
                >
                  <Sun className="h-3.5 w-3.5" /> Claro
                </button>
              </div>
            </div>

            {/* Color de marca y Fondo compactos */}
            <div className="space-y-3">
              <div>
                <span className="label">Color principal</span>
                <div className="flex flex-wrap items-center gap-2">
                  {COLOR_PRESETS.map((c) => {
                    const active = accentColor.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setAccentColor(c.hex)}
                        className={cn(
                          'grid h-8 w-8 place-items-center rounded-full transition',
                          active && 'ring-2 ring-ink ring-offset-2'
                        )}
                        style={{ backgroundColor: c.hex }}
                        title={c.name}
                      >
                        {active && <Check className="h-3.5 w-3.5 text-white" />}
                      </button>
                    );
                  })}
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-black/10 bg-canvas px-2.5 text-xs font-mono">
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span>{accentColor}</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="label mb-1">Fondo</span>
                  <button
                    type="button"
                    onClick={() => setBgColor(theme === 'light' ? '#ffffff' : '#0a0a0a')}
                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(theme === 'dark' ? BG_DARK_PRESETS : BG_LIGHT_PRESETS).map((preset) => {
                    const active = bgColor.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        onClick={() => setBgColor(preset.hex)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition',
                          active
                            ? 'border-ink bg-canvas font-semibold text-ink'
                            : 'border-black/10 bg-white text-muted'
                        )}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: preset.hex }}
                        />
                        <span>{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {error && <p className="text-xs font-medium text-red-600">{error}</p>}

        <div className="pt-2">
          <button type="submit" className="btn-primary h-11 w-full text-sm" disabled={saving}>
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : saved ? (
              <>
                <Check className="h-4 w-4 text-whatsapp" /> Guardado
              </>
            ) : (
              'Guardar cambios'
            )}
          </button>
        </div>

        {store.parent_store_id && onDeleteBranch && (
          <div className="border-t border-black/[0.06] pt-4 text-center">
            <button
              type="button"
              onClick={() => {
                if (confirm(`¿Eliminar la sucursal "${store.name}"?`)) {
                  onDeleteBranch(store.id);
                }
              }}
              className="btn-ghost h-9 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Eliminar esta sucursal
            </button>
          </div>
        )}
      </form>
      )}
    </div>
  );
}
