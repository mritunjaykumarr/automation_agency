export interface ProxyConfig {
  server: string;
  username?: string;
  password?: string;
}

export interface IProxyProvider {
  getProxyConfig(): ProxyConfig | null;
}

/**
 * Reads rotating proxy configuration from environment variables.
 */
export class EnvironmentProxyProvider implements IProxyProvider {
  getProxyConfig(): ProxyConfig | null {
    const server = process.env.PROXY_SERVER; // e.g. http://proxy.example.com:8080
    const username = process.env.PROXY_USERNAME;
    const password = process.env.PROXY_PASSWORD;

    if (!server) {
      // Return null to fall back to direct connections
      return null;
    }

    const config: ProxyConfig = {
      server,
    };

    if (username) config.username = username;
    if (password) config.password = password;

    return config;
  }
}
