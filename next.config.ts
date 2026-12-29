import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // La lista de inscritos solo se consulta en el panel, con sesión. Las direcciones públicas
  // anteriores (/inscritos y /inscritos/excel) llevan allá; temporal para que no quede en caché.
  async redirects() {
    return [{ source: "/inscritos/:path*", destination: "/admin/inscritos", permanent: false }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
