/**
 * The «Product» panel of the block editor (plugin API 1.84): under the
 * description, like WooCommerce's «Product data», with the images (the first
 * is the main one), the short description, prices and stock, shipping,
 * attributes and variations, visibility and related products. It saves with
 * the entry's own Save or Publish, so a product is edited in one screen.
 */
import { type EditorPanelProps, Alert, errorMessage, useT } from '@cleitext/admin-sdk';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ImagesEditor } from './images';
import {
  type Form,
  More,
  Prices,
  productBody,
  productForm,
  type Setter,
  Shipping,
} from './product-form';
import { fieldErrors, useSetup, type ProductView } from './shared';
import { CSS } from './styles';
import { AttributesEditor, VariationsEditor } from './variations';

type Tab = 'images' | 'prices' | 'shipping' | 'variations' | 'more';

export function ProductPanel(props: EditorPanelProps) {
  const { api, entry, draft, setSummary, markDirty, onSave, site, user } = props;
  const { t } = useT();
  const setup = useSetup(api);
  const loaded = useQuery({
    queryKey: ['shop', 'panel', entry.id],
    queryFn: () => api<ProductView>('GET', `/products/${entry.id}`),
    staleTime: Infinity,
    gcTime: 0,
  });
  const [form, setForm] = useState<Form | null>(null);
  const [tab, setTab] = useState<Tab>('images');
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (loaded.data && !form) setForm(productForm(loaded.data));
  }, [loaded.data]);

  // The editor saves the product after the entry: the latest values, and
  // the saved ones back (new variations get their ids).
  const formRef = useRef(form);
  formRef.current = form;
  const changed = useRef(false);
  useEffect(() => {
    if (!onSave) return;
    return onSave(async () => {
      const current = formRef.current;
      if (!current || !changed.current) return;
      setError(null);
      try {
        const saved = await api<ProductView>('PUT', `/products/${entry.id}`, productBody(current));
        changed.current = false;
        setForm({ ...productForm(saved), images: current.images });
      } catch (e) {
        setError(e);
        throw e;
      }
    });
  }, [onSave, entry.id]);

  if (!onSave || !setSummary || !markDirty) {
    return <Alert>{t('Update Cleitext to edit the product here.')}</Alert>;
  }
  if (loaded.error) return <Alert>{errorMessage(loaded.error)}</Alert>;
  if (setup.error) return <Alert>{errorMessage(setup.error)}</Alert>;
  if (!form || !setup.data) return <p className="sh-muted">{t('Loading…')}</p>;

  const set: Setter = (changes) => {
    changed.current = true;
    setForm((current) => ({ ...current!, ...changes }));
    // The first image is the product's main one: the entry's featured image.
    if (changes.images) setSummary({ featuredMediaId: changes.images[0]?.id ?? null });
    markDirty();
  };
  const data = setup.data;
  const errors = fieldErrors(error);
  const err = (name: string) => errors[`product.${name}`];

  const tabs: { key: Tab; title: string; body: ReactNode }[] = [
    {
      key: 'images',
      title: t('Images'),
      body: (
        <div className="sh-stack">
          <ImagesEditor images={form.images} onChange={(images) => set({ images })} />
          <label className="sh-field">
            <span>{t('Short description')}</span>
            <textarea
              rows={3}
              value={draft?.excerpt ?? ''}
              onChange={(e) => setSummary({ excerpt: e.target.value || null })}
            />
            <small className="sh-muted">
              {t('Shown next to the price; the long description is the content above.')}
            </small>
          </label>
        </div>
      ),
    },
    {
      key: 'prices',
      title: t('Prices and stock'),
      body: <Prices form={form} set={set} setup={data} err={err} locale={user.locale} />,
    },
    {
      key: 'shipping',
      title: t('Shipping'),
      body: <Shipping form={form} set={set} setup={data} err={err} />,
    },
    {
      key: 'variations',
      title: form.kind === 'variable' ? t('Attributes and variations') : t('Attributes'),
      body: (
        <div className="sh-stack">
          <AttributesEditor
            site={site}
            rows={form.attributes}
            shared={data.attributes}
            variable={form.kind === 'variable'}
            onChange={(attributes) => set({ attributes })}
          />
          {form.kind === 'variable' && (
            <VariationsEditor
              rows={form.variations}
              attributes={form.attributes}
              shared={data.attributes}
              images={form.images}
              onChange={(variations) => set({ variations })}
            />
          )}
        </div>
      ),
    },
    {
      key: 'more',
      title: t('Visibility and related products'),
      body: <More form={form} set={set} api={api} id={entry.id} />,
    },
  ];
  const current = tabs.find((x) => x.key === tab) ?? tabs[0]!;

  return (
    <div className="sh sh-stack">
      <style>{CSS}</style>
      <div className="sh-tabs" role="tablist" aria-label={t('Product')}>
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={x.key === current.key}
            onClick={() => setTab(x.key)}
          >
            {x.title}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="sh-stack">
        {current.body}
      </div>
      {error ? <Alert>{errorMessage(error)}</Alert> : null}
    </div>
  );
}
