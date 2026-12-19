import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@agenttimeline/core', '@agenttimeline/react'],
  serverExternalPackages: ['postgres'],
};

export default config;
