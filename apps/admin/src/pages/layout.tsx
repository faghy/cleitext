import { usePendingComments } from './comments';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { api } from '../api';
import { ME_QUERY_KEY, useMe } from '../auth';
import { childSections, visibleSections } from '../navigation';
import { useT } from '../components/ui';
import { Avatar } from '../components/avatar';
import { LogoMark } from '@cleitext/admin-sdk';
import { MAINTENANCE_QUERY_KEY } from './settings';
import { taxonomiesQuery, taxonomyLabel } from './terms';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CommandPalette, useCommandPaletteShortcut } from '../components/command-palette';
import { ChrissBubble } from '../components/chriss-bubble';
import { usePluginMenu } from '../plugins';
import {
  currentTop,
  inSiteOrder,
  itemActive,
  menuPositions,
  withPluginPages,
  type MenuNode,
} from '../admin-menu';
import { MenuIcon } from '../components/menu-icons';
import { PHONE_QUERY, useWideTables } from '../components/wide-tables';
import { UPDATES_QUERY } from './updates';
import { useDemo } from './auth-pages';
import { useCatalogUpdates } from '../components/catalog';

const SETTINGS_PATH: string = '/settings';
const PROFILE_PATH: string = '/profile';

/** WordPress-like admin frame: dark sidebar, top bar, content. */
/** Section routes are registered dynamically (navigation.ts), hence a plain string. */

/** As in WordPress: a link to the site with a "Visit site" menu on hover or focus. */
function SiteMenu({
  className,
  dark = false,
  children,
}: {
  className: string;
  /** In the dark sidebar: the menu takes the sidebar's colors. */
  dark?: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <div className="group relative">
      <a href="/" className={className} aria-haspopup="true">
        {children}
      </a>
      <div className="absolute top-full left-0 z-40 hidden min-w-40 pt-1 group-focus-within:block group-hover:block">
        <ul
          className={`rounded border py-1 text-sm font-normal shadow-lg ${dark ? 'border-white/10 bg-slate-900/60 text-slate-100 backdrop-blur-sm' : 'border-slate-200 bg-white text-slate-800'}`}
        >
          <li>
            <a
              href="/"
              className={`block px-3 py-1.5 whitespace-nowrap ${dark ? 'hover:bg-white/10 hover:text-white' : 'hover:bg-slate-100'}`}
            >
              {t('Visit site')}
            </a>
          </li>
        </ul>
      </div>
    </div>
  );
}

export function AdminLayout() {
  const me = useMe();
  const { t } = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const sections = visibleSections(me.capabilities);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), []);
  useCommandPaletteShortcut(togglePalette);
  const pluginMenu = usePluginMenu();
  // A badge in the top bar while visitors get the maintenance page (RF-SIT-06).
  const maintenance = useQuery({
    queryKey: MAINTENANCE_QUERY_KEY,
    queryFn: () => api<{ enabled: boolean }>('GET', '/settings/maintenance'),
    enabled: me.capabilities.includes('manage_settings'),
    staleTime: 5 * 60 * 1000,
  });
  const demo = useDemo().data?.demo === true;
  const updates = useQuery({
    ...UPDATES_QUERY,
    enabled: me.capabilities.includes('manage_plugins'),
    staleTime: 10 * 60 * 1000,
  });
  const updateAvailable = Boolean(updates.data?.available);
  const pluginUpdates = useCatalogUpdates('plugin').length;
  const themeUpdates = useCatalogUpdates('theme').length;
  const pendingComments = usePendingComments(me.capabilities.includes('moderate_comments'));
  // Entries waiting for review, for those who publish the others' (#54).
  const reviewer = me.capabilities.includes('publish_others_entries');
  const postCounts = useQuery({
    queryKey: ['entries', 'counts', 'article'],
    queryFn: () => api<Record<string, number>>('GET', '/entries/counts?type=article'),
    enabled: reviewer,
    staleTime: 60_000,
  });
  const pageCounts = useQuery({
    queryKey: ['entries', 'counts', 'page'],
    queryFn: () => api<Record<string, number>>('GET', '/entries/counts?type=page'),
    enabled: reviewer,
    staleTime: 60_000,
  });
  const badge = (to: string) =>
    to === '/comments'
      ? pendingComments
      : to === '/posts'
        ? (postCounts.data?.pending ?? 0)
        : to === '/pages'
          ? (pageCounts.data?.pending ?? 0)
          : to === '/' || to === '/updates'
            ? (updateAvailable ? 1 : 0) + pluginUpdates + themeUpdates
            : to === '/plugins'
              ? pluginUpdates
              : to === '/appearance'
                ? themeUpdates
                : 0;
  const badgeLabel = (to: string) =>
    to === '/comments'
      ? t('{count} comments waiting', { count: badge(to) })
      : to === '/posts' || to === '/pages'
        ? t('{count} waiting for review', { count: badge(to) })
        : t('{count} updates available', { count: badge(to) });
  // WordPress order: plugin content types after Pages, plugin pages at the end.
  const taxonomies = useQuery({
    ...taxonomiesQuery,
    enabled: me.capabilities.includes('manage_terms'),
  });
  // Taxonomies appear under their content type, as Categories and Tags under
  // Posts in WordPress; those of several types under Posts when it is one of them.
  const taxonomiesOf = (type: string) =>
    (taxonomies.data ?? [])
      .filter((taxonomy) => {
        const types = taxonomy.contentTypes;
        return (types.includes('article') || types.length === 0 ? 'article' : types[0]) === type;
      })
      .map((taxonomy) => ({
        to: `/taxonomies/${taxonomy.slug}`,
        label: taxonomyLabel(taxonomy, me.user.locale),
        sub: true,
      }));
  const can = (capability: string) => me.capabilities.includes(capability);
  // As in WordPress: each section with its submenu (Posts → All posts, Categories, Tags…).
  const submenu = (to: string): MenuNode[] => {
    const leaf = (item: { to: string; label: string; tab?: string; hash?: string }): MenuNode => ({
      ...item,
      children: [],
    });
    const listed = (taxonomies: { to: string; label: string }[], all: string) =>
      taxonomies.length > 0 ? [leaf({ to, label: all }), ...taxonomies.map(leaf)] : [];
    switch (to) {
      case '/posts':
        return listed(taxonomiesOf('article'), t('All posts'));
      case '/pages':
        return listed(taxonomiesOf('page'), t('All pages'));
      case '/appearance':
        return [
          ...(can('manage_themes') ? [leaf({ to, label: t('Themes') })] : []),
          ...(can('edit_theme_settings')
            ? [
                leaf({ to, label: t('Customize'), tab: 'customize' }),
                leaf({ to, label: t('Areas'), tab: 'areas' }),
              ]
            : []),
          ...(can('manage_menus') ? [leaf({ to, label: t('Menus'), tab: 'menus' })] : []),
          ...(can('edit_entries') ? [leaf({ to, label: t('Patterns'), tab: 'patterns' })] : []),
        ];
      case '/plugins':
        return can('manage_plugins')
          ? [
              leaf({ to, label: t('Installed plugins') }),
              leaf({ to, label: t('Add New'), tab: 'add' }),
            ]
          : [];
      case '/users':
        return [
          leaf({ to, label: t('All users') }),
          ...(can('promote_users') ? [leaf({ to, label: t('Add New User'), tab: 'add' })] : []),
          ...(can('manage_users') ? [leaf({ to, label: t('Roles'), tab: 'roles' })] : []),
          leaf({ to: '/profile', label: t('Profile') }),
        ];
      case '/tools':
        return [
          leaf({ to, label: t('Available tools') }),
          ...childSections(to, me.capabilities).map((section) =>
            leaf({ to: section.to, label: t(section.label) }),
          ),
        ];
      case '/settings':
        return [
          leaf({ to, label: t('General'), hash: 'general' }),
          leaf({ to, label: t('Reading'), hash: 'reading' }),
          leaf({ to, label: t('Discussion'), hash: 'discussion' }),
          leaf({ to, label: t('Membership'), hash: 'membership' }),
          leaf({ to, label: t('Email'), hash: 'email' }),
          leaf({ to, label: t('AI assistants (MCP)'), hash: 'assistants' }),
        ];
      default:
        return [];
    }
  };
  const top: MenuNode[] = sections.flatMap((section) => [
    {
      to: section.to,
      label: t(section.label),
      icon: section.icon,
      exact: section.to === '/',
      children: submenu(section.to),
    },
    // Content types of plugins and of Content structure come after Pages, with their taxonomies.
    ...(section.to === '/pages'
      ? pluginMenu.types.map((item) => {
          const taxonomies = taxonomiesOf(item.to.slice('/content/'.length));
          return {
            to: item.to,
            label: item.label,
            ...(item.icon ? { icon: item.icon } : {}),
            children:
              taxonomies.length > 0
                ? [
                    { to: item.to, label: item.label, children: [] },
                    ...taxonomies.map((tax) => ({ ...tax, children: [] })),
                  ]
                : [],
          };
        })
      : []),
  ]);
  const defaultMenu = withPluginPages(top, pluginMenu.pages);
  const menu = inSiteOrder(defaultMenu, me.site.menuOrder);
  // Reordering the menu (core 0.105): a position for each top entry, saved for the site.
  const canReorder = me.capabilities.includes('manage_settings');
  const [reorder, setReorder] = useState<Record<string, number> | null>(null);
  const saveOrder = useMutation({
    mutationFn: (menuOrder: Record<string, number>) =>
      api('PATCH', '/settings/core', { menuOrder }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      setReorder(null);
    },
  });
  const items = menu.flatMap((node) => [node, ...node.children]);

  // The browser tab names the screen and the site, as in WordPress: "Pages ‹ My site".
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tabParam = useRouterState({
    select: (state) => (state.location.search as Record<string, unknown>).tab,
  });
  const tab = typeof tabParam === 'string' ? tabParam : undefined;
  const hash = useRouterState({ select: (state) => state.location.hash });
  const open = currentTop(menu, pathname);
  // Phones: the sidebar is a drawer, closed again on every navigation and by Escape.
  const [navOpen, setNavOpen] = useState(false);
  const flyout = useFlyout();
  const hideFlyout = flyout.hide;
  const closeNav = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  useWideTables(content);
  const openNav = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setNavOpen(false);
    hideFlyout();
  }, [pathname, tab, hash, hideFlyout]);
  useEffect(() => {
    if (!navOpen) return;
    closeNav.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const opener = openNav.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      // Back to the button that opened it, unless the drawer led elsewhere.
      if (
        document.activeElement === document.body ||
        closeNav.current?.contains(document.activeElement)
      )
        opener?.focus();
    };
  }, [navOpen]);
  // A submenu item for a box of the screen (Settings → Reading): scrolled into view once it is there.
  useEffect(() => {
    if (!hash) return;
    let tries = 0;
    const timer = setInterval(() => {
      const target = document.getElementById(hash);
      if (target || ++tries > 20) {
        clearInterval(timer);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
    return () => clearInterval(timer);
  }, [pathname, hash]);
  // Phones: the chosen tab of a sideways-scrolling tab bar is brought into view.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function' || !window.matchMedia(PHONE_QUERY).matches) return;
    const frame = requestAnimationFrame(() => {
      for (const selected of content.current?.querySelectorAll(
        '[role="tablist"] [aria-selected="true"]',
      ) ?? [])
        selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, tab]);
  const current = items
    .filter((item) =>
      item.to === '/'
        ? pathname === '/'
        : pathname === item.to || pathname.startsWith(`${item.to}/`),
    )
    .sort((a, b) => b.to.length - a.to.length)[0];
  const tabTitle = current ? `${current.label} ‹ ${me.site.name}` : me.site.name;
  useEffect(() => {
    document.title = tabTitle;
  }, [tabTitle]);

  const logout = useMutation({
    mutationFn: () => api<void>('POST', '/auth/logout'),
    onSettled: async () => {
      queryClient.setQueryData(ME_QUERY_KEY, null);
      await navigate({ to: '/login' });
    },
  });

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {navOpen && (
        // Phones: behind the open drawer, a tap closes it.
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          aria-hidden="true"
          onClick={() => setNavOpen(false)}
        />
      )}
      {/* Darker than the content in both themes, with an edge: in the dark theme the
          content's background is the old menu color, and the two blended.
          Below 768 px it is an off-canvas drawer opened from the top bar. */}
      <aside
        id="admin-sidebar"
        className={`light-palette w-56 shrink-0 border-r border-black/40 bg-slate-950 text-slate-200 shadow-[inset_-1px_0_0_rgb(255_255_255/0.06)] max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-72 max-md:max-w-[85vw] max-md:overflow-x-hidden max-md:overflow-y-auto max-md:overscroll-contain max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] max-md:pl-[env(safe-area-inset-left)] max-md:transition-transform ${navOpen ? '' : 'max-md:invisible max-md:-translate-x-full'}`}
      >
        <div className="flex items-start gap-2 px-4 py-4">
          <div className="min-w-0 flex-1">
            <SiteMenu
              dark
              className="flex items-center gap-2 rounded text-lg font-semibold text-white hover:text-sky-200"
            >
              <LogoMark size={24} />
              Cleitext
            </SiteMenu>
            <p className="truncate text-xs text-slate-400" title={me.site.name}>
              {me.site.name}
            </p>
          </div>
          <button
            ref={closeNav}
            type="button"
            className="-mt-2 -mr-2 flex size-10 shrink-0 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white md:hidden"
            aria-label={t('Close the menu')}
            onClick={() => setNavOpen(false)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>
        {reorder && (
          <form
            className="space-y-2 px-4 py-3 text-xs text-slate-300"
            aria-label={t('Menu order')}
            onSubmit={(e) => {
              e.preventDefault();
              saveOrder.mutate(reorder);
            }}
          >
            <p>{t('Lower numbers come first. Entries added later go by their place.')}</p>
            <ul className="space-y-1">
              {inSiteOrder(defaultMenu, reorder).map((section) => (
                <li key={section.to} className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    className="w-16 rounded border border-slate-600 bg-slate-900 px-1 py-0.5 text-right text-white"
                    aria-label={t('Position of {name}', { name: section.label })}
                    value={reorder[section.to] ?? ''}
                    onChange={(e) =>
                      setReorder({
                        ...reorder,
                        [section.to]: Math.max(1, Math.min(9999, Number(e.target.value) || 1)),
                      })
                    }
                  />
                  <span className="truncate">{section.label}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={saveOrder.isPending}
                className="rounded bg-sky-700 px-2 py-1 text-white hover:bg-sky-600"
              >
                {t('Save')}
              </button>
              <button
                type="button"
                className="rounded border border-slate-600 px-2 py-1 hover:bg-slate-800"
                onClick={() => setReorder(menuPositions(defaultMenu))}
              >
                {t('Default order')}
              </button>
              <button
                type="button"
                className="rounded px-2 py-1 hover:bg-slate-800"
                onClick={() => setReorder(null)}
              >
                {t('Cancel')}
              </button>
            </div>
          </form>
        )}
        <nav aria-label={t('Main')} hidden={reorder !== null}>
          <ul>
            {menu.map((section) => {
              const isOpen = section === open;
              const children = section.children;
              return (
                <li
                  key={section.to}
                  className="group/menu relative"
                  {...(children.length && !isOpen ? flyout.bind(section.to) : {})}
                >
                  <Link
                    to={section.to}
                    activeOptions={{ exact: true, includeSearch: false }}
                    className={`block px-4 py-2 text-sm max-md:py-2.5 ${isOpen ? 'bg-sky-700 text-white' : 'hover:bg-slate-800/70 hover:text-sky-200'}`}
                    aria-current={isOpen && !children.length ? 'page' : undefined}
                    {...(children.length && !isOpen ? { 'aria-haspopup': 'true' as const } : {})}
                  >
                    <span className="flex items-center gap-2.5">
                      {section.icon && <MenuIcon path={section.icon} />}
                      <span className="min-w-0 flex-1">{section.label}</span>
                      {badge(section.to) > 0 && (
                        // As in WordPress: counts on Dashboard, Updates, Plugins and Appearance.
                        <span
                          className="rounded-full bg-amber-500 px-1.5 text-xs leading-5 font-semibold text-slate-900"
                          aria-label={badgeLabel(section.to)}
                          title={badgeLabel(section.to)}
                        >
                          {badge(section.to)}
                        </span>
                      )}
                    </span>
                  </Link>
                  {children.length > 0 &&
                    (isOpen ? (
                      // The current section: its submenu open below it.
                      <ul className="bg-slate-900 py-1.5">
                        {children.map((child) => {
                          const active =
                            itemActive(child, pathname, tab, children) ||
                            (child.hash !== undefined && child.hash === hash);
                          return (
                            <li key={`${child.to}|${child.tab ?? ''}|${child.hash ?? ''}`}>
                              <Link
                                to={child.to}
                                {...(child.tab
                                  ? { search: { tab: child.tab } as never }
                                  : { search: {} as never })}
                                {...(child.hash ? { hash: child.hash } : {})}
                                className={`block py-1.5 pr-4 pl-11 text-[13px] max-md:py-2.5 max-md:text-sm ${active ? 'font-semibold text-white' : 'text-slate-300 hover:text-sky-200'}`}
                                aria-current={active ? 'page' : undefined}
                              >
                                {child.label}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      // The others: beside the sidebar, on hover or keyboard focus, as in WordPress.
                      <div
                        className={`absolute top-0 left-full z-50 pl-0.5 group-focus-within/menu:block max-md:hidden! ${flyout.shown === section.to ? 'block' : 'hidden'}`}
                      >
                        <ul className="min-w-44 rounded-r border-l-4 border-sky-700 bg-slate-800 py-1.5 shadow-xl">
                          {children.map((child) => (
                            <li key={`${child.to}|${child.tab ?? ''}|${child.hash ?? ''}`}>
                              <Link
                                to={child.to}
                                {...(child.tab
                                  ? { search: { tab: child.tab } as never }
                                  : { search: {} as never })}
                                {...(child.hash ? { hash: child.hash } : {})}
                                className="block px-3 py-1.5 text-[13px] whitespace-nowrap text-slate-200 hover:text-sky-200 focus-visible:text-sky-200"
                              >
                                {child.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </li>
              );
            })}
          </ul>
        </nav>
        {canReorder && !reorder && (
          <button
            type="button"
            className="block px-4 pt-3 text-xs text-slate-400 hover:text-sky-200"
            onClick={() => setReorder(menuPositions(defaultMenu, me.site.menuOrder))}
          >
            {t('Reorder menu')}
          </button>
        )}
        <p className="px-4 py-3 text-xs text-slate-400" title={t('Cleitext version')}>
          Cleitext {me.version}
        </p>
        {/* Phones: who is signed in and the way out, which the top bar has no room for. */}
        <div className="border-t border-white/10 px-4 py-3 text-sm md:hidden">
          <Link to={PROFILE_PATH} className="flex min-h-10 items-center gap-2 text-slate-100">
            <Avatar name={me.user.displayName} url={me.user.avatarUrl} size={28} />
            <span className="min-w-0">
              <span className="block truncate">{me.user.displayName}</span>
              <span className="block truncate text-xs text-slate-400">
                {me.user.isSuperAdmin ? t('Super admin') : (me.role?.name ?? '')}
              </span>
            </span>
          </Link>
          <button
            type="button"
            className="mt-1 min-h-10 text-sky-300 hover:underline"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            {t('Sign out')}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end gap-4 border-b border-slate-200 bg-white px-6 py-2 text-sm max-md:sticky max-md:top-0 max-md:z-30 max-md:gap-1 max-md:px-2 max-md:pt-[max(0.5rem,env(safe-area-inset-top))] max-md:pr-[max(0.5rem,env(safe-area-inset-right))] max-md:pl-[max(0.5rem,env(safe-area-inset-left))]">
          <button
            ref={openNav}
            type="button"
            className="flex size-10 shrink-0 items-center justify-center rounded text-slate-700 hover:bg-slate-100 md:hidden"
            aria-label={t('Open the menu')}
            aria-controls="admin-sidebar"
            aria-expanded={navOpen}
            onClick={() => setNavOpen(true)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z" />
            </svg>
          </button>
          {/* As in WordPress: the site name leads to the site, with a "Visit site" menu. */}
          <div className="max-md:min-w-0 max-md:flex-1">
            <SiteMenu className="flex items-center gap-1.5 rounded px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 max-md:min-h-10">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
                className="shrink-0"
              >
                <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />
              </svg>
              <span className="max-w-48 truncate">{me.site.name}</span>
            </SiteMenu>
          </div>
          <button
            type="button"
            className="mr-auto flex items-center gap-2 rounded border border-slate-300 px-2 py-1 text-slate-600 hover:border-slate-400 max-md:mr-0 max-md:size-10 max-md:shrink-0 max-md:justify-center max-md:border-0 max-md:p-0"
            onClick={() => setPaletteOpen(true)}
            aria-label={t('Open the command palette')}
            aria-keyshortcuts="Control+K"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="md:hidden"
            >
              <path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14" />
            </svg>
            <span className="max-md:hidden">{t('Search…')}</span>
            <kbd className="rounded bg-slate-100 px-1 text-xs text-slate-700 max-md:hidden">
              Ctrl K
            </kbd>
          </button>
          {demo && (
            <span
              className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900 ring-1 ring-sky-300 max-md:max-w-24 max-md:shrink-0 max-md:truncate"
              title={t(
                'A demo: everything is erased every hour; uploads, plugins, updates and email are off.',
              )}
            >
              {t('Demo')}
            </span>
          )}
          {maintenance.data?.enabled && (
            <Link
              to={SETTINGS_PATH}
              hash="maintenance"
              className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200 max-md:max-w-24 max-md:shrink-0 max-md:truncate"
              title={t('The site is in maintenance mode: visitors see the maintenance page.')}
            >
              {t('Maintenance')}
            </Link>
          )}
          {me.sites.length > 1 && (
            <label className="mr-auto flex items-center gap-2 max-md:mr-0 max-md:shrink-0">
              <span className="text-slate-600 max-md:sr-only">{t('Site')}</span>
              <select
                className="rounded border border-slate-300 bg-white px-2 py-1 max-md:h-10 max-md:max-w-28"
                value={me.site.id}
                onChange={(e) => {
                  const target = me.sites.find((s) => s.id === e.target.value);
                  // Each site has its own domain and session cookie.
                  if (target?.host)
                    window.location.href = `${window.location.protocol}//${target.host}/admin/`;
                }}
              >
                {me.sites.map((site) => (
                  <option key={site.id} value={site.id} disabled={!site.host}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <a
            href="/"
            target="_blank"
            rel="noopener"
            className="flex items-center gap-1 text-sky-700 hover:underline max-md:size-10 max-md:shrink-0 max-md:justify-center"
          >
            <span className="max-md:sr-only">{t('Visit site')}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3zm5 16H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2z" />
            </svg>
            <span className="sr-only">{t('(opens in a new tab)')}</span>
          </a>
          <span className="flex items-center gap-2 max-md:hidden">
            <Avatar name={me.user.displayName} url={me.user.avatarUrl} size={24} />
            {me.user.displayName}
            <span className="ml-2 text-slate-500">
              {me.user.isSuperAdmin ? t('Super admin') : (me.role?.name ?? '')}
            </span>
          </span>
          <button
            type="button"
            className="text-sky-700 hover:underline max-md:hidden"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            {t('Sign out')}
          </button>
        </header>
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <main
          ref={content}
          className="p-6 max-md:px-3 max-md:pt-4 max-md:pr-[max(0.75rem,env(safe-area-inset-right))] max-md:pb-[max(6rem,calc(env(safe-area-inset-bottom)+5rem))] md:pb-24 max-md:pl-[max(0.75rem,env(safe-area-inset-left))]"
        >
          <Outlet />
        </main>
      </div>
      <ChrissBubble pathname={pathname} />
    </div>
  );
}

/** How long a submenu beside the sidebar stays open after the pointer leaves it. */
export const FLYOUT_CLOSE_MS = 400;
/** Moving onto another item while a submenu is open: it switches only if the pointer rests there. */
export const FLYOUT_SWITCH_MS = 150;

/**
 * The submenus beside the sidebar on hover, forgiving like WordPress's
 * hoverIntent: one stays open for a moment after the pointer leaves it,
 * and crossing other items on the way to it does not switch to theirs.
 */
export function useFlyout() {
  const [shown, setShown] = useState<string | null>(null);
  const shownRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const set = useCallback((value: string | null) => {
    shownRef.current = value;
    setShown(value);
  }, []);
  const later = useCallback((ms: number, fn: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearTimeout(timer.current);
        set(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown, set]);
  const bind = (key: string) => ({
    // Over rather than enter: it fires again on the item's parts, so an item drawn
    // again under a still pointer (the menu loading) still opens.
    onPointerOver: (event: { pointerType: string }) => {
      if (event.pointerType === 'touch') return;
      if (shownRef.current === key) clearTimeout(timer.current);
      else if (shownRef.current === null) {
        clearTimeout(timer.current);
        set(key);
      } else later(FLYOUT_SWITCH_MS, () => set(key));
    },
    onPointerLeave: (event: { pointerType: string }) => {
      if (event.pointerType === 'touch') return;
      // Leaving the open one, or crossing another on the way: the open one closes after a moment.
      if (shownRef.current !== null) later(FLYOUT_CLOSE_MS, () => set(null));
      else clearTimeout(timer.current);
    },
  });
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    set(null);
  }, [set]);
  return { shown, bind, hide };
}
