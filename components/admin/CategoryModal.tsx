'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import type { Category, CategoryDisplayMode } from '@/lib/types';

type Props = {
  open: boolean;
  onClose: () => void;
  category?: Category | null;
  onSave: (cat: {
    id?: string;
    name: string;
    subtitle?: string | null;
    order: number;
    display_mode?: CategoryDisplayMode;
    price_columns?: string[];
  }) => Promise<void>;
  nextOrder: number;
};

export function CategoryModal({ open, onClose, category, onSave, nextOrder }: Props) {
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [order, setOrder] = useState(0);
  const [displayMode, setDisplayMode] = useState<CategoryDisplayMode>('standard');
  const [priceColumnsText, setPriceColumnsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (category) {
      setName(category.name);
      setSubtitle(category.subtitle ?? '');
      setOrder(category.order);
      setDisplayMode(category.display_mode ?? 'standard');
      setPriceColumnsText((category.price_columns ?? []).join(', '));
    } else {
      setName('');
      setSubtitle('');
      setOrder(nextOrder);
      setDisplayMode('standard');
      setPriceColumnsText('');
    }
    setError('');
  }, [category, nextOrder, open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Ingresá un nombre para la categoría.');
      return;
    }

    try {
      setSaving(true);
      setError('');
      const price_columns = priceColumnsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await onSave({
        id: category?.id,
        name: cleanName,
        subtitle: subtitle.trim() || null,
        order: Number(order) || 0,
        display_mode: displayMode,
        price_columns,
      });
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('row-level security') || msg.includes('42501')) {
        setError('Tu 1er negocio siempre es gratis. Para editar sucursales adicionales necesitás contar con un Plan Mensual o Anual vigente.');
      } else {
        setError(msg || 'Error al guardar la categoría.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={category ? 'Editar Categoría' : 'Nueva Categoría'}
    >
      <form onSubmit={handleSubmit} className="space-y-4 py-2">
        <div>
          <label htmlFor="cat-name" className="label">
            Nombre de la categoría
          </label>
          <input
            id="cat-name"
            type="text"
            required
            autoFocus
            maxLength={60}
            placeholder="Ej: Pizzas, Cervezas, Postres"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
          />
        </div>

        <div>
          <label htmlFor="cat-subtitle" className="label">
            Subtítulo u horario opcional
          </label>
          <input
            id="cat-subtitle"
            type="text"
            maxLength={180}
            placeholder="Ej: Disponible de 12 a 15:30hs · Incluye copa de vino"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            className="input"
          />
          <p className="mt-1 text-[12px] text-subtle">
            Se muestra debajo del título de la sección en la carta.
          </p>
        </div>

        <div>
          <label htmlFor="cat-order" className="label">
            Orden de aparición (número)
          </label>
          <input
            id="cat-order"
            type="number"
            min={0}
            value={order}
            onChange={(e) => setOrder(Number(e.target.value))}
            className="input"
          />
          <p className="mt-1 text-[12px] text-subtle">
            Los números más bajos aparecen primero en el menú.
          </p>
        </div>

        {/* Arquetipo de visualización en Folleto / Editorial */}
        <div className="rounded-2xl border border-black/10 bg-canvas/40 p-3.5 space-y-3">
          <div>
            <label htmlFor="cat-display-mode" className="label text-[13px] font-bold">
              Diseño / Arquetipo en Folleto Digital
            </label>
            <select
              id="cat-display-mode"
              value={displayMode}
              onChange={(e) => setDisplayMode(e.target.value as CategoryDisplayMode)}
              className="input font-medium"
            >
              <option value="standard">Lista / Grilla Estándar (Dotted Line / Clásica)</option>
              <option value="promo_cards">Cajas de Combos / Promos (2 columnas con chapitas)</option>
              <option value="matrix_table">Tabla con Columnas de Precios (Pizzas Gde/Chica, Salsas, etc.)</option>
              <option value="highlighted_box">Recuadro Destacado (Pizarra / Marco Píldora de Alto Impacto)</option>
            </select>
            <p className="mt-1 text-[11.5px] text-subtle">
              Permite romper la monotonía visual del menú adaptando cada categoría a su formato óptimo.
            </p>
          </div>

          {displayMode === 'matrix_table' && (
            <div className="pt-1 animate-fade-in">
              <label htmlFor="cat-price-cols" className="label text-[12.5px] font-semibold">
                Columnas de Precios (separadas por coma)
              </label>
              <input
                id="cat-price-cols"
                type="text"
                placeholder="Ej: Grande, Chica ó Salsa Clásica, Salsa Especial"
                value={priceColumnsText}
                onChange={(e) => setPriceColumnsText(e.target.value)}
                className="input"
              />
              <p className="mt-1 text-[11px] text-subtle">
                Los platos de esta categoría podrán cargar precios específicos para cada una de estas columnas.
              </p>
            </div>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="pt-2">
          <button type="submit" className="btn-primary h-12 w-full" disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar categoría'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
