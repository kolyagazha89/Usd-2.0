/* Legacy bookmark/PWA entrypoint redirect. CloudPub can rewrite the upstream
 * Host header, so nginx's server-side host map cannot be the only safeguard.
 * Exact browser hostname check avoids redirecting the new public website,
 * LAN installations, API and unrelated hosts. Do not remove the old CloudPub
 * TLS mapping until server-side 301 is configured for search engines.
 */
(function () {
  'use strict';
  var location = window.location;
  // A generic phone camera may open a composite USD ID as a public link.
  // Discard the private handoff fragment before redirecting, mounting React
  // or loading analytics, without touching ordinary public fragments.
  if (/^\/usd-id\/[a-f0-9]{48}$/.test(location.pathname) && /^#market-pickup=[A-Za-z0-9_-]{43}$/.test(location.hash)) {
    try {
      window.history.replaceState(window.history.state, '', location.pathname + location.search);
    } catch (error) {
      location.replace(location.pathname + location.search);
      return;
    }
  }
  if (location.protocol !== 'https:' || location.hostname !== 'app.usd-russia.ru') return;
  location.replace('https://usd-russia.ru' + location.pathname + location.search + location.hash);
}());
