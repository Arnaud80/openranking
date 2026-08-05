/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: "/comment-ca-marche",
        destination: "/aide#classement-elo",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
