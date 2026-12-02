/**
 * The submenus beside the sidebar forgive a pointer that slips out for a
 * moment, and crossing other items on the way to one does not switch to theirs.
 */
import { expect, test } from '@playwright/test';

// Development credentials seeded by tools/dev-db.
const ADMIN = { email: 'admin@example.com', password: 'cleitext-admin' };

test('a submenu stays open for a moment after the pointer leaves it', async ({ page }) => {
  await page.goto('/cl-admin/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/cl-admin/');
  // The admin settled after signing in (it may still adjust its address).
  await page.waitForLoadState('networkidle');

  const nav = page.getByRole('navigation', { name: 'Main' });
  const posts = nav.locator('li', { has: page.getByRole('link', { name: 'Posts', exact: true }) });
  const appearance = nav.locator('li', {
    has: page.getByRole('link', { name: 'Appearance', exact: true }),
  });
  const postsMenu = posts.locator('div ul');
  const appearanceMenu = appearance.locator('div ul');

  await nav.getByRole('link', { name: 'Posts', exact: true }).hover();
  await expect(postsMenu).toBeVisible();

  // Out into the content for an instant, and back onto the submenu: still there.
  await page.mouse.move(900, 500);
  await page.waitForTimeout(150);
  await expect(postsMenu).toBeVisible();
  await postsMenu.getByRole('link').first().hover();
  await page.waitForTimeout(600);
  await expect(postsMenu).toBeVisible();

  // Crossing Appearance quickly does not open its submenu.
  await nav.getByRole('link', { name: 'Appearance', exact: true }).hover();
  await page.waitForTimeout(50);
  await page.mouse.move(900, 500);
  await page.waitForTimeout(100);
  await expect(appearanceMenu).toBeHidden();

  // Out for good: closed.
  await page.waitForTimeout(600);
  await expect(postsMenu).toBeHidden();

  // Resting on Appearance opens its own.
  await nav.getByRole('link', { name: 'Appearance', exact: true }).hover();
  await expect(appearanceMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(appearanceMenu).toBeHidden();
});
