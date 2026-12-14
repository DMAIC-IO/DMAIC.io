/**
 * D.Mike — Theme Manager (theme-manager.js)
 * Manages dark/light mode switching.
 * Applies theme via data-theme attribute on <html>.
 * Persists preference via StateManager.
 * Without a saved preference (`settings.theme` null or absent — the default
 * for new users, and the choice "System" in Settings) it follows the system
 * theme and its changes.
 */

export class ThemeManager {
  /**
   * @param {import('./state-manager.js').StateManager} stateManager
   * @param {import('./event-bus.js').EventBus} eventBus
   */
  constructor(stateManager, eventBus) {
    this._stateManager = stateManager;
    this._eventBus = eventBus;
    this._userHasExplicitPreference = false;
  }

  /**
   * Initialize: load saved preference or detect system theme.
   */
  init() {
    const saved = this._stateManager.get('settings.theme');
    if (saved) {
      this._userHasExplicitPreference = true;
      this._apply(saved);
    } else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      this._apply(prefersDark ? 'dark' : 'light');
    }

    // Optionally follow system changes (only if no explicit user preference)
    window.matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', (e) => {
        if (!this._userHasExplicitPreference) {
          const theme = e.matches ? 'dark' : 'light';
          this._apply(theme);
          this._eventBus.emit('theme:changed', { theme });
        }
      });
  }

  /**
   * Get the current theme.
   * @returns {'light' | 'dark'}
   */
  getTheme() {
    return document.documentElement.dataset.theme || 'light';
  }

  /**
   * The user's choice: a saved theme, or `'system'` while the app follows the
   * system theme. Unlike `getTheme()` this is not the applied theme.
   * @returns {'light' | 'dark' | 'system'}
   */
  getPreference() {
    return this._userHasExplicitPreference ? this.getTheme() : 'system';
  }

  /**
   * Drop the saved theme and follow the system theme again (live), emit event.
   */
  followSystem() {
    this._userHasExplicitPreference = false;
    const theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    this._apply(theme);
    this._stateManager.set('settings.theme', null);
    this._eventBus.emit('theme:changed', { theme });
  }

  /**
   * Set the theme, save preference, emit event.
   * @param {'light' | 'dark'} theme
   */
  setTheme(theme) {
    this._userHasExplicitPreference = true;
    this._apply(theme);
    this._stateManager.set('settings.theme', theme);
    this._eventBus.emit('theme:changed', { theme });
  }

  /**
   * Toggle between light and dark.
   */
  toggle() {
    this.setTheme(this.getTheme() === 'dark' ? 'light' : 'dark');
  }

  // ─── Internal ───────────────────────────────────────────────

  _apply(theme) {
    document.documentElement.dataset.theme = theme;
  }
}
