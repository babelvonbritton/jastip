/** Static export so the site can be served by GitHub Pages (no server runtime). */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/jastip",
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
