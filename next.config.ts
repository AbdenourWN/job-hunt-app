import type { NextConfig } from "next";

// The desktop program's build (desktop/build.mjs): everything the server needs in one folder, apart from the usual .next.
const desktop: NextConfig = {
  output: "standalone",
  distDir: ".next-desktop",
  // Next.js copies files the code names, such as your CV. None of your data belongs in a program others download.
  outputFileTracingExcludes: { "/*": ["data/**/*", "private/**/*", "src/**/*"] },
};

const isDesktop = process.env.JOB_HUNT_DESKTOP === "1";

const nextConfig: NextConfig = {
  ...(isDesktop ? desktop : {}),
  cacheComponents: true,
  // It opens a file of its own beside its code (a draft's preview), which packing would separate.
  serverExternalPackages: ["@hyzyla/pdfium"],
  partialPrefetching: true,
  // A resume to import can be a few MB (Settings, Profile caps it at 5 MB); actions take 1 MB by default.
  // The desktop program keeps drawn pages in memory: written in its own folder, some paths are too long for Windows to
  // delete when it is uninstalled.
  experimental: { serverActions: { bodySizeLimit: "6mb" }, ...(isDesktop ? { isrFlushToDisk: false } : {}) },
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
