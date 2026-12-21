// Static export for GitHub Pages; basePath from JASTIP_BASE_PATH ("" = domain root).
const basePath = process.env.JASTIP_BASE_PATH ?? "/jastip";
const nextConfig = {
  output: "export",
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
