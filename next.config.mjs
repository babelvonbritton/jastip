/** Static export so the site can be served by GitHub Pages (no server runtime).
    basePath comes from JASTIP_BASE_PATH so the site can move to a custom
    domain later: "/jastip" while it lives at babelvonbritton.github.io/jastip/,
    "" once it serves from a domain root. No "/jastip"
    string is hardcoded anywhere in src/ or public/ — every route and
    asset goes through this basePath.
    trailingSlash stays off (the default): the domain serves URLs
    without a trailing slash, and this app has a single route, so the
    static export is identical either way.
    NEXT_PUBLIC_BASE_PATH inlines the same value into the client
    bundle (manifest link, service-worker registration) — ?? keeps an
    empty base path, unlike || which would swallow it. */
const basePath = process.env.JASTIP_BASE_PATH ?? "/jastip";
const nextConfig = {
  output: "export",
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
