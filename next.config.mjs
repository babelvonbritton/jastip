/** Static export so the site can be served by GitHub Pages (no server runtime).
    basePath comes from JASTIP_BASE_PATH so the site can move to a custom
    domain later: "/jastip" while it lives at babelvonbritton.github.io/jastip/,
    "" once it serves from the domain root (jastipshu.my.id). No "/jastip"
    string is hardcoded anywhere in src/ or public/ — every route and
    asset goes through this basePath. */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: process.env.JASTIP_BASE_PATH ?? "/jastip",
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
