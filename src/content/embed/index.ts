/**
 * Runs inside YouTube players embedded on other websites (content-embed.js, all frames).
 *
 * - Only acts when the page around the player is one of the user's websites; anywhere else
 *   it turns its stylesheet off and does nothing.
 * - Stops autoplay: the page's script checks the video and keeps the player hidden until it is
 *   allowed, but a hidden player could still start by itself and be heard. Playback starts
 *   only after the user has clicked or pressed a key inside the (by then visible) player.
 */
import { matchesCustomSite } from '../../shared/sites';
import type { Settings } from '../../shared/types';
import { loadSettings, onSettingsChanged } from '../../storage/settings-storage';
import { OFF_ATTR } from '../css';

/** Host of the top-level page around this frame, or null if unknown. */
export function topHost(loc: Location): string | null {
  const origins = loc.ancestorOrigins as DOMStringList | undefined;
  const top = origins && origins.length > 0 ? origins.item(origins.length - 1) : null;
  if (!top) return null;
  try {
    return new URL(top).hostname;
  } catch {
    return null;
  }
}

function main(): void {
  const root = document.documentElement;
  const host = topHost(location);
  let active = false;
  let userStarted = false;

  const apply = (settings: Settings): void => {
    active = settings.enabled && host !== null && matchesCustomSite(host, settings.sites.custom);
    if (active) root.removeAttribute(OFF_ATTR);
    else root.setAttribute(OFF_ATTR, '');
  };
  // Off until settings say otherwise: this frame may sit on any website.
  root.setAttribute(OFF_ATTR, '');

  for (const type of ['pointerdown', 'keydown'] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (event.isTrusted) userStarted = true;
      },
      true,
    );
  }
  document.addEventListener(
    'play',
    (event) => {
      if (active && !userStarted && event.target instanceof HTMLMediaElement) event.target.pause();
    },
    true,
  );

  if (host === null) return;
  onSettingsChanged(apply);
  void loadSettings().then(apply);
}

if (window.top !== window) {
  try {
    main();
  } catch (error) {
    console.error('[YouTube Safe Feed] Embedded player script failed to start', error);
  }
}
